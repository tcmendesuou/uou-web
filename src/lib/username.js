// src/lib/username.js
// Handle único (@usuario) — mesma lógica e mesmas coleções do app (usernames/{handle}),
// reserva em 2 fases + finalização atômica. Timestamps em ISO string.
import { doc, getDoc, runTransaction } from 'firebase/firestore';
import { db } from '../firebase';

const RESERVATION_TTL_MS = 10 * 60 * 1000;
const MAX_SUFFIX_CANDIDATES = 20;

export const sanitizeHandle = (raw) =>
  (raw || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, '.')
    .replace(/[^a-z0-9._]/g, '');

export const validateHandle = (h) => /^[a-z0-9._]{3,20}$/.test(h || '');

const isExpiredReservation = (d) =>
  d?.status === 'pending' && new Date(d.expiresAt).getTime() <= Date.now();

export const generateFromName = (name) => {
  const base = sanitizeHandle(name).slice(0, 15);
  const candidates = [base];
  for (let i = 2; candidates.length < MAX_SUFFIX_CANDIDATES; i++) candidates.push(base + i);
  return candidates.filter(validateHandle);
};

// null (livre) | 'invalid' | 'taken' | 'pending' | 'mine' | 'error'
export const checkHandleAvailability = async (handle, uid) => {
  if (!validateHandle(handle)) return 'invalid';
  try {
    const snap = await getDoc(doc(db, 'usernames', handle));
    if (!snap.exists()) return null;
    const d = snap.data();
    if (d.status === 'active') return 'taken';
    if (isExpiredReservation(d)) return null;
    return d.uid === uid ? 'mine' : 'pending';
  } catch (e) {
    return 'error';
  }
};

export const reserveUsername = async (uid, handle) => {
  if (!validateHandle(handle)) return { ok: false, reason: 'invalid' };
  try {
    return await runTransaction(db, async (t) => {
      const ref = doc(db, 'usernames', handle);
      const snap = await t.get(ref);
      if (snap.exists() && snap.data().status === 'active') return { ok: false, reason: 'taken' };
      if (snap.exists() && !isExpiredReservation(snap.data()) && snap.data().uid !== uid)
        return { ok: false, reason: 'taken' };
      if (snap.exists() && snap.data().uid === uid && snap.data().status === 'pending')
        return { ok: false, reason: 'own' };
      const now = new Date();
      t.set(ref, { uid, status: 'pending', reservedAt: now.toISOString(), expiresAt: new Date(now.getTime() + RESERVATION_TTL_MS).toISOString() });
      return { ok: true };
    });
  } catch (e) {
    return { ok: false, reason: 'error' };
  }
};

export const finalizeUsername = async (uid, handle) => {
  if (!validateHandle(handle)) return { ok: false, reason: 'invalid' };
  try {
    return await runTransaction(db, async (t) => {
      const ref = doc(db, 'usernames', handle);
      const snap = await t.get(ref);
      if (!snap.exists() || snap.data().status !== 'pending' || snap.data().uid !== uid) return { ok: false, reason: 'no-pending' };
      if (isExpiredReservation(snap.data())) return { ok: false, reason: 'no-pending' };
      t.update(ref, { status: 'active', expiresAt: null, reservedAt: snap.data().reservedAt });
      t.update(doc(db, 'users', uid), { username: handle });
      return { ok: true };
    });
  } catch (e) {
    return { ok: false, reason: 'error' };
  }
};

// Reserva + finaliza (usado pelo gate). Retorna { ok } | { ok:false, reason }
export const claimUsername = async (uid, handle) => {
  const r = await reserveUsername(uid, handle);
  if (!r.ok && r.reason !== 'own') return r;
  return finalizeUsername(uid, handle);
};
