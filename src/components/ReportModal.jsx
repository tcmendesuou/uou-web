import React, { useEffect, useState } from 'react';
import { X, CheckCircle2, Circle, CircleDot } from 'lucide-react';
import { REPORT_REASONS, submitReport } from '../lib/reports';

// Janela de denúncia, usada em post, perfil e live.
// target = { type: 'post' | 'profile' | 'live', id, ownerId }
const TITLES = {
  post: 'Denunciar publicação',
  profile: 'Denunciar perfil',
  live: 'Denunciar live',
};

export default function ReportModal({ visible, onClose, target }) {
  const [reason, setReason] = useState(null);
  const [details, setDetails] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  // Cada abertura começa do zero.
  useEffect(() => {
    if (visible) {
      setReason(null);
      setDetails('');
      setSending(false);
      setSent(false);
      setError('');
    }
  }, [visible]);

  if (!visible || !target) return null;

  const handleSend = async () => {
    if (!reason || sending) return;
    setSending(true);
    setError('');
    try {
      await submitReport({
        targetType: target.type,
        targetId: target.id,
        targetOwnerId: target.ownerId,
        reason,
        details,
      });
      setSent(true);
    } catch (e) {
      console.warn('[report] erro ao enviar:', e?.message);
      setError('Não foi possível enviar agora. Tente novamente.');
    } finally {
      setSending(false);
    }
  };

  const stop = (e) => e.stopPropagation();

  return (
    <div style={styles.overlay} onClick={onClose} role="dialog" aria-modal="true">
      <div style={styles.sheet} onClick={stop}>
        <div style={styles.header}>
          <h3 style={styles.title}>{TITLES[target.type] || 'Denunciar'}</h3>
          <button type="button" onClick={onClose} style={styles.iconBtn} aria-label="Fechar">
            <X size={22} color="#fff" />
          </button>
        </div>

        {sent ? (
          <div style={styles.sentBox}>
            <CheckCircle2 size={44} color="#52fa35" />
            <p style={styles.sentTitle}>Denúncia enviada</p>
            <p style={styles.sentText}>Obrigado por ajudar a manter o UOU seguro. Vamos analisar o caso.</p>
            <button type="button" style={styles.primaryBtn(false)} onClick={onClose}>Fechar</button>
          </div>
        ) : (
          <>
            <p style={styles.subtitle}>Qual é o problema?</p>
            <div style={styles.list}>
              {REPORT_REASONS.map((r) => {
                const selected = reason === r.id;
                const Icon = selected ? CircleDot : Circle;
                return (
                  <button key={r.id} type="button" style={styles.row} onClick={() => setReason(r.id)}>
                    <Icon size={20} color={selected ? '#52fa35' : '#888'} style={{ flexShrink: 0 }} />
                    <span style={styles.rowText}>{r.label}</span>
                  </button>
                );
              })}
              <textarea
                style={styles.input}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Quer contar mais? (opcional)"
                maxLength={300}
              />
            </div>

            {error ? <p style={styles.error}>{error}</p> : null}

            <button
              type="button"
              style={styles.primaryBtn(!reason || sending)}
              onClick={handleSend}
              disabled={!reason || sending}
            >
              {sending ? 'Enviando...' : 'Enviar denúncia'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

const styles = {
  overlay: {
    position: 'fixed', inset: 0, zIndex: 3000, background: 'rgba(0,0,0,0.6)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
    fontFamily: "'Plus Jakarta Sans', -apple-system, sans-serif",
  },
  sheet: {
    width: '100%', maxWidth: 440, maxHeight: '88vh', overflowY: 'auto',
    background: '#1a1a1a', borderRadius: 18, padding: '18px 20px 22px',
    border: '1px solid #2a2a2a', color: '#fff',
  },
  header: { display: 'flex', alignItems: 'center', justifyContent: 'space-between' },
  title: { margin: 0, fontSize: 18, fontWeight: 700 },
  iconBtn: { background: 'none', border: 'none', cursor: 'pointer', padding: 4, display: 'flex' },
  subtitle: { color: '#bbb', fontSize: 14, margin: '12px 0 4px' },
  list: { display: 'flex', flexDirection: 'column' },
  row: {
    display: 'flex', alignItems: 'center', gap: 12, padding: '12px 0',
    background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', color: '#fff',
  },
  rowText: { fontSize: 15, flex: 1 },
  input: {
    marginTop: 8, minHeight: 64, borderRadius: 10, border: '1px solid #333',
    background: 'transparent', color: '#fff', fontSize: 14, padding: 10, resize: 'vertical',
    fontFamily: 'inherit', outline: 'none',
  },
  error: { color: '#ff6b6b', fontSize: 13, margin: '8px 0 0' },
  primaryBtn: (disabled) => ({
    marginTop: 16, width: '100%', background: '#52fa35', color: '#000', border: 'none',
    borderRadius: 12, padding: '14px 0', fontSize: 15, fontWeight: 700,
    cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.4 : 1,
  }),
  sentBox: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '14px 0 0' },
  sentTitle: { margin: '4px 0 0', fontSize: 18, fontWeight: 700 },
  sentText: { margin: 0, color: '#bbb', fontSize: 14, textAlign: 'center' },
};
