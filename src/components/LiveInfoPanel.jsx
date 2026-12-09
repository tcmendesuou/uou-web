// src/components/LiveInfoPanel.jsx
// Aba "Infos" do painel lateral da live: tudo sobre a live num lugar só
// (status, tempo, espectadores, valores e, nas premiadas, o prêmio e o pote).
import React, { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from '../firebase';
import { Trophy, Users, Clock, Ticket, Tag, CalendarClock, Coins, Heart } from 'lucide-react';
import { brl } from '../lib/liveLogic';
import { formatClock } from '../lib/liveHooks';

const GOLD = '#FFD700';

const when = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};

// Doações da live em tempo real (lives/{id}/donations) — só doações concluídas
function useLiveDonations(liveId) {
  const [list, setList] = useState([]);
  useEffect(() => {
    if (!liveId) return undefined;
    const q = query(collection(db, 'lives', liveId, 'donations'), orderBy('createdAt', 'desc'), limit(200));
    return onSnapshot(
      q,
      (snap) => setList(snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((d) => (d.status || 'succeeded') === 'succeeded')),
      (err) => console.warn('[Infos] doações:', err?.message)
    );
  }, [liveId]);
  return list;
}

export default function LiveInfoPanel({ live, liveId, clock, remainingSeconds, onToggleGuestsCompete }) {
  const donations = useLiveDonations(liveId);
  if (!live) return null;
  const gross = donations.reduce((t, d) => t + (Number(d.amount) || 0), 0);
  const net = donations.reduce((t, d) => t + (Number(d.creatorValue) || 0), 0);
  const isLive = live.status === 'live';
  const premium = !!live.isPremium;
  const fromPot = live.prizeSource === 'pot';
  const pot = live.potBalance || 0;
  const reserve = live.prizeReserve || 0;
  const organic = fromPot ? pot * ((live.prizePercent || 0) / 100) : 0;
  const prize = live.prizeDrawnAt
    ? live.prizeValuePaid || 0
    : fromPot
      ? Math.max(organic, reserve)
      : live.prizeAmount || 0;

  return (
    <div style={s.wrap}>
      <div style={s.head}>
        <span style={s.status(isLive)}>{isLive ? 'AO VIVO' : 'BACKSTAGE'}</span>
        {premium && <span style={s.premiumTag}>PREMIADA</span>}
      </div>
      <h3 style={s.title}>{live.title || 'Live'}</h3>
      {live.description ? <p style={s.desc}>{live.description}</p> : null}

      <div style={s.grid}>
        <Stat icon={Users} label="Espectadores" value={String(live.viewers || 0)} />
        <Stat
          icon={Clock}
          label={isLive ? 'Tempo restante' : 'Duração'}
          value={isLive && remainingSeconds !== null ? formatClock(remainingSeconds) : live.duration ? `${live.duration} min` : '—'}
        />
        <Stat icon={Ticket} label="Ingresso" value={live.price ? brl(live.price) : 'Grátis'} />
        {live.category ? <Stat icon={Tag} label="Tema" value={live.category} /> : null}
        {live.scheduledDate ? <Stat icon={CalendarClock} label="Agendada para" value={when(live.scheduledDate)} /> : null}
      </div>

      <div style={s.moneyBox}>
        <div style={s.moneyHead}>
          <Heart size={15} color="#52fa35" />
          <span style={s.moneyTitle}>Monetização</span>
        </div>
        <div style={s.moneyGrid}>
          <div>
            <p style={s.statLabel}>Doações (bruto)</p>
            <p style={s.moneyValue}>{brl(gross)}</p>
          </div>
          <div>
            <p style={s.statLabel}>Você recebe</p>
            <p style={{ ...s.moneyValue, color: '#52fa35' }}>{brl(net)}</p>
          </div>
          <div>
            <p style={s.statLabel}>Quantidade</p>
            <p style={s.moneyValue}>{donations.length}</p>
          </div>
        </div>
        {donations.length === 0 ? (
          <p style={s.note}>Nenhuma doação ainda. Elas aparecem aqui na hora.</p>
        ) : (
          <div style={s.donList}>
            {donations.slice(0, 6).map((d) => (
              <div key={d.id} style={s.donRow}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <p style={s.donName}>{d.fromUserName || 'Alguém'}</p>
                  {d.message ? <p style={s.donMsg}>{d.message}</p> : null}
                </div>
                <b style={{ color: '#52fa35', fontSize: 13 }}>{brl(d.amount)}</b>
              </div>
            ))}
          </div>
        )}
      </div>

      {premium && (
        <div style={s.prizeBox}>
          <div style={s.prizeHead}>
            <Trophy size={16} color={GOLD} />
            <span style={s.prizeTitle}>{live.prizeDrawnAt ? 'Prêmio pago' : 'Prêmio'}</span>
          </div>
          <p style={s.prizeValue}>{brl(prize)}</p>

          {!live.prizeDrawnAt && clock?.timerSeconds !== null && clock?.timerSeconds !== undefined && (
            <p style={s.line}>Sorteio em <b style={{ color: '#fff' }}>{formatClock(clock.timerSeconds)}</b></p>
          )}

          <div style={s.rows}>
            <Row label="Modelo" value={fromPot ? `${live.prizePercent || 0}% do pote` : 'Valor fixo'} />
            {fromPot && <Row label="Pote da live" value={brl(pot)} icon={Coins} />}
            {fromPot && <Row label="Parte do pote" value={brl(organic)} />}
            {reserve > 0 && <Row label="Garantia reservada" value={brl(reserve)} />}
          </div>
          {fromPot && (
            <p style={s.note}>O prêmio cresce conforme os espectadores entram e nunca fica abaixo da garantia.</p>
          )}
          {live.winnerName && <p style={s.winner}>Ganhador: {live.winnerName}</p>}
          {onToggleGuestsCompete && !live.prizeDrawnAt && (
            <button type="button" style={s.toggleRow} onClick={onToggleGuestsCompete}>
              <span style={s.toggleTrack(!!live.guestsCompete)}><span style={s.toggleKnob(!!live.guestsCompete)} /></span>
              <span>Convidados do palco concorrem ao prêmio</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Stat({ icon: Icon, label, value }) {
  return (
    <div style={s.stat}>
      <Icon size={15} color="#52fa35" />
      <div style={{ minWidth: 0 }}>
        <p style={s.statLabel}>{label}</p>
        <p style={s.statValue}>{value}</p>
      </div>
    </div>
  );
}

function Row({ label, value }) {
  return (
    <div style={s.row}>
      <span style={{ color: '#888' }}>{label}</span>
      <b style={{ color: '#f0f0f0' }}>{value}</b>
    </div>
  );
}

const s = {
  wrap: {
    padding: 16, backgroundColor: '#0d0d0d', border: '1px solid #1a1a1a', borderRadius: 14,
    fontFamily: "'Plus Jakarta Sans', -apple-system, sans-serif",
  },
  head: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 },
  status: (live) => ({
    fontSize: 10, fontWeight: 800, letterSpacing: 0.5, padding: '3px 8px', borderRadius: 999,
    color: live ? '#ff4d4d' : '#aaa', border: `1px solid ${live ? '#ff4d4d' : '#333'}`,
  }),
  premiumTag: {
    fontSize: 10, fontWeight: 800, letterSpacing: 0.5, padding: '3px 8px', borderRadius: 999,
    color: GOLD, border: `1px solid ${GOLD}`,
  },
  title: { color: '#f0f0f0', fontSize: 16, fontWeight: 700, margin: 0 },
  desc: { color: '#999', fontSize: 13, lineHeight: 1.5, margin: '6px 0 0 0' },
  grid: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 14 },
  stat: {
    display: 'flex', alignItems: 'center', gap: 8, padding: '10px 10px', borderRadius: 10,
    backgroundColor: '#13141a', border: '1px solid #1a1b22',
  },
  statLabel: { color: '#777', fontSize: 11, margin: 0 },
  statValue: { color: '#f0f0f0', fontSize: 13, fontWeight: 700, margin: '1px 0 0 0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  moneyBox: { marginTop: 14, padding: 14, borderRadius: 12, border: '1px solid #1a1b22', backgroundColor: '#13141a' },
  moneyHead: { display: 'flex', alignItems: 'center', gap: 6, marginBottom: 10 },
  moneyTitle: { color: '#f0f0f0', fontSize: 13, fontWeight: 700 },
  moneyGrid: { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 },
  moneyValue: { color: '#f0f0f0', fontSize: 15, fontWeight: 800, margin: '2px 0 0 0' },
  donList: { marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 },
  donRow: { display: 'flex', alignItems: 'center', gap: 8, paddingTop: 8, borderTop: '1px solid #1a1b22' },
  donName: { color: '#ddd', fontSize: 12.5, fontWeight: 600, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  donMsg: { color: '#888', fontSize: 11.5, margin: '2px 0 0 0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  prizeBox: {
    marginTop: 14, padding: 14, borderRadius: 12, border: '1px solid rgba(255,215,0,0.35)', backgroundColor: 'rgba(255,215,0,0.05)',
  },
  prizeHead: { display: 'flex', alignItems: 'center', gap: 6 },
  prizeTitle: { color: GOLD, fontSize: 13, fontWeight: 700 },
  prizeValue: { color: GOLD, fontSize: 28, fontWeight: 800, margin: '6px 0 0 0' },
  line: { color: '#bbb', fontSize: 13, margin: '6px 0 0 0' },
  rows: { marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6 },
  row: { display: 'flex', justifyContent: 'space-between', fontSize: 13 },
  toggleRow: {
    display: 'flex', alignItems: 'center', gap: 10, width: '100%', marginTop: 12, padding: 0, border: 'none', background: 'transparent',
    color: '#ddd', fontSize: 12.5, textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit',
  },
  toggleTrack: (on) => ({ width: 34, height: 20, borderRadius: 10, backgroundColor: on ? '#52fa35' : '#333', position: 'relative', flexShrink: 0 }),
  toggleKnob: (on) => ({ position: 'absolute', top: 2, left: on ? 16 : 2, width: 16, height: 16, borderRadius: '50%', backgroundColor: '#000' }),
  note: { color: '#777', fontSize: 11.5, lineHeight: 1.5, margin: '10px 0 0 0' },
  winner: { color: '#fff', fontSize: 13, fontWeight: 700, margin: '10px 0 0 0' },
};
