// src/pages/EntryGate.jsx
// Portão de entrada (igual ao app): 1) Termos de Uso  2) Confirmar e-mail  3) Escolher @usuario.
// Só libera o resto do site quando as 3 etapas estiverem resolvidas.
import React, { useEffect, useRef, useState } from 'react';
import { signOut } from 'firebase/auth';
import { addDoc, collection, doc, updateDoc } from 'firebase/firestore';
import { sendEmailVerification } from 'firebase/auth';
import { auth, db } from '../firebase';
import { TERMS_TEXT, TERMS_VERSION } from '../lib/terms';
import { checkHandleAvailability, claimUsername, generateFromName, sanitizeHandle, validateHandle } from '../lib/username';

const HINTS = {
  invalid: 'Use de 3 a 20 caracteres: letras, números, ponto e _.',
  taken: 'Este nome de usuário já está em uso.',
  pending: 'Este nome está reservado no momento. Tente outro.',
  error: 'Não foi possível checar agora. Você ainda pode tentar salvar.',
};

export default function EntryGate({ user, needs, userData, onChange }) {
  const step = needs.terms ? 'terms' : needs.email ? 'email' : 'handle';

  return (
    <div style={styles.page}>
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" />
      <div style={styles.card}>
        <h1 style={styles.logo}>UOU</h1>
        {step === 'terms' && <TermsStep user={user} onChange={onChange} />}
        {step === 'email' && <EmailStep user={user} onChange={onChange} />}
        {step === 'handle' && <HandleStep user={user} userData={userData} onChange={onChange} />}
      </div>
    </div>
  );
}

function TermsStep({ user, onChange }) {
  const [atEnd, setAtEnd] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const boxRef = useRef(null);

  useEffect(() => {
    const el = boxRef.current;
    if (el && el.scrollHeight <= el.clientHeight + 8) setAtEnd(true);
  }, []);

  const onScroll = (e) => {
    const el = e.currentTarget;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 24) setAtEnd(true);
  };

  const accept = async () => {
    setSaving(true);
    setError('');
    try {
      const now = new Date().toISOString();
      await updateDoc(doc(db, 'users', user.uid), { termsAcceptedVersion: TERMS_VERSION, termsAcceptedAt: now });
      // Registro permanente do aceite (mesmo formato do app)
      await addDoc(collection(db, 'terms_acceptances'), {
        userId: user.uid,
        userName: user.displayName || '',
        userEmail: user.email || '',
        termsVersion: TERMS_VERSION,
        termsText: TERMS_TEXT,
        acceptedAt: now,
        platform: 'web',
      });
      onChange({ terms: false });
    } catch (e) {
      console.error('[EntryGate] erro ao registrar aceite:', e);
      setError('Não foi possível registrar o aceite. Tente novamente.');
    } finally {
      setSaving(false);
    }
  };

  const decline = () => {
    if (window.confirm('Você precisa aceitar os Termos de Uso para continuar. Ao recusar, sua sessão será encerrada.')) {
      signOut(auth);
    }
  };

  return (
    <>
      <h2 style={styles.title}>Termos de Uso — UOU Beta</h2>
      <p style={styles.sub}>Leia e role até o final para poder aceitar.</p>
      <div ref={boxRef} onScroll={onScroll} style={styles.terms}>{TERMS_TEXT}</div>
      {error && <p style={styles.error}>{error}</p>}
      <button type="button" style={styles.primary(!atEnd || saving)} disabled={!atEnd || saving} onClick={accept}>
        {saving ? 'Salvando...' : atEnd ? 'Li e aceito' : 'Role até o final para aceitar'}
      </button>
      <button type="button" style={styles.link} onClick={decline}>Não aceito, sair</button>
    </>
  );
}

function EmailStep({ user, onChange }) {
  const [checking, setChecking] = useState(false);
  const [msg, setMsg] = useState('');

  const check = async () => {
    setChecking(true);
    setMsg('');
    try {
      await auth.currentUser.reload();
      if (auth.currentUser.emailVerified) onChange({ email: false });
      else setMsg('Ainda não encontramos a confirmação. Clique no link do e-mail e tente de novo.');
    } catch (e) {
      console.error('[EntryGate] erro ao verificar e-mail:', e);
      setMsg('Não foi possível verificar agora. Tente novamente.');
    } finally {
      setChecking(false);
    }
  };

  const resend = async () => {
    setMsg('');
    try {
      await sendEmailVerification(auth.currentUser);
      setMsg('E-mail reenviado! Confira a caixa de entrada (e o spam).');
    } catch (e) {
      console.error('[EntryGate] erro ao reenviar:', e);
      setMsg('Não foi possível reenviar agora. Tente de novo em instantes.');
    }
  };

  return (
    <>
      <h2 style={styles.title}>Confirme seu e-mail</h2>
      <p style={styles.sub}>
        Enviamos um link de confirmação para <b style={{ color: '#fff' }}>{user.email}</b>.
        Clique nele (veja também o spam) e volte aqui.
      </p>
      {msg && <p style={styles.info}>{msg}</p>}
      <button type="button" style={styles.primary(checking)} disabled={checking} onClick={check}>
        {checking ? 'Verificando...' : 'Já confirmei, verificar'}
      </button>
      <button type="button" style={styles.outline} onClick={resend}>Reenviar e-mail</button>
      <button type="button" style={styles.link} onClick={() => signOut(auth)}>Sair</button>
    </>
  );
}

function HandleStep({ user, userData, onChange }) {
  const [handle, setHandle] = useState('');
  const [hint, setHint] = useState(null); // null | 'checking' | 'free' | chave de HINTS
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const seq = useRef(0);

  // Sugestão inicial a partir do nome (primeira opção livre)
  useEffect(() => {
    let alive = true;
    (async () => {
      const name = userData?.name || user.displayName || (user.email || '').split('@')[0];
      for (const c of generateFromName(name).slice(0, 8)) {
        const r = await checkHandleAvailability(c, user.uid);
        if (!alive) return;
        if (r === null || r === 'mine') { setHandle(c); return; }
      }
    })();
    return () => { alive = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!handle) { setHint(null); return undefined; }
    if (!validateHandle(handle)) { setHint('invalid'); return undefined; }
    setHint('checking');
    const id = ++seq.current;
    const t = setTimeout(async () => {
      const r = await checkHandleAvailability(handle, user.uid);
      if (id !== seq.current) return;
      setHint(r === null || r === 'mine' ? 'free' : r);
    }, 400);
    return () => clearTimeout(t);
  }, [handle, user.uid]);

  const save = async () => {
    if (!validateHandle(handle) || saving) return;
    setSaving(true);
    setError('');
    const res = await claimUsername(user.uid, handle);
    if (res.ok) {
      onChange({ handle: false });
    } else {
      setError(res.reason === 'taken' || res.reason === 'no-pending'
        ? 'Este nome de usuário já está em uso. Escolha outro.'
        : 'Não foi possível salvar. Tente novamente.');
    }
    setSaving(false);
  };

  const blocked = !validateHandle(handle) || hint === 'taken' || hint === 'pending' || saving;

  return (
    <>
      <h2 style={styles.title}>Escolha seu nome de usuário</h2>
      <p style={styles.sub}>Seu identificador único no UOU (ex.: @joao.silva).</p>
      <div style={styles.handleRow}>
        <span style={styles.at}>@</span>
        <input
          style={styles.input}
          value={handle}
          maxLength={20}
          autoFocus
          placeholder="seu.usuario"
          onChange={(e) => setHandle(sanitizeHandle(e.target.value))}
          onKeyDown={(e) => { if (e.key === 'Enter') save(); }}
        />
      </div>
      <p style={hint === 'free' ? styles.ok : styles.hint}>
        {hint === 'checking' ? 'Verificando...' : hint === 'free' ? 'Disponível ✓' : HINTS[hint] || ''}
      </p>
      {error && <p style={styles.error}>{error}</p>}
      <button type="button" style={styles.primary(blocked)} disabled={blocked} onClick={save}>
        {saving ? 'Salvando...' : 'Salvar'}
      </button>
      <button type="button" style={styles.link} onClick={() => signOut(auth)}>Sair</button>
    </>
  );
}

const styles = {
  page: { minHeight: '100vh', backgroundColor: '#010208', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, fontFamily: "'Plus Jakarta Sans', -apple-system, sans-serif" },
  card: { width: '100%', maxWidth: 520, backgroundColor: '#0d0d0d', border: '1px solid #1a1a1a', borderRadius: 18, padding: 28, display: 'flex', flexDirection: 'column', gap: 12, color: '#f0f0f0' },
  logo: { margin: 0, textAlign: 'center', color: '#52fa35', fontSize: 28, fontWeight: 800 },
  title: { margin: '4px 0 0', textAlign: 'center', fontSize: 19, fontWeight: 700 },
  sub: { margin: 0, textAlign: 'center', color: '#8a8a95', fontSize: 14, lineHeight: 1.45 },
  terms: { height: 320, overflowY: 'auto', whiteSpace: 'pre-wrap', fontSize: 13, lineHeight: 1.5, color: '#ccc', backgroundColor: '#080808', border: '1px solid #1a1a1a', borderRadius: 12, padding: 14 },
  primary: (disabled) => ({ height: 46, borderRadius: 12, border: 'none', fontWeight: 700, fontSize: 14, cursor: disabled ? 'not-allowed' : 'pointer', backgroundColor: '#52fa35', color: '#000', opacity: disabled ? 0.45 : 1 }),
  outline: { height: 44, borderRadius: 12, border: '1px solid #2a2a2a', background: 'transparent', color: '#ddd', fontWeight: 600, fontSize: 14, cursor: 'pointer' },
  link: { background: 'none', border: 'none', color: '#8a8a95', fontSize: 13, cursor: 'pointer', padding: 6 },
  handleRow: { display: 'flex', alignItems: 'center', gap: 6, backgroundColor: '#080808', border: '1px solid #2a2a2a', borderRadius: 12, padding: '0 14px', height: 46 },
  at: { color: '#8a8a95', fontSize: 16 },
  input: { flex: 1, background: 'transparent', border: 'none', outline: 'none', color: '#fff', fontSize: 16, fontFamily: 'inherit' },
  hint: { margin: 0, minHeight: 18, color: '#8a8a95', fontSize: 12 },
  ok: { margin: 0, minHeight: 18, color: '#52fa35', fontSize: 12 },
  info: { margin: 0, textAlign: 'center', color: '#52fa35', fontSize: 13 },
  error: { margin: 0, textAlign: 'center', color: '#ff5a5f', fontSize: 13 },
};
