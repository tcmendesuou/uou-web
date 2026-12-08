// src/lib/follow.js
//
// Seguir, conta privada e pedidos de seguir. Mesmo modelo de dados do app
// (hooks/useFollow.js e NotificationsScreen): `follows/{seguidor}_{seguido}`,
// `follow_requests/{pedinte}_{alvo}`, contadores em users.followers/following.
import {
  addDoc, collection, deleteDoc, doc, getDoc, setDoc, updateDoc,
} from 'firebase/firestore';
import { auth, db } from '../firebase';

const nowIso = () => new Date().toISOString();

async function adjustCounter(userId, field, delta) {
  const ref = doc(db, 'users', userId);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  const current = Number(snap.data()?.[field] || 0);
  await updateDoc(ref, { [field]: Math.max(0, current + delta) });
}

/** 'none' | 'following' | 'pending' | 'self' */
export async function getFollowStatus(targetId) {
  const me = auth.currentUser?.uid;
  if (!me || !targetId) return 'none';
  if (me === targetId) return 'self';
  const key = `${me}_${targetId}`;
  const followSnap = await getDoc(doc(db, 'follows', key));
  if (followSnap.exists()) return 'following';
  try {
    const reqSnap = await getDoc(doc(db, 'follow_requests', key));
    return reqSnap.exists() ? 'pending' : 'none';
  } catch (e) {
    // A regra nega leitura de pedido inexistente (resource null) — vale como "nenhum".
    if (e?.code === 'permission-denied') return 'none';
    throw e;
  }
}

/** Alterna seguir / pedir / cancelar pedido / deixar de seguir. Devolve o novo status. */
export async function toggleFollow(targetId, currentStatus) {
  const me = auth.currentUser?.uid;
  if (!me || !targetId || me === targetId) return currentStatus;
  const key = `${me}_${targetId}`;

  if (currentStatus === 'following') {
    await deleteDoc(doc(db, 'follows', key));
    await adjustCounter(me, 'following', -1);
    await adjustCounter(targetId, 'followers', -1);
    return 'none';
  }

  if (currentStatus === 'pending') {
    await deleteDoc(doc(db, 'follow_requests', key));
    const followSnap = await getDoc(doc(db, 'follows', key));
    return followSnap.exists() ? 'following' : 'none';
  }

  // Privacidade fresca direto do banco
  const targetSnap = await getDoc(doc(db, 'users', targetId));
  const targetIsPrivate = !!targetSnap.data()?.isPrivate;
  const myName = auth.currentUser?.displayName || '';

  if (targetIsPrivate) {
    await setDoc(doc(db, 'follow_requests', key), {
      requesterId: me,
      requesterName: myName,
      targetUserId: targetId,
      createdAt: nowIso(),
    });
    await addDoc(collection(db, 'notifications'), {
      userId: targetId,
      type: 'follow_request',
      message: 'quer te seguir',
      fromUserId: me,
      fromUserName: myName,
      fromUserPhoto: auth.currentUser?.photoURL || null,
      read: false,
      createdAt: nowIso(),
    });
    return 'pending';
  }

  await setDoc(doc(db, 'follows', key), {
    followerId: me,
    followingId: targetId,
    createdAt: nowIso(),
  });
  await adjustCounter(me, 'following', 1);
  await adjustCounter(targetId, 'followers', 1);
  return 'following';
}

/** Dono da conta privada aceita o pedido (a notificação some). */
export async function acceptFollowRequest(notification) {
  const requesterId = notification.fromUserId;
  const myId = auth.currentUser.uid;

  await updateDoc(doc(db, 'notifications', notification.id), { read: true });
  await setDoc(doc(db, 'follows', `${requesterId}_${myId}`), {
    followerId: requesterId,
    followingId: myId,
    createdAt: nowIso(),
  });
  await deleteDoc(doc(db, 'follow_requests', `${requesterId}_${myId}`));

  await adjustCounter(requesterId, 'following', 1);
  await adjustCounter(myId, 'followers', 1);

  const mySnap = await getDoc(doc(db, 'users', myId));
  await addDoc(collection(db, 'notifications'), {
    userId: requesterId,
    type: 'follow',
    message: 'aceitou seu pedido pra seguir',
    fromUserId: myId,
    fromUserName: mySnap.data()?.name || '',
    fromUserPhoto: mySnap.data()?.photoURL || null,
    read: false,
    createdAt: nowIso(),
  });

  await deleteDoc(doc(db, 'notifications', notification.id));
}

/** Dono da conta privada recusa o pedido. */
export async function declineFollowRequest(notification) {
  const requesterId = notification.fromUserId;
  const myId = auth.currentUser.uid;
  await deleteDoc(doc(db, 'follow_requests', `${requesterId}_${myId}`));
  await deleteDoc(doc(db, 'notifications', notification.id));
}
