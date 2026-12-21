// Funções de pagamento da UOU Web (Mercado Pago). Codebase "web-payments".
// Região southamerica-east1. Prefixo "mp" em todas as funções: não mexe nas funções do app.
const { onCall, onRequest, HttpsError } = require('firebase-functions/v2/https');
const { defineSecret, defineString } = require('firebase-functions/params');
const { setGlobalOptions } = require('firebase-functions/v2');
const admin = require('firebase-admin');
const crypto = require('crypto');

admin.initializeApp();
const db = admin.firestore();

setGlobalOptions({ region: 'southamerica-east1', maxInstances: 10 });

// Segredos (ficam no cofre do Firebase, nunca no código)
const MP_CLIENT_SECRET = defineSecret('MP_CLIENT_SECRET');
// Parâmetros não secretos (definidos no deploy)
const MP_CLIENT_ID = defineString('MP_CLIENT_ID');
const WEB_URL = defineString('WEB_URL', { default: 'https://uolive.com' });

const REDIRECT_URI = 'https://southamerica-east1-butter-1a8d4.cloudfunctions.net/mpOAuthCallback';
const STATE_TTL_MS = 10 * 60 * 1000;

// Dados da conta do Mercado Pago (nome, e-mail). Ficam só no servidor: users/{uid} é público para leitura.
async function fetchMpAccount(accessToken) {
  const r = await fetch('https://api.mercadopago.com/users/me', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!r.ok) return null;
  const d = await r.json();
  return {
    nickname: d.nickname || null,
    firstName: d.first_name || null,
    lastName: d.last_name || null,
    email: d.email || null,
    siteId: d.site_id || null,
  };
}
function maskEmail(email) {
  if (!email || !email.includes('@')) return null;
  const [user, domain] = email.split('@');
  return `${user.slice(0, 2)}***@${domain}`;
}

// 1) O criador toca em "Conectar Mercado Pago": devolve o endereço de autorização.
exports.mpConnectStart = onCall(async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');

  const userSnap = await db.doc(`users/${uid}`).get();
  if (!userSnap.exists || userSnap.data().isCreator !== true) {
    throw new HttpsError('permission-denied', 'Só criadores de conteúdo podem conectar o Mercado Pago.');
  }

  const state = crypto.randomBytes(24).toString('hex');
  await db.doc(`mp_oauth_states/${state}`).set({
    uid,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    expiresAt: Date.now() + STATE_TTL_MS,
  });

  const url = new URL('https://auth.mercadopago.com.br/authorization');
  url.searchParams.set('client_id', MP_CLIENT_ID.value());
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('platform_id', 'mp');
  url.searchParams.set('state', state);
  url.searchParams.set('redirect_uri', REDIRECT_URI);
  return { url: url.toString() };
});

// 2) O Mercado Pago devolve o criador para cá com ?code=...&state=...
exports.mpOAuthCallback = onRequest({ secrets: [MP_CLIENT_SECRET] }, async (req, res) => {
  const back = (result) => res.redirect(`${WEB_URL.value()}/pagamentos?mp=${result}`);
  try {
    const { code, state } = req.query;
    if (!code || !state || typeof state !== 'string') return back('erro');

    const stateRef = db.doc(`mp_oauth_states/${state}`);
    const stateSnap = await stateRef.get();
    if (!stateSnap.exists) return back('erro');
    const { uid, expiresAt } = stateSnap.data();
    await stateRef.delete(); // uso único
    if (Date.now() > expiresAt) return back('expirado');

    const resp = await fetch('https://api.mercadopago.com/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        client_id: MP_CLIENT_ID.value(),
        client_secret: MP_CLIENT_SECRET.value(),
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI,
      }),
    });
    const data = await resp.json();
    if (!resp.ok || !data.access_token) {
      console.error('[mpOAuthCallback] troca de código falhou', resp.status, data?.message || data?.error);
      return back('erro');
    }

    const now = Date.now();
    // Tokens do criador: coleção só do servidor (as regras NÃO podem liberar leitura/escrita para o navegador)
    await db.doc(`mp_connections/${uid}`).set({
      mpUserId: data.user_id,
      accessToken: data.access_token,
      refreshToken: data.refresh_token || null,
      scope: data.scope || null,
      liveMode: data.live_mode ?? null,
      expiresAt: now + (data.expires_in || 15552000) * 1000,
      connectedAt: now,
      updatedAt: now,
    });
    try {
      const account = await fetchMpAccount(data.access_token);
      if (account) await db.doc(`mp_connections/${uid}`).set({ account }, { merge: true });
    } catch (e) {
      console.warn('[mpOAuthCallback] não foi possível ler os dados da conta', e?.message);
    }
    // Só um indicador público, sem nenhum token
    await db.doc(`users/${uid}`).set({
      mpConnected: true,
      mpConnectedAt: new Date(now).toISOString(),
    }, { merge: true });

    return back('ok');
  } catch (err) {
    console.error('[mpOAuthCallback]', err);
    return back('erro');
  }
});

// 3) O criador desconecta: apagamos os tokens do nosso lado e desligamos o indicador.
//    (A autorização continua listada na conta dele no Mercado Pago até ele remover lá.)
exports.mpDisconnect = onCall(async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');

  await db.doc(`mp_connections/${uid}`).delete();
  await db.doc(`users/${uid}`).set({
    mpConnected: false,
    mpConnectedAt: admin.firestore.FieldValue.delete(),
    mpDisconnectedAt: new Date().toISOString(),
  }, { merge: true });
  return { ok: true };
});

// 4) A tela de Pagamentos pede o resumo da conta conectada (sem nenhum token).
exports.mpGetStatus = onCall(async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');

  const ref = db.doc(`mp_connections/${uid}`);
  const snap = await ref.get();
  if (!snap.exists) return { connected: false };

  const c = snap.data();
  let account = c.account || null;
  if (!account) {
    account = await fetchMpAccount(c.accessToken).catch(() => null);
    if (account) await ref.set({ account }, { merge: true });
  }
  const fullName = account ? [account.firstName, account.lastName].filter(Boolean).join(' ') : '';
  return {
    connected: true,
    liveMode: c.liveMode ?? null,
    connectedAt: c.connectedAt || null,
    name: fullName || account?.nickname || null,
    nickname: account?.nickname || null,
    email: maskEmail(account?.email),
  };
});
