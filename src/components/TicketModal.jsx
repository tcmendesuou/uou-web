// src/components/TicketModal.jsx
// Ingresso de live paga por Pix (Mercado Pago): mostra o valor, gera o QR Code e espera a confirmação.
import React, { useEffect, useRef, useState } from 'react';
import { X, Copy, Check, Ticket } from 'lucide-react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';

const GREEN = '#52fa35';
const brl = (n) => `R$ ${(Number(n) || 0).toFixed(2).replace('.', ',')}`;

export default function TicketModal({ visible, onClose, live, onPaid }) {
  const [step, setStep] = useState('start'); // start | pix | done
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pix, setPix] = useState(null);
  const [copied, setCopied] = useState(false);
  const pollRef = useRef(null);
  const autoTried = useRef(false);

  const reset = () => { setStep('start'); setPix(null); setError(''); setBusy(false); setCopied(false); autoTried.current = false; };
  const close = () => { clearInterval(pollRef.current); reset(); onClose(); };

  useEffect(() => () => clearInterval(pollRef.current), []);

  const finish = () => {
    clearInterval(pollRef.current);
    setStep('done');
    if (onPaid) onPaid();
    setTimeout(() => { reset(); onClose(); }, 2500);
  };

  // Confere o pagamento a cada 4s enquanto o QR Code está na tela
  useEffect(() => {
    if (step !== 'pix' || !pix) return undefined;
    const check = async () => {
      try {
        const { data } = await httpsCallable(functions, 'mpCheckPayment')({ opId: pix.opId });
        if (data.status === 'approved') {
          finish();
        } else if (['cancelled', 'rejected', 'expired'].includes(data.status)) {
          clearInterval(pollRef.current);
          setError('O pagamento não foi concluído. Gere um novo Pix.');
          setStep('start');
        }
      } catch (err) {
        console.warn('[Ingresso] consulta do pagamento falhou:', err?.message);
      }
    };
    pollRef.current = setInterval(check, 4000);
    return () => clearInterval(pollRef.current);
  }, [step, pix]);

  const generate = async () => {
    if (busy || !live?.id) return;
    setBusy(true);
    setError('');
    try {
      const { data } = await httpsCallable(functions, 'mpCreatePixLiveTicket')({ liveId: live.id });
      if (data.alreadyPaid) { finish(); return; }
      setPix(data);
      setStep('pix');
    } catch (err) {
      console.error('[Ingresso] erro ao gerar o Pix:', err);
      setError(err?.message || 'Não foi possível gerar o Pix agora.');
    } finally {
      setBusy(false);
    }
  };

  // SÓ TESTE (sandbox): o servidor só aceita isto em modo de teste
  const simulate = async () => {
    try {
      await httpsCallable(functions, 'mpSandboxApprove')({ opId: pix.opId });
    } catch (err) {
      setError(err?.message || 'Não foi possível simular.');
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(pix.qrCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Não foi possível copiar. Selecione o código e copie manualmente.');
    }
  };

  // Gera o Pix assim que a janela abre (um clique a menos). Se falhar, o botão vira "Tentar de novo".
  useEffect(() => {
    if (visible && live?.id && step === 'start' && !autoTried.current) {
      autoTried.current = true;
      generate();
    }
    if (!visible) autoTried.current = false;
  }, [visible, live?.id, step]);

  if (!visible || !live) return null;

  return (
    <div style={s.overlay} onClick={close}>
      <div style={s.box} onClick={(e) => e.stopPropagation()}>
        <div style={s.head}>
          <h3 style={s.title}><Ticket size={18} color={GREEN} /> Ingresso da live</h3>
          <button type="button" style={s.x} onClick={close} aria-label="Fechar"><X size={20} /></button>
        </div>

        {step === 'start' && (
          <>
            <p style={s.liveTitle}>{live.title}</p>
            {live.userName && <p style={s.hint}>por {live.userName}</p>}
            <p style={s.amountBig}>{brl(live.price)}</p>
            <p style={s.hint}>O pagamento é feito por Pix. A entrada é liberada assim que for confirmado.</p>
            {error && <p style={s.error}>{error}</p>}
            <button type="button" style={s.primary(!busy)} onClick={generate} disabled={busy}>
              {busy ? 'Gerando Pix…' : error ? 'Tentar de novo' : `Pagar ${brl(live.price)} com Pix`}
            </button>
          </>
        )}

        {step === 'pix' && pix && (
          <>
            <p style={s.hint}>Abra o app do seu banco, escolha Pix e leia o QR Code ou use o código copia e cola.</p>
            {pix.qrCodeBase64 && (
              <img alt="QR Code do Pix" style={s.qr} src={`data:image/png;base64,${pix.qrCodeBase64}`} />
            )}
            <p style={s.amountBig}>{brl(pix.amount)}</p>
            <div style={s.code}>{pix.qrCode}</div>
            <button type="button" style={s.primary(true)} onClick={copy}>
              {copied ? <><Check size={16} /> Copiado</> : <><Copy size={16} /> Copiar código Pix</>}
            </button>
            {pix.sandbox && (
              <button type="button" style={{ ...s.primary(true), border: '1px solid #FFD700', color: '#FFD700', backgroundColor: 'rgba(255,215,0,0.08)' }} onClick={simulate}>
                Simular pagamento aprovado (só teste)
              </button>
            )}
            {error && <p style={s.error}>{error}</p>}
            <p style={s.wait}>Aguardando o pagamento… esta tela fecha sozinha quando for confirmado.</p>
          </>
        )}

        {step === 'done' && (
          <div style={{ textAlign: 'center', padding: '20px 0' }}>
            <Check size={42} color={GREEN} />
            <p style={{ ...s.title, justifyContent: 'center', marginTop: 12 }}>Pagamento confirmado!</p>
            <p style={s.hint}>Sua entrada está liberada.</p>
          </div>
        )}
      </div>
    </div>
  );
}

const s = {
  overlay: { position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 },
  box: { width: 400, maxWidth: '92vw', maxHeight: '90vh', overflowY: 'auto', backgroundColor: '#0d0d0d', border: '1px solid #1a1a1a', borderRadius: 16, padding: 22, fontFamily: "'Plus Jakarta Sans', -apple-system, sans-serif", color: '#f0f0f0' },
  head: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  title: { display: 'flex', alignItems: 'center', gap: 8, margin: 0, fontSize: 17, fontWeight: 800 },
  x: { background: 'transparent', border: 'none', color: '#aaa', cursor: 'pointer', display: 'flex' },
  liveTitle: { margin: '4px 0 0', fontSize: 16, fontWeight: 700, textAlign: 'center' },
  hint: { fontSize: 12, color: '#8a8a95', margin: '8px 0 0', textAlign: 'center' },
  primary: (on) => ({
    marginTop: 16, width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderRadius: 12, padding: '13px 0', fontSize: 14, fontWeight: 800, fontFamily: 'inherit',
    border: on ? `1px solid ${GREEN}` : '1px solid #1a1a1a',
    backgroundColor: on ? 'rgba(82,250,53,0.1)' : '#1a1a1a', color: on ? GREEN : '#555', cursor: on ? 'pointer' : 'default',
  }),
  error: { color: '#ff6b6b', fontSize: 13, margin: '12px 0 0' },
  qr: { display: 'block', width: 220, height: 220, margin: '14px auto 6px', borderRadius: 10, backgroundColor: '#fff', padding: 8, boxSizing: 'border-box' },
  amountBig: { textAlign: 'center', color: GREEN, fontSize: 26, fontWeight: 800, margin: '10px 0' },
  code: { fontSize: 11, color: '#aaa', wordBreak: 'break-all', backgroundColor: '#12121a', border: '1px solid #20202a', borderRadius: 8, padding: 10, maxHeight: 74, overflowY: 'auto' },
  wait: { fontSize: 12, color: '#8a8a95', textAlign: 'center', margin: '12px 0 0' },
};
