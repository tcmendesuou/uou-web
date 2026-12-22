// Funções de pagamento da UOU Web (Mercado Pago). Codebase "web-payments".
// Região southamerica-east1. Prefixo "mp" em todas as funções: não mexe nas funções do app.
const { onCall, onRequest, HttpsError } = require('firebase-functions/v2/https');
const { defineSecret, defineString } = require('firebase-functions/params');
const { setGlobalOptions } = require('firebase-functions/v2');
const admin = require('firebase-admin');
const crypto = require('crypto');
const { loadRules, commissionFor, roundCents } = require('./finance');

admin.initializeApp();
const db = admin.firestore();

setGlobalOptions({ region: 'southamerica-east1', maxInstances: 10 });

// Segredos (ficam no cofre do Firebase, nunca no código)
const MP_CLIENT_SECRET = defineSecret('MP_CLIENT_SECRET');
// Access Token de TESTE do app (credenciais de teste do Mercado Pago). Só é usado em modo sandbox; em produção é ignorado.
const MP_TEST_ACCESS_TOKEN = defineSecret('MP_TEST_ACCESS_TOKEN');
// Assinatura secreta do webhook (painel do Mercado Pago > Webhooks). Serve para provar que o aviso veio deles.
const MP_WEBHOOK_SECRET = defineSecret('MP_WEBHOOK_SECRET');
// Parâmetros não secretos (definidos no deploy)
const MP_CLIENT_ID = defineString('MP_CLIENT_ID');
const WEB_URL = defineString('WEB_URL', { default: 'https://uoulive.com' });
// 'sandbox' = só aceita criadores com conta de TESTE do Mercado Pago. 'production' = só contas reais.
const MP_MODE = defineString('MP_MODE', { default: 'sandbox' });
// No sandbox o Mercado Pago só aceita e-mail de comprador de teste.
const MP_TEST_PAYER_EMAIL = defineString('MP_TEST_PAYER_EMAIL', { default: 'test_user_123456@testuser.com' });

const REDIRECT_URI = 'https://southamerica-east1-butter-1a8d4.cloudfunctions.net/mpOAuthCallback';
const WEBHOOK_URL = 'https://southamerica-east1-butter-1a8d4.cloudfunctions.net/mpWebhook';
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
// Conta de teste do Mercado Pago: apelido TESTUSER… ou e-mail @testuser.com.
// (liveMode NÃO serve: com credenciais de produção o Mercado Pago devolve true para qualquer conta.)
function isTestAccount(account) {
  if (!account) return false;
  return String(account.nickname || '').toUpperCase().startsWith('TESTUSER')
    || String(account.email || '').toLowerCase().endsWith('@testuser.com');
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
    isTestAccount: isTestAccount(account),
    connectedAt: c.connectedAt || null,
    name: fullName || account?.nickname || null,
    nickname: account?.nickname || null,
    email: maskEmail(account?.email),
  };
});

// ---------------------------------------------------------------------------
// Pagamentos Pix (doação em live). Tudo calculado e gravado no servidor.
// ---------------------------------------------------------------------------
const MIN_DONATION = 1;
const MAX_DONATION = 2000;
const PIX_MINUTES = 30;

// Token do criador (renova sozinho quando falta pouco para vencer)
async function getSellerAccess(creatorUid) {
  const ref = db.doc(`mp_connections/${creatorUid}`);
  const snap = await ref.get();
  if (!snap.exists) return null;
  const c = snap.data();
  let accessToken = c.accessToken;
  if (c.refreshToken && c.expiresAt && c.expiresAt - Date.now() < 7 * 24 * 3600 * 1000) {
    const resp = await fetch('https://api.mercadopago.com/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        client_id: MP_CLIENT_ID.value(),
        client_secret: MP_CLIENT_SECRET.value(),
        grant_type: 'refresh_token',
        refresh_token: c.refreshToken,
      }),
    });
    const d = await resp.json();
    if (resp.ok && d.access_token) {
      accessToken = d.access_token;
      await ref.set({
        accessToken: d.access_token,
        refreshToken: d.refresh_token || c.refreshToken,
        expiresAt: Date.now() + (d.expires_in || 15552000) * 1000,
        updatedAt: Date.now(),
      }, { merge: true });
    } else {
      console.error('[getSellerAccess] renovação falhou', resp.status, d?.message || d?.error);
    }
  }
  let account = c.account || null;
  if (!account) {
    account = await fetchMpAccount(accessToken).catch(() => null);
    if (account) await ref.set({ account }, { merge: true });
  }
  return { accessToken, account };
}

function pixExpiry(minutes) {
  // formato exigido pelo Mercado Pago, em horário de Brasília (-03:00)
  const d = new Date(Date.now() + minutes * 60000 - 3 * 3600 * 1000);
  return d.toISOString().replace('Z', '-03:00');
}

// Token usado para falar com o Mercado Pago sobre pagamentos.
// Sandbox: o Mercado Pago só aceita criar pagamentos de teste com o token de TESTE do app.
// Produção: token do criador (OAuth), que é o que faz a comissão ir para a UOU e o resto para ele.
function paymentToken(seller) {
  return MP_MODE.value() === 'sandbox' ? MP_TEST_ACCESS_TOKEN.value() : seller.accessToken;
}

// Confirma o pagamento (idempotente): cria a doação, os extratos e o aviso ao criador.
async function finalizeDonation(opId) {
  const payRef = db.doc(`mp_payments/${opId}`);
  const FieldValue = admin.firestore.FieldValue;
  const done = await db.runTransaction(async (tx) => {
    const snap = await tx.get(payRef);
    if (!snap.exists) return false;
    const p = snap.data();
    if (p.finalizedAt) return false; // já processado
    const nowIso = new Date().toISOString();
    tx.update(payRef, { status: 'approved', finalizedAt: nowIso });
    tx.set(db.doc(`lives/${p.liveId}/donations/${opId}`), {
      opId,
      liveId: p.liveId,
      fromUserId: p.fromUserId,
      fromUserName: p.fromUserName || 'Usuário',
      fromUserPhoto: p.fromUserPhoto || '',
      toUserId: p.toUserId,
      amount: p.amount,
      creatorValue: p.creatorValue,
      uouFee: p.commission,
      message: p.message || '',
      status: 'succeeded',
      provider: 'mercadopago',
      mpPaymentId: p.mpPaymentId,
      createdAt: nowIso,
    });
    tx.update(db.doc(`lives/${p.liveId}`), {
      donationTotal: FieldValue.increment(p.amount),
      donationCount: FieldValue.increment(1),
    });
    tx.set(db.collection('transactions').doc(), {
      userId: p.toUserId, type: 'donation_received', description: `Doação recebida na live: ${p.liveTitle || ''}`.trim(),
      amount: p.creatorValue, amountBruto: p.amount, uouFee: p.commission, liveId: p.liveId,
      fromUserId: p.fromUserId, provider: 'mercadopago', date: nowIso,
    });
    tx.set(db.collection('transactions').doc(), {
      userId: p.fromUserId, type: 'donation_sent', description: `Doação na live: ${p.liveTitle || ''}`.trim(),
      amount: p.amount, liveId: p.liveId, toUserId: p.toUserId, provider: 'mercadopago', date: nowIso,
    });
    tx.set(db.collection('notifications').doc(), {
      userId: p.toUserId, type: 'donation',
      message: `doou ${p.amount.toFixed(2).replace('.', ',')} na sua live (você recebe ${p.creatorValue.toFixed(2).replace('.', ',')})`,
      fromUserId: p.fromUserId, fromUserName: p.fromUserName || 'Usuário', fromUserPhoto: p.fromUserPhoto || '',
      liveId: p.liveId, amount: p.creatorValue, read: false, createdAt: nowIso,
    });
    return true;
  });
  return done;
}

// Confirma o pagamento de um ingresso (idempotente): libera o acesso e registra extrato e aviso.
async function finalizeTicket(opId) {
  const payRef = db.doc(`mp_payments/${opId}`);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(payRef);
    if (!snap.exists) return false;
    const p = snap.data();
    if (p.finalizedAt) return false; // já processado
    const nowIso = new Date().toISOString();
    tx.update(payRef, { status: 'approved', finalizedAt: nowIso });
    tx.set(db.doc(`live_access/${p.liveId}_${p.fromUserId}`), {
      hasPreviewed: true,
      hasPaid: true,
      payOpId: opId,
      liveId: p.liveId,
      userId: p.fromUserId,
      paidAt: nowIso,
      provider: 'mercadopago',
    }, { merge: true });
    tx.set(db.collection('transactions').doc(), {
      userId: p.fromUserId, type: 'live_entry', description: `Entrada na live: ${p.liveTitle || ''}`.trim(),
      amount: p.amount, liveId: p.liveId, provider: 'mercadopago', date: nowIso,
    });
    tx.set(db.collection('transactions').doc(), {
      userId: p.toUserId, type: 'live_revenue', description: `Receita da live: ${p.liveTitle || ''}`.trim(),
      amount: p.creatorValue, amountBruto: p.amount, uouFee: p.commission, liveId: p.liveId,
      fromUserId: p.fromUserId, provider: 'mercadopago', visibleInPersonalExtract: true, date: nowIso,
    });
    tx.set(db.collection('notifications').doc(), {
      userId: p.toUserId, type: 'live_payment',
      message: `entrou na sua live e pagou ${p.amount.toFixed(2).replace('.', ',')} (você recebe ${p.creatorValue.toFixed(2).replace('.', ',')})`,
      fromUserId: p.fromUserId, fromUserName: p.fromUserName || 'Usuário', fromUserPhoto: p.fromUserPhoto || '',
      liveId: p.liveId, amount: p.creatorValue, read: false, createdAt: nowIso,
    });
    return true;
  });
}

// Confirma um pagamento conforme o tipo (doação ou ingresso)
function finalizeByKind(p, opId) {
  return p.kind === 'live_ticket' ? finalizeTicket(opId) : finalizeDonation(opId);
}

// 5) O espectador pede o Pix de uma doação.
exports.mpCreatePixDonation = onCall({ secrets: [MP_CLIENT_SECRET, MP_TEST_ACCESS_TOKEN] }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');

  const liveId = String(request.data?.liveId || '');
  const amount = roundCents(Number(request.data?.amount));
  const message = String(request.data?.message || '').trim().slice(0, 140);
  if (!liveId) throw new HttpsError('invalid-argument', 'Live inválida.');
  if (!Number.isFinite(amount) || amount < MIN_DONATION || amount > MAX_DONATION) {
    throw new HttpsError('invalid-argument', `O valor da doação deve ficar entre R$ ${MIN_DONATION},00 e R$ ${MAX_DONATION},00.`);
  }

  const liveSnap = await db.doc(`lives/${liveId}`).get();
  if (!liveSnap.exists) throw new HttpsError('not-found', 'Live não encontrada.');
  const live = liveSnap.data();
  if (live.status !== 'live') throw new HttpsError('failed-precondition', 'Esta live não está no ar.');
  const creatorId = live.userId;
  if (!creatorId || creatorId === uid) throw new HttpsError('failed-precondition', 'Você não pode doar para a sua própria live.');

  const seller = await getSellerAccess(creatorId);
  if (!seller) throw new HttpsError('failed-precondition', 'Este criador ainda não recebe doações.');

  // Trava de ambiente: sandbox só com conta de teste; produção só com conta real.
  const testSeller = isTestAccount(seller.account);
  const mode = MP_MODE.value();
  if (mode === 'sandbox' && !testSeller) {
    console.error('[mpCreatePixDonation] bloqueado: conta REAL conectada com o sistema em modo sandbox', creatorId);
    throw new HttpsError('failed-precondition', 'Doações indisponíveis no momento.');
  }
  if (mode === 'production' && testSeller) {
    throw new HttpsError('failed-precondition', 'Doações indisponíveis no momento.');
  }

  const rules = await loadRules(db);
  const calc = commissionFor('donLive', amount, rules);
  if (calc.total <= 0 || calc.total >= amount) {
    throw new HttpsError('failed-precondition', 'Não foi possível calcular a doação. Tente outro valor.');
  }

  const userSnap = await db.doc(`users/${uid}`).get();
  const u = userSnap.exists ? userSnap.data() : {};
  const fromUserName = u.name || 'Usuário';
  const opId = crypto.randomUUID().replace(/-/g, '');
  const payerEmail = request.auth.token.email || u.email;
  if (!payerEmail) throw new HttpsError('failed-precondition', 'Sua conta não tem e-mail cadastrado.');

  const body = {
    transaction_amount: amount,
    description: `Doação na live: ${String(live.title || '').slice(0, 60)}`,
    payment_method_id: 'pix',
    payer: { email: payerEmail, first_name: String(fromUserName).split(' ')[0] },
    application_fee: calc.total,
    external_reference: opId,
    notification_url: WEBHOOK_URL,
    date_of_expiration: pixExpiry(PIX_MINUTES),
  };
  const resp = await fetch('https://api.mercadopago.com/v1/payments', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${paymentToken(seller)}`,
      'Content-Type': 'application/json',
      'X-Idempotency-Key': opId,
    },
    body: JSON.stringify(body),
  });
  const mp = await resp.json();
  const td = mp?.point_of_interaction?.transaction_data;
  if (!resp.ok || !td?.qr_code) {
    console.error('[mpCreatePixDonation] Mercado Pago recusou', resp.status, JSON.stringify(mp).slice(0, 800));
    throw new HttpsError('internal', `Não foi possível gerar o Pix agora. (${mp?.message || mp?.error || resp.status})`);
  }

  await db.doc(`mp_payments/${opId}`).set({
    kind: 'donation_live',
    mode,
    liveId,
    liveTitle: live.title || '',
    fromUserId: uid,
    fromUserName,
    fromUserPhoto: u.photoURL || '',
    toUserId: creatorId,
    message,
    amount,
    commission: calc.total,
    creatorValue: calc.creator,
    breakdown: calc.items,
    rulesSnapshot: { donation: rules.donation, extraFees: rules.extraFees, mercadoPago: rules.mercadoPago },
    mpPaymentId: String(mp.id),
    status: mp.status || 'pending',
    createdAt: new Date().toISOString(),
    expiresAt: body.date_of_expiration,
  });

  return {
    opId,
    amount,
    qrCode: td.qr_code,
    qrCodeBase64: td.qr_code_base64 || null,
    expiresInMinutes: PIX_MINUTES,
    sandbox: mode === 'sandbox',
  };
});

// 5b) O espectador pede o Pix do ingresso de uma live paga.
exports.mpCreatePixLiveTicket = onCall({ secrets: [MP_CLIENT_SECRET, MP_TEST_ACCESS_TOKEN] }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  const liveId = String(request.data?.liveId || '');
  if (!liveId) throw new HttpsError('invalid-argument', 'Live inválida.');

  const liveSnap = await db.doc(`lives/${liveId}`).get();
  if (!liveSnap.exists) throw new HttpsError('not-found', 'Live não encontrada.');
  const live = liveSnap.data();
  if (live.status === 'ended') throw new HttpsError('failed-precondition', 'Esta live já foi encerrada.');
  if (live.isPremium) throw new HttpsError('failed-precondition', 'Lives premiadas estão indisponíveis no momento.');
  const price = roundCents(Number(live.price) || 0);
  if (price <= 0) throw new HttpsError('failed-precondition', 'Esta live é gratuita.');
  const creatorId = live.userId;
  if (!creatorId || creatorId === uid) throw new HttpsError('failed-precondition', 'Você não pode comprar a sua própria live.');

  const accessSnap = await db.doc(`live_access/${liveId}_${uid}`).get();
  if (accessSnap.exists && accessSnap.data().hasPaid === true) return { alreadyPaid: true };

  const seller = await getSellerAccess(creatorId);
  if (!seller) throw new HttpsError('failed-precondition', 'Este criador ainda não recebe pagamentos.');

  // Trava de ambiente: sandbox só com conta de teste; produção só com conta real.
  const testSeller = isTestAccount(seller.account);
  const mode = MP_MODE.value();
  if ((mode === 'sandbox' && !testSeller) || (mode === 'production' && testSeller)) {
    console.error('[mpCreatePixLiveTicket] bloqueado: conta incompatível com o modo', mode, creatorId);
    throw new HttpsError('failed-precondition', 'Pagamentos indisponíveis no momento.');
  }

  const rules = await loadRules(db);
  const calc = commissionFor('live', price, rules);
  if (calc.total <= 0 || calc.total >= price) {
    throw new HttpsError('failed-precondition', 'Não foi possível calcular o valor desta live.');
  }

  const userSnap = await db.doc(`users/${uid}`).get();
  const u = userSnap.exists ? userSnap.data() : {};
  const fromUserName = u.name || 'Usuário';
  const payerEmail = request.auth.token.email || u.email;
  if (!payerEmail) throw new HttpsError('failed-precondition', 'Sua conta não tem e-mail cadastrado.');
  const opId = crypto.randomUUID().replace(/-/g, '');

  const body = {
    transaction_amount: price,
    description: `Ingresso: ${String(live.title || '').slice(0, 60)}`,
    payment_method_id: 'pix',
    payer: { email: payerEmail, first_name: String(fromUserName).split(' ')[0] },
    application_fee: calc.total,
    external_reference: opId,
    notification_url: WEBHOOK_URL,
    date_of_expiration: pixExpiry(PIX_MINUTES),
  };
  const resp = await fetch('https://api.mercadopago.com/v1/payments', {
    method: 'POST',
    headers: { Authorization: `Bearer ${paymentToken(seller)}`, 'Content-Type': 'application/json', 'X-Idempotency-Key': opId },
    body: JSON.stringify(body),
  });
  const mp = await resp.json();
  const td = mp?.point_of_interaction?.transaction_data;
  if (!resp.ok || !td?.qr_code) {
    console.error('[mpCreatePixLiveTicket] Mercado Pago recusou', resp.status, JSON.stringify(mp).slice(0, 800));
    throw new HttpsError('internal', `Não foi possível gerar o Pix agora. (${mp?.message || mp?.error || resp.status})`);
  }

  await db.doc(`mp_payments/${opId}`).set({
    kind: 'live_ticket',
    mode,
    liveId,
    liveTitle: live.title || '',
    fromUserId: uid,
    fromUserName,
    fromUserPhoto: u.photoURL || '',
    toUserId: creatorId,
    amount: price,
    commission: calc.total,
    creatorValue: calc.creator,
    breakdown: calc.items,
    rulesSnapshot: { live: rules.live, extraFees: rules.extraFees, mercadoPago: rules.mercadoPago },
    mpPaymentId: String(mp.id),
    status: mp.status || 'pending',
    createdAt: new Date().toISOString(),
    expiresAt: body.date_of_expiration,
  });

  return {
    opId,
    amount: price,
    qrCode: td.qr_code,
    qrCodeBase64: td.qr_code_base64 || null,
    expiresInMinutes: PIX_MINUTES,
    sandbox: mode === 'sandbox',
  };
});

// 6) A tela consulta o pagamento até ele ser aprovado (o webhook entra depois como reforço).
exports.mpCheckPayment = onCall({ secrets: [MP_CLIENT_SECRET, MP_TEST_ACCESS_TOKEN] }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  const opId = String(request.data?.opId || '');
  if (!opId) throw new HttpsError('invalid-argument', 'Pagamento inválido.');

  const ref = db.doc(`mp_payments/${opId}`);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Pagamento não encontrado.');
  const p = snap.data();
  if (p.fromUserId !== uid) throw new HttpsError('permission-denied', 'Pagamento de outra pessoa.');
  if (p.finalizedAt) return { status: 'approved' };
  if (['cancelled', 'rejected', 'expired'].includes(p.status)) return { status: p.status };

  const seller = await getSellerAccess(p.toUserId);
  if (!seller) return { status: p.status };
  const resp = await fetch(`https://api.mercadopago.com/v1/payments/${p.mpPaymentId}`, {
    headers: { Authorization: `Bearer ${paymentToken(seller)}` },
  });
  const mp = await resp.json();
  if (!resp.ok) {
    console.error('[mpCheckPayment] consulta falhou', resp.status, mp?.message);
    return { status: p.status };
  }
  // Confere valor e referência antes de dar o pagamento por bom
  if (mp.status === 'approved') {
    if (Number(mp.transaction_amount) !== Number(p.amount) || String(mp.external_reference) !== opId) {
      console.error('[mpCheckPayment] pagamento não confere', opId);
      return { status: 'pending' };
    }
    await finalizeByKind(p, opId);
    return { status: 'approved' };
  }
  if (mp.status && mp.status !== p.status) await ref.update({ status: mp.status });
  return { status: mp.status || p.status };
});

// 7) SÓ SANDBOX: o Pix de teste não pode ser pago de verdade; este botão simula a aprovação
// para testar o resto do fluxo (doação na live, extrato, aviso). Em produção recusa sempre.
exports.mpSandboxApprove = onCall(async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (MP_MODE.value() !== 'sandbox') throw new HttpsError('failed-precondition', 'Indisponível.');
  const opId = String(request.data?.opId || '');
  const snap = await db.doc(`mp_payments/${opId}`).get();
  if (!snap.exists) throw new HttpsError('not-found', 'Pagamento não encontrado.');
  const p = snap.data();
  if (p.fromUserId !== uid) throw new HttpsError('permission-denied', 'Pagamento de outra pessoa.');
  if (p.mode !== 'sandbox') throw new HttpsError('failed-precondition', 'Indisponível.');
  await finalizeByKind(p, opId);
  return { status: 'approved' };
});

// 8) Webhook: o Mercado Pago avisa aqui quando um pagamento muda de situação (mesmo com o site fechado).
// Confere a assinatura, busca o pagamento no Mercado Pago (nunca confia só no aviso) e confirma de forma idempotente.
function validSignature(req, secret) {
  try {
    const sig = String(req.get('x-signature') || '');
    const requestId = String(req.get('x-request-id') || '');
    const parts = Object.fromEntries(sig.split(',').map((kv) => {
      const i = kv.indexOf('=');
      return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()];
    }));
    if (!parts.ts || !parts.v1) return false;
    let dataId = String(req.query['data.id'] || req.body?.data?.id || '');
    if (/^[A-Za-z0-9]+$/.test(dataId)) dataId = dataId.toLowerCase();
    let manifest = '';
    if (dataId) manifest += `id:${dataId};`;
    if (requestId) manifest += `request-id:${requestId};`;
    manifest += `ts:${parts.ts};`;
    const expected = crypto.createHmac('sha256', secret).update(manifest).digest('hex');
    const a = Buffer.from(expected);
    const b = Buffer.from(parts.v1);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch (e) {
    return false;
  }
}

exports.mpWebhook = onRequest({ secrets: [MP_WEBHOOK_SECRET, MP_CLIENT_SECRET, MP_TEST_ACCESS_TOKEN] }, async (req, res) => {
  if (req.method !== 'POST') { res.status(405).send('method not allowed'); return; }
  if (!validSignature(req, MP_WEBHOOK_SECRET.value())) {
    console.error('[mpWebhook] assinatura inválida');
    res.status(401).send('invalid signature');
    return;
  }
  try {
    const type = String(req.body?.type || req.query.type || '');
    const mpId = String(req.query['data.id'] || req.body?.data?.id || '');
    // Só nos interessa pagamento. Qualquer outro aviso: responde 200 para o Mercado Pago não reenviar.
    if (type !== 'payment' || !mpId) { res.status(200).send('ignored'); return; }

    const q = await db.collection('mp_payments').where('mpPaymentId', '==', mpId).limit(1).get();
    if (q.empty) { res.status(200).send('unknown payment'); return; } // aviso de teste do painel ou pagamento que não é nosso
    const doc = q.docs[0];
    const opId = doc.id;
    const p = doc.data();
    if (p.finalizedAt) { res.status(200).send('already done'); return; }

    const seller = await getSellerAccess(p.toUserId);
    if (!seller) { res.status(200).send('no seller'); return; }
    const resp = await fetch(`https://api.mercadopago.com/v1/payments/${mpId}`, {
      headers: { Authorization: `Bearer ${paymentToken(seller)}` },
    });
    const mp = await resp.json();
    if (!resp.ok) {
      console.error('[mpWebhook] consulta falhou', resp.status, mp?.message);
      res.status(500).send('lookup failed'); // 500 faz o Mercado Pago tentar de novo mais tarde
      return;
    }
    if (mp.status === 'approved') {
      if (Number(mp.transaction_amount) !== Number(p.amount) || String(mp.external_reference) !== opId) {
        console.error('[mpWebhook] pagamento não confere', opId);
        res.status(200).send('mismatch');
        return;
      }
      await finalizeByKind(p, opId);
    } else if (mp.status && mp.status !== p.status) {
      await doc.ref.update({ status: mp.status });
    }
    res.status(200).send('ok');
  } catch (e) {
    console.error('[mpWebhook] erro', e);
    res.status(500).send('error');
  }
});

// ---------------------------------------------------------------------------
// DIAGNÓSTICO TEMPORÁRIO PARA O SUPORTE DO MERCADO PAGO (sandbox): refaz a chamada com o token OAuth
// do vendedor de teste e devolve data/hora, request ID e resposta, sem token nem dados pessoais.
// REMOVER depois que o suporte responder.
// ---------------------------------------------------------------------------
exports.mpDiagOAuth = onCall({ secrets: [MP_CLIENT_SECRET] }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  if (MP_MODE.value() !== 'sandbox') throw new HttpsError('failed-precondition', 'Só em modo sandbox.');
  const seller = await getSellerAccess(uid);
  if (!seller || !isTestAccount(seller.account)) throw new HttpsError('failed-precondition', 'Conecte uma conta de teste.');
  const payerEmail = request.auth.token.email || 'sem-email@example.com';

  const out = [];
  for (const withFee of [false, true]) {
    const key = crypto.randomUUID().replace(/-/g, '');
    const body = {
      transaction_amount: 5,
      description: 'Teste Pix marketplace (diagnostico)',
      payment_method_id: 'pix',
      payer: { email: payerEmail, first_name: 'Teste' },
      external_reference: key,
      date_of_expiration: pixExpiry(30),
    };
    if (withFee) body.application_fee = 1.25;
    const started = new Date();
    const shown = { ...body, payer: { email: '[omitido]', first_name: '[omitido]' } };
    try {
      const resp = await fetch('https://api.mercadopago.com/v1/payments', {
        method: 'POST',
        headers: { Authorization: `Bearer ${seller.accessToken}`, 'Content-Type': 'application/json', 'X-Idempotency-Key': key },
        body: JSON.stringify(body),
      });
      const text = await resp.text();
      let parsed;
      try { parsed = JSON.parse(text); } catch { parsed = text.slice(0, 600); }
      out.push({
        caso: withFee ? 'Com application_fee' : 'Sem application_fee',
        dataHoraUTC: started.toISOString(),
        dataHoraBrasilia: new Date(started.getTime() - 3 * 3600 * 1000).toISOString().replace('Z', '-03:00'),
        requisicao: `POST https://api.mercadopago.com/v1/payments (X-Idempotency-Key: ${key})`,
        corpoDaRequisicao: shown,
        httpStatus: resp.status,
        requestId: resp.headers.get('x-request-id') || null,
        corpoDaResposta: parsed,
      });
    } catch (e) {
      out.push({ caso: withFee ? 'Com application_fee' : 'Sem application_fee', erroDeRede: String(e?.message || e) });
    }
  }
  return {
    aplicacao: MP_CLIENT_ID.value(),
    vendedorDeTesteUserId: (await db.doc(`mp_connections/${uid}`).get()).data()?.mpUserId || null,
    resultados: out,
  };
});
