// src/pages/PerfilPublico.jsx
// Perfil de outra pessoa: dados, Seguir (com conta privada), selo de verificado,
// denúncia e as lives do criador. Sem posts (a web não mostra posts por enquanto).
import React, { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { collection, doc, getDoc, onSnapshot, query, where } from 'firebase/firestore';
import { ArrowLeft, Flag, Lock, Radio, CalendarClock } from 'lucide-react';
import { auth, db } from '../firebase';
import { getFollowStatus, toggleFollow } from '../lib/follow';
import { isVerifiedUser } from '../lib/verification';
import VerifiedBadge from '../components/VerifiedBadge';
import ReportModal from '../components/ReportModal';

const MISSED_GRACE_MS = 15 * 60 * 1000;
const isMissed = (l) => l.status === 'scheduled' && !!l.scheduledDate && Date.now() - new Date(l.scheduledDate).getTime() > MISSED_GRACE_MS;

const FOLLOW_LABEL = { none: 'Seguir', following: 'Seguindo', pending: 'Pendente' };

export default function PerfilPublico() {
  const { userId } = useParams();
  const navigate = useNavigate();
  const myUid = auth.currentUser?.uid;

  const [userData, setUserData] = useState(undefined); // undefined = carregando, null = não existe
  const [status, setStatus] = useState(null); // null = carregando | none | following | pending
  const [busy, setBusy] = useState(false);
  const [lives, setLives] = useState([]);
  const [reportOpen, setReportOpen] = useState(false);

  const loadUser = async () => {
    try {
      const snap = await getDoc(doc(db, 'users', userId));
      setUserData(snap.exists() ? snap.data() : null);
    } catch (e) {
      console.error('[PerfilPublico] erro ao carregar perfil:', e);
      setUserData(null);
    }
  };

  useEffect(() => {
    setUserData(undefined);
    setStatus(null);
    loadUser();
    getFollowStatus(userId).then(setStatus).catch((e) => {
      console.error('[PerfilPublico] erro ao checar follow:', e);
      setStatus('none');
    });
  }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Lives do criador (ao vivo e agendadas)
  useEffect(() => {
    const q = query(collection(db, 'lives'), where('userId', '==', userId));
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((l) => l.status === 'live' || l.status === 'scheduled')
          .sort((a, b) => (a.status === 'live' ? -1 : 0) - (b.status === 'live' ? -1 : 0));
        setLives(list);
      },
      (e) => console.error('[PerfilPublico] erro ao ler lives:', e)
    );
  }, [userId]);

  if (userId === myUid) return <Navigate to="/perfil" replace />;

  if (userData === undefined) return <p style={styles.muted}>Carregando...</p>;
  if (userData === null) {
    return (
      <div style={styles.container}>
        <button type="button" style={styles.back} onClick={() => navigate(-1)}><ArrowLeft size={18} /> Voltar</button>
        <p style={styles.muted}>Este perfil não existe.</p>
      </div>
    );
  }

  const handle = userData.userHandle || userData.username || userData.handle || null;
  const locked = !!userData.isPrivate && status !== 'following';

  const handleFollow = async () => {
    if (busy || !status) return;
    setBusy(true);
    try {
      const next = await toggleFollow(userId, status);
      setStatus(next);
      await loadUser();
    } catch (e) {
      console.error('[PerfilPublico] erro ao seguir:', e);
      window.alert('Não foi possível completar a ação.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={styles.container}>
      <button type="button" style={styles.back} onClick={() => navigate(-1)}>
        <ArrowLeft size={18} /> Voltar
      </button>

      <div style={styles.card}>
        <div style={styles.topRow}>
          <img src={userData.photoURL || 'https://via.placeholder.com/120'} alt="" style={styles.photo} />
          <div style={styles.info}>
            <div style={styles.nameRow}>
              <p style={styles.name}>{userData.name || 'Usuário'}</p>
              {isVerifiedUser(userData) && <VerifiedBadge size={18} />}
            </div>
            {handle && <p style={styles.handle}>@{handle}</p>}
            {userData.level && <span style={styles.level}>Nível {userData.level}</span>}
            {userData.bio && <p style={styles.bio}>{userData.bio}</p>}
          </div>
          <div style={styles.actions}>
            <button
              type="button"
              style={styles.followBtn(status)}
              onClick={handleFollow}
              disabled={busy || !status}
            >
              {busy ? '...' : status ? FOLLOW_LABEL[status] : '...'}
            </button>
            <button type="button" style={styles.iconBtn} onClick={() => setReportOpen(true)} aria-label="Denunciar perfil" title="Denunciar perfil">
              <Flag size={18} />
            </button>
          </div>
        </div>

        <div style={styles.statsRow}>
          <div style={styles.stat}><p style={styles.statValue}>{userData.followers || 0}</p><p style={styles.statLabel}>Seguidores</p></div>
          <div style={styles.divider} />
          <div style={styles.stat}><p style={styles.statValue}>{userData.following || 0}</p><p style={styles.statLabel}>Seguindo</p></div>
        </div>
      </div>

      {locked ? (
        <div style={styles.lockedBox}>
          <Lock size={30} color="#52fa35" />
          <p style={styles.lockedTitle}>Esta conta é privada</p>
          <p style={styles.muted}>Siga para ver as lives desta pessoa.</p>
        </div>
      ) : (
        <>
          <h2 style={styles.sectionTitle}>Lives</h2>
          {lives.length === 0 ? (
            <p style={styles.muted}>Nenhuma live no ar ou agendada agora.</p>
          ) : (
            <div style={styles.liveList}>
              {lives.map((l) => (
                <Link key={l.id} to={`/lives/${l.id}`} style={styles.liveItem}>
                  {l.status === 'live' ? (
                    <span style={styles.liveBadge}><Radio size={13} /> AO VIVO</span>
                  ) : isMissed(l) ? (
                    <span style={styles.missedBadge}>NÃO REALIZADA</span>
                  ) : (
                    <span style={styles.schedBadge}>
                      <CalendarClock size={13} />{' '}
                      {l.scheduledDate
                        ? new Date(l.scheduledDate).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
                        : 'Agendada'}
                    </span>
                  )}
                  <span style={styles.liveTitle}>{l.title || 'Live'}</span>
                </Link>
              ))}
            </div>
          )}
        </>
      )}

      <ReportModal
        visible={reportOpen}
        onClose={() => setReportOpen(false)}
        target={{ type: 'profile', id: userId, ownerId: userId }}
      />
    </div>
  );
}

const styles = {
  container: { padding: '24px 32px 60px', maxWidth: 720, margin: '0 auto', fontFamily: "'Plus Jakarta Sans', -apple-system, sans-serif", color: '#f0f0f0' },
  muted: { color: '#8a8a95', fontSize: 14 },
  back: { display: 'inline-flex', alignItems: 'center', gap: 6, background: 'none', border: 'none', color: '#8a8a95', cursor: 'pointer', fontSize: 14, padding: 0, marginBottom: 16 },
  card: { backgroundColor: '#0d0d0d', border: '1px solid #1a1a1a', borderRadius: 16, padding: 20, marginBottom: 24 },
  topRow: { display: 'flex', gap: 18, alignItems: 'flex-start', flexWrap: 'wrap' },
  photo: { width: 84, height: 84, borderRadius: 42, objectFit: 'cover', border: '2px solid #52fa35' },
  info: { flex: 1, minWidth: 160 },
  nameRow: { display: 'flex', alignItems: 'center', gap: 6 },
  name: { margin: 0, fontSize: 20, fontWeight: 700 },
  handle: { margin: '2px 0 0', color: '#8a8a95', fontSize: 14 },
  level: { display: 'inline-block', marginTop: 6, color: '#52fa35', fontSize: 12, fontWeight: 600, backgroundColor: 'rgba(82,250,53,0.1)', padding: '3px 10px', borderRadius: 20 },
  bio: { margin: '10px 0 0', color: '#ccc', fontSize: 14, lineHeight: 1.4 },
  actions: { display: 'flex', alignItems: 'center', gap: 8 },
  followBtn: (status) => ({
    minWidth: 96, height: 36, padding: '0 16px', borderRadius: 18, cursor: 'pointer', fontSize: 13, fontWeight: 700,
    border: status === 'none' || !status ? 'none' : '1px solid rgba(178,132,255,0.28)',
    color: '#fff',
    background: status === 'none' || !status ? 'linear-gradient(180deg,#6A3BD0,#4B1F8F)' : 'linear-gradient(180deg,#3A2068,#25123F)',
  }),
  iconBtn: { width: 36, height: 36, borderRadius: 18, border: '1px solid #2a2a2a', background: 'transparent', color: '#ccc', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  statsRow: { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 28, marginTop: 20, paddingTop: 16, borderTop: '1px solid #1a1a1a' },
  stat: { textAlign: 'center' },
  statValue: { margin: 0, fontSize: 18, fontWeight: 700 },
  statLabel: { margin: '2px 0 0', color: '#8a8a95', fontSize: 12 },
  divider: { width: 1, height: 28, backgroundColor: '#1a1a1a' },
  sectionTitle: { fontSize: 16, fontWeight: 700, margin: '0 0 12px' },
  liveList: { display: 'flex', flexDirection: 'column', gap: 8 },
  liveItem: { display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', borderRadius: 12, backgroundColor: '#0d0d0d', border: '1px solid #1a1a1a', color: '#f0f0f0', textDecoration: 'none' },
  liveBadge: { display: 'inline-flex', alignItems: 'center', gap: 4, color: '#fff', backgroundColor: '#e5303a', borderRadius: 6, padding: '3px 8px', fontSize: 11, fontWeight: 800 },
  missedBadge: { display: 'inline-flex', alignItems: 'center', color: '#9a9aa5', backgroundColor: '#1a1a1a', borderRadius: 6, padding: '3px 8px', fontSize: 11, fontWeight: 800 },
  schedBadge: { display: 'inline-flex', alignItems: 'center', gap: 4, color: '#52fa35', backgroundColor: 'rgba(82,250,53,0.1)', borderRadius: 6, padding: '3px 8px', fontSize: 11, fontWeight: 700 },
  liveTitle: { fontSize: 14, fontWeight: 600, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  lockedBox: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, padding: '30px 0', textAlign: 'center' },
  lockedTitle: { margin: '6px 0 0', fontSize: 16, fontWeight: 700 },
};
