// src/components/DonateModal.jsx
// Doação em live por Pix (Mercado Pago): escolhe o valor, gera o QR Code e espera a confirmação.
import React, { useEffect, useRef, useState } from 'react';
import { X, Copy, Check, Heart } from 'lucide-react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';

const GREEN = '#52fa35';
const PRESETS = [5, 10, 20, 50];
const MIN = 1;
const brl = (n) => `R$ ${(Number(n) || 0).toFixed(2).replace('.', ',')}`;
const parseAmount = (txt) => {
  const n = Number(String(txt).replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
};

export default function DonateModal({ visible, onClose, liveId, creatorName }) {
  const [amountTxt, setAmountTxt] = useState('10');
  const [message, setMessage] = useState('');
  const [step, setStep] = useState('form'); // form | pix | done
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pix, setPix] = useState(null);
  const [copied, setCopied] = useState(false);
  const pollRef = useRef(null);

  const reset = () => {
    setStep('form'); setPix(null); setError(''); setBusy(false); setCopied(false);
  };
  const close = () => { clearInterval(pollRef.current); reset(); onClose(); };

  useEffect(() => () => clearInterval(pollRef.current), []);

  // Confere o pagamento a cada 4s enquanto o QR Code está na tela
  useEffect(() => {
    if (step !== 'pix' || !pix) return undefined;
    const check = async () => {
      try {
        const { data } = await httpsCallable(functions, 'mpCheckPayment')({ opId: pix.opId });
        if (data.status === 'approved') {
          clearInterval(pollRef.current);
          setStep('done');
          setTimeout(() => { reset(); onClose(); }, 3500);
        } else if (['cancelled', 'rejected', 'expired'].includes(data.status)) {
          clearInterval(pollRef.current);
          setError('O pagamento não foi concluído. Gere um novo Pix.');
          setStep('form');
        }
      } catch (err) {
        console.warn('[Doar] consulta do pagamento falhou:', err?.message);
      }
    };
    pollRef.current = setInterval(check, 4000);
    return () => clearInterval(pollRef.current);
  }, [step, pix]);

  if (!visible) return null;

  const amount = parseAmount(amountTxt);
  const valid = Number.isFinite(amount) && amount >= MIN;

  const generate = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError('');
    try {
      const { data } = await httpsCallable(functions, 'mpCreatePixDonation')({ liveId, amount, message });
      setPix(data);
      setStep('pix');
    } catch (err) {
      console.error('[Doar] erro ao gerar o Pix:', err);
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

  return (
    <div style={s.overlay} onClick={close}>
      <div style={s.box} onClick={(e) => e.stopPropagation()}>
        <div style={s.head}>
          <h3 style={s.title}><Heart size={18} color={GREEN} /> Doar{creatorName ? ` para ${creatorName}` : ''}</h3>
          <button type="button" style={s.x} onClick={close} aria-label="Fechar"><X size={20} /></button>
        </div>

        {step === 'form' && (
          <>
            <p style={s.label}>Valor</p>
            <div style={s.chips}>
              {PRESETS.map((v) => (
                <button key={v} type="button" style={s.chip(amount === v)} onClick={() => setAmountTxt(String(v))}>{brl(v)}</button>
              ))}
            </div>
            <input
              style={s.input}
              inputMode="decimal"
              value={amountTxt}
              onChange={(e) => setAmountTxt(e.target.value.replace(/[^0-9.,]/g, ''))}
              placeholder="Outro valor"
            />
            <p style={s.hint}>Mínimo de {brl(MIN)}. O pagamento é feito por Pix.</p>

            <p style={s.label}>Mensagem (opcional)</p>
            <input style={s.input} value={message} onChange={(e) => setMessage(e.target.value.slice(0, 140))} placeholder="Escreva um recado" />

            {error && <p style={s.error}>{error}</p>}
            <button type="button" style={s.primary(valid && !busy)} onClick={generate} disabled={!valid || busy}>
              {busy ? 'Gerando Pix…' : `Gerar Pix de ${valid ? brl(amount) : ''}`}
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
            <Heart size={42} color={GREEN} fill={GREEN} />
            <p style={{ ...s.title, justifyContent: 'center', marginTop: 12 }}>Doação enviada!</p>
            <p style={s.hint}>Obrigado por apoiar o criador.</p>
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
  label: { fontSize: 13, fontWeight: 600, margin: '12px 0 8px' },
  hint: { fontSize: 12, color: '#8a8a95', margin: '8px 0 0' },
  chips: { display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 },
  chip: (on) => ({
    padding: '8px 14px', borderRadius: 20, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
    border: on ? `1px solid ${GREEN}` : '1px solid #2a2a2a',
    backgroundColor: on ? 'rgba(82,250,53,0.12)' : '#1a1a1a', color: on ? GREEN : '#ccc',
  }),
  input: { width: '100%', boxSizing: 'border-box', backgroundColor: '#1a1a1a', border: '1px solid #2a2a2a', borderRadius: 10, padding: '11px 12px', color: '#f0f0f0', fontSize: 14, fontFamily: 'inherit', outline: 'none' },
  primary: (on) => ({
    marginTop: 16, width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderRadius: 12, padding: '13px 0', fontSize: 14, fontWeight: 800, fontFamily: 'inherit',
    border: on ? `1px solid ${GREEN}` : '1px solid #1a1a1a',
    backgroundColor: on ? 'rgba(82,250,53,0.1)' : '#1a1a1a', color: on ? GREEN : '#555', cursor: on ? 'pointer' : 'default',
  }),
  error: { color: '#ff6b6b', fontSize: 13, margin: '12px 0 0' },
  qr: { display: 'block', width: 220, height: 220, margin: '14px auto 6px', borderRadius: 10, backgroundColor: '#fff', padding: 8, boxSizing: 'border-box' },
  amountBig: { textAlign: 'center', color: GREEN, fontSize: 22, fontWeight: 800, margin: '4px 0 10px' },
  code: { fontSize: 11, color: '#aaa', wordBreak: 'break-all', backgroundColor: '#12121a', border: '1px solid #20202a', borderRadius: 8, padding: 10, maxHeight: 74, overflowY: 'auto' },
  wait: { fontSize: 12, color: '#8a8a95', textAlign: 'center', margin: '12px 0 0' },
};
