// src/lib/reports.js
//
// Denúncias de conteúdo (post, perfil ou live). Grava em `reports`; só admin lê
// e trata (ver firestore.rules). Mesmos campos e motivos do app.
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '../firebase';

export const REPORT_REASONS = [
  { id: 'child_safety', label: 'Abuso ou exploração sexual infantil' },
  { id: 'harassment', label: 'Assédio, ameaça ou discurso de ódio' },
  { id: 'sexual', label: 'Nudez ou conteúdo sexual' },
  { id: 'violence', label: 'Violência ou automutilação' },
  { id: 'scam', label: 'Golpe ou fraude' },
  { id: 'spam', label: 'Spam' },
  { id: 'other', label: 'Outro motivo' },
];

export const REPORT_TARGET_TYPES = ['post', 'profile', 'live'];

export async function submitReport({ targetType, targetId, targetOwnerId, reason, details }) {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('not-authenticated');
  if (!REPORT_TARGET_TYPES.includes(targetType) || !targetId) throw new Error('invalid-target');
  if (!REPORT_REASONS.some((r) => r.id === reason)) throw new Error('invalid-reason');

  await addDoc(collection(db, 'reports'), {
    reporterId: uid,
    targetType,
    targetId: String(targetId),
    targetOwnerId: targetOwnerId ? String(targetOwnerId) : null,
    reason,
    details: String(details || '').trim().slice(0, 500),
    status: 'pending',
    createdAt: serverTimestamp(),
  });
}
