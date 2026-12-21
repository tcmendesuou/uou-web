// src/pages/Pagamentos.jsx
// Aba "Pagamentos" do modo Criador: conexão com o Mercado Pago (e, depois, ganhos e histórico).
import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Wallet } from 'lucide-react';
import { doc, onSnapshot } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { auth, db, functions } from '../firebase';

export default function Pagamentos() {
  const uid = auth.currentUser?.uid;
  const [searchParams, setSearchParams] = useSearchParams();
  const [user, setUser] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(() => searchParams.get('mp') || '');
  const [diag, setDiag] = useState(null); // DIAGNÓSTICO TEMPORÁRIO para o suporte do Mercado Pago
  const [acct, setAcct] = useState(null); // resumo da conta conectada (nome, e-mail mascarado, modo)

  useEffect(() => {
    if (!uid) return undefined;
    return onSnapshot(doc(db, 'users', uid), (snap) => setUser(snap.exists() ? snap.data() : {}), () => setUser({}));
  }, [uid]);

  // Quando está conectado, busca o resumo da conta no servidor
  const isConnected = user?.mpConnected === true;
  useEffect(() => {
    if (!isConnected) { setAcct(null); return undefined; }
    let alive = true;
    httpsCallable(functions, 'mpGetStatus')()
      .then(({ data }) => { if (alive) setAcct(data); })
      .catch((err) => console.warn('[Pagamentos] resumo da conta indisponível:', err?.message));
    return () => { alive = false; };
  }, [isConnected]);

  // Limpa o ?mp=... do endereço (o resultado fica guardado em msg)
  useEffect(() => {
    if (searchParams.get('mp')) setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams]);

  const connect = async () => {
    setBusy(true);
    setMsg('');
    try {
      const { data } = await httpsCallable(functions, 'mpConnectStart')();
      window.location.href = data.url;
    } catch (err) {
      console.error('[Pagamentos] conectar Mercado Pago falhou:', err);
      setMsg('falha:' + (err?.code || err?.message || 'erro'));
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (!window.confirm('Desconectar o Mercado Pago? Você deixa de receber doações e de vender lives pagas até conectar de novo.')) return;
    setBusy(true);
    setMsg('');
    try {
      await httpsCallable(functions, 'mpDisconnect')();
      setMsg('desconectado');
    } catch (err) {
      console.error('[Pagamentos] desconectar falhou:', err);
      setMsg('falha:' + (err?.code || err?.message || 'erro'));
    } finally {
      setBusy(false);
    }
  };

  // DIAGNÓSTICO TEMPORÁRIO (sandbox): remover quando o suporte responder
  const runDiag = async () => {
    setBusy(true);
    setDiag(null);
    try {
      const { data } = await httpsCallable(functions, 'mpDiagOAuth')();
      setDiag(JSON.stringify(data, null, 2));
    } catch (err) {
      setDiag('Erro: ' + (err?.message || err));
    } finally {
      setBusy(false);
    }
  };

  const connected = user?.mpConnected === true;

  return (
    <div style={s.page}>
      <h2 style={s.title}>Pagamentos</h2>

      <section style={s.card}>
        <div style={s.cardHead}>
          <Wallet size={22} color="#52fa35" />
          <div style={{ flex: 1 }}>
            <h3 style={s.h3}>Receber pagamentos (Mercado Pago)</h3>
            <p style={s.muted}>
              {connected
                ? `Conta conectada${user.mpConnectedAt ? ` em ${new Date(user.mpConnectedAt).toLocaleDateString('pt-BR')}` : ''}. Você já pode receber doações e vender lives pagas.`
                : 'Conecte sua conta do Mercado Pago para receber doações e vender lives pagas. Lives gratuitas não precisam disso.'}
            </p>
          </div>
          {user === null ? null : connected ? (
            <>
              <span style={{ ...s.badge, color: '#52fa35', borderColor: '#52fa35' }}>Conectado</span>
              <button type="button" style={s.btnGhost} onClick={disconnect} disabled={busy}>
                {busy ? '…' : 'Desconectar'}
              </button>
            </>
          ) : (
            <button type="button" style={s.btn} onClick={connect} disabled={busy}>
              {busy ? 'Abrindo…' : 'Conectar Mercado Pago'}
            </button>
          )}
        </div>
        {connected && acct?.connected && (
          <div style={s.acct}>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={s.acctName}>{acct.name || acct.nickname || 'Conta do Mercado Pago'}</span>
              {acct.nickname && acct.name && acct.nickname !== acct.name ? <span style={s.acctSub}> · {acct.nickname}</span> : null}
              {acct.email ? <span style={s.acctSub}> · {acct.email}</span> : null}
            </span>
            {acct.isTestAccount
              ? <span style={{ ...s.badge, color: '#FFD700', borderColor: '#FFD700' }}>Conta de teste</span>
              : <span style={{ ...s.badge, color: '#ff9f43', borderColor: '#ff9f43' }}>Conta real</span>}
          </div>
        )}
        {connected && acct?.isTestAccount && (
          <div style={{ marginTop: 14 }}>
            <button type="button" style={s.btnGhost} onClick={runDiag} disabled={busy}>Gerar relatório para o suporte (teste)</button>
            {diag && <pre style={{ marginTop: 10, padding: 10, background: '#12121a', border: '1px solid #20202a', borderRadius: 10, fontSize: 11, color: '#cfcfd6', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{diag}</pre>}
          </div>
        )}
        {msg === 'desconectado' && <p style={s.muted}>Mercado Pago desconectado. Para remover a autorização também na sua conta, abra o Mercado Pago, em Configurações, e procure as conexões de aplicativos.</p>}
        {msg === 'ok' && <p style={s.ok}>Pronto! Sua conta do Mercado Pago foi conectada.</p>}
        {msg === 'expirado' && <p style={s.err}>O pedido de conexão expirou. Toque em "Conectar Mercado Pago" para tentar de novo.</p>}
        {msg === 'erro' && <p style={s.err}>Não foi possível conectar o Mercado Pago. Tente de novo em instantes.</p>}
        {msg.startsWith('falha:') && <p style={s.err}>Não foi possível iniciar a conexão agora. ({msg.slice(6)})</p>}
      </section>
    </div>
  );
}

const s = {
  page: { maxWidth: 760, margin: '0 auto', color: '#f0f0f0', fontFamily: 'inherit' },
  title: { fontSize: 24, fontWeight: 800, margin: '0 0 20px' },
  card: { background: '#0b0b10', border: '1px solid #1f1f27', borderRadius: 16, padding: 20, marginBottom: 18 },
  cardHead: { display: 'flex', alignItems: 'center', gap: 14, marginBottom: 6 },
  h3: { margin: 0, fontSize: 15, fontWeight: 800, letterSpacing: 0.5 },
  muted: { color: '#8a8a95', fontSize: 13, margin: '2px 0 0' },
  btn: {
    display: 'flex', alignItems: 'center', gap: 6, background: 'rgba(82, 250, 53, 0.05)', color: '#52fa35',
    border: '1px solid #52fa35', borderRadius: 10, padding: '9px 14px', fontWeight: 700, fontSize: 13,
    cursor: 'pointer', fontFamily: 'inherit',
  },
  btnGhost: {
    background: 'transparent', color: '#bbb', border: '1px solid #333', borderRadius: 10, padding: '7px 12px',
    fontSize: 12, cursor: 'pointer', fontFamily: 'inherit',
  },
  acct: {
    display: 'flex', alignItems: 'center', gap: 10, marginTop: 14, padding: '10px 12px',
    background: '#12121a', border: '1px solid #20202a', borderRadius: 12,
  },
  acctName: { fontSize: 14, fontWeight: 700 },
  acctSub: { fontSize: 13, color: '#8a8a95' },
  badge: { border: '1px solid', borderRadius: 20, padding: '3px 10px', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' },
  ok: { color: '#52fa35', fontSize: 13, marginTop: 12 },
  err: { color: '#ff6b6b', fontSize: 13, marginTop: 10 },
};
