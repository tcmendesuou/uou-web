// src/pages/Lives.jsx
// Página principal do UOU (foco em lives) — layout no estilo Twitch/Kick:
//   centro: banners de indicações · lives de quem eu sigo · categorias · próximas lives
//   direita: canais recomendados
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { collection, query, where, orderBy, limit, onSnapshot, getDocs, getDoc, doc } from 'firebase/firestore';
import {
  Radio, Eye, Trophy, ImageOff, Play, CalendarClock, Check, ChevronLeft, ChevronRight,
  Plane, UtensilsCrossed, Music, Dumbbell, Gamepad2, GraduationCap, Palette, Cpu, Sparkles, X,
} from 'lucide-react';
import { db, auth } from '../firebase';
import { brl, isVideoUrl, payForLive, LIVE_CATEGORIES } from '../lib/liveLogic';

const sortByViewersDesc = (a, b) => (b.viewers || 0) - (a.viewers || 0);
// Live agendada que passou do horário e não começou = "não realizada": some das buscas
// (continua só no perfil de quem agendou). 15 min de tolerância (igual ao scheduledNoShowMinutes do app).
const MISSED_GRACE_MS = 15 * 60 * 1000;
const isMissed = (l, now) => l.status === 'scheduled' && !!l.scheduledDate && now - new Date(l.scheduledDate).getTime() > MISSED_GRACE_MS;
const sortByScheduled = (a, b) => (a.scheduledDate || '').localeCompare(b.scheduledDate || '');

const CATEGORY_STYLE = {
  Turismo: { Icon: Plane, bg: 'linear-gradient(135deg,#0e7490,#164e63)' },
  Culinária: { Icon: UtensilsCrossed, bg: 'linear-gradient(135deg,#c2410c,#7c2d12)' },
  Música: { Icon: Music, bg: 'linear-gradient(135deg,#a21caf,#581c87)' },
  Esportes: { Icon: Dumbbell, bg: 'linear-gradient(135deg,#15803d,#14532d)' },
  Games: { Icon: Gamepad2, bg: 'linear-gradient(135deg,#6d28d9,#3b0764)' },
  Educação: { Icon: GraduationCap, bg: 'linear-gradient(135deg,#1d4ed8,#1e3a8a)' },
  Arte: { Icon: Palette, bg: 'linear-gradient(135deg,#be185d,#831843)' },
  Tecnologia: { Icon: Cpu, bg: 'linear-gradient(135deg,#334155,#0f172a)' },
  Outros: { Icon: Sparkles, bg: 'linear-gradient(135deg,#52525b,#27272a)' },
};

const fmtWhen = (iso) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';

// ---- datas (fuso de São Paulo = UTC-3, sem horário de verão) ----
const DAY_NAMES = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const localDayKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };

// Próximas lives separadas em faixas: "Começam em breve", "Hoje", "Amanhã" e os dias seguintes.
function groupUpcoming(list, now) {
  const soonLimit = now + 3 * 60 * 60 * 1000;
  const todayKey = localDayKey(now);
  const tomorrowKey = localDayKey(now + 24 * 60 * 60 * 1000);
  const groups = [];
  const byKey = new Map();
  const push = (key, title, item) => {
    if (!byKey.has(key)) { const g = { key, title, items: [] }; byKey.set(key, g); groups.push(g); }
    byKey.get(key).items.push(item);
  };
  list.forEach((l) => {
    const t = new Date(l.scheduledDate).getTime();
    if (!Number.isFinite(t)) return;
    if (t <= soonLimit) return push('soon', 'Começam em breve', l);
    const k = localDayKey(t);
    if (k === todayKey) return push('today', 'Hoje', l);
    if (k === tomorrowKey) return push('tomorrow', 'Amanhã', l);
    const d = new Date(t);
    return push(k, `${DAY_NAMES[d.getDay()][0].toUpperCase()}${DAY_NAMES[d.getDay()].slice(1)}, ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`, l);
  });
  return groups;
}

export default function Lives() {
  const navigate = useNavigate();
  const myUid = auth.currentUser?.uid;
  const [liveNow, setLiveNow] = useState(null); // null = carregando
  const [scheduled, setScheduled] = useState(null);
  const [followingIds, setFollowingIds] = useState([]);
  const [paidIds, setPaidIds] = useState(new Set());
  const [error, setError] = useState('');
  const [buying, setBuying] = useState('');
  const [category, setCategory] = useState('');
  const [bannerIdx, setBannerIdx] = useState(0);
  const [bannerHover, setBannerHover] = useState(false);
  const [showAllChannels, setShowAllChannels] = useState(false);
  const [showAllFollowing, setShowAllFollowing] = useState(false);
  const [followedUsers, setFollowedUsers] = useState([]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60 * 1000); return () => clearInterval(t); }, []);

  useEffect(() => {
    const onErr = (err) => {
      console.error('[Lives] erro ao carregar:', err);
      setError('Não foi possível carregar as lives. Tente novamente.');
    };
    const unsubLive = onSnapshot(
      query(collection(db, 'lives'), where('status', '==', 'live')),
      (snap) => setLiveNow(snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(sortByViewersDesc)),
      onErr
    );
    const unsubScheduled = onSnapshot(
      query(collection(db, 'lives'), where('status', '==', 'scheduled')),
      (snap) => setScheduled(snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(sortByScheduled)),
      onErr
    );
    let unsubAccess = () => {};
    if (myUid) {
      unsubAccess = onSnapshot(
        query(collection(db, 'live_access'), where('userId', '==', myUid), where('hasPaid', '==', true)),
        (snap) => setPaidIds(new Set(snap.docs.map((d) => d.data().liveId))),
        (err) => console.error('[Lives] erro ao carregar agenda:', err)
      );
      getDocs(query(collection(db, 'follows'), where('followerId', '==', myUid)))
        .then((snap) => setFollowingIds(snap.docs.map((d) => d.data().followingId)))
        .catch((err) => console.error('[Lives] erro ao carregar seguindo:', err));
    }
    return () => { unsubLive(); unsubScheduled(); unsubAccess(); };
  }, [myUid]);

  // Perfis de quem eu sigo (para a lista "Seguindo" ao lado) — até 30
  useEffect(() => {
    let alive = true;
    Promise.all(
      followingIds.slice(0, 30).map((uid) =>
        getDoc(doc(db, 'users', uid)).then((s) => (s.exists() ? { id: uid, ...s.data() } : null)).catch(() => null)
      )
    ).then((list) => { if (alive) setFollowedUsers(list.filter(Boolean)); });
    return () => { alive = false; };
  }, [followingIds]);

  const open = (live) => {
    if (live.userId === myUid) navigate(`/transmitir/${live.id}`);
    else navigate(`/lives/${live.id}`);
  };

  const buy = async (live) => {
    if (buying) return;
    if (!window.confirm(`Comprar "${live.title}" por ${brl(live.price)}? O valor sai da sua carteira.`)) return;
    setBuying(live.id);
    try {
      const res = await payForLive({ liveId: live.id, liveTitle: live.title, liveOwnerId: live.userId });
      if (!res.ok) window.alert('Saldo insuficiente na carteira.');
    } catch (err) {
      console.error('[Lives] erro ao comprar:', err);
      window.alert(err.message || 'Não foi possível concluir a compra.');
    } finally {
      setBuying('');
    }
  };

  const loading = liveNow === null || scheduled === null;
  const live = liveNow || [];
  const sched = useMemo(() => (scheduled || []).filter((x) => !isMissed(x, now)), [scheduled, now]);

  // Banners: lives no ar com mais gente primeiro; sem nenhuma no ar, as próximas programadas.
  const banners = useMemo(() => (live.length ? live.slice(0, 6) : sched.slice(0, 4)), [live, sched]);
  useEffect(() => { if (bannerIdx >= banners.length) setBannerIdx(0); }, [banners.length, bannerIdx]);
  useEffect(() => {
    if (banners.length < 2 || bannerHover) return undefined;
    const t = setInterval(() => setBannerIdx((i) => (i + 1) % banners.length), 7000);
    return () => clearInterval(t);
  }, [banners.length, bannerHover]);

  const following = useMemo(() => live.filter((l) => followingIds.includes(l.userId)), [live, followingIds]);

  // Canais recomendados (lado direito): um por criador, os mais vistos primeiro
  const channels = useMemo(() => {
    const seen = new Set();
    return live.filter((l) => (seen.has(l.userId) ? false : seen.add(l.userId)));
  }, [live]);

  // Seguindo: quem está ao vivo primeiro (mais espectadores), depois os offline
  const followingList = useMemo(() => {
    const liveByUser = new Map();
    live.forEach((l) => { if (!liveByUser.has(l.userId)) liveByUser.set(l.userId, l); });
    return followedUsers
      .map((u) => ({ user: u, live: liveByUser.get(u.id) || null }))
      .sort((a, b) => (b.live?.viewers || 0) - (a.live?.viewers || 0) || (a.live ? -1 : 0) - (b.live ? -1 : 0));
  }, [followedUsers, live]);

  const upcomingGroups = useMemo(() => groupUpcoming(sched, now), [sched, now]);

  const countByCategory = useMemo(() => {
    const map = {};
    LIVE_CATEGORIES.forEach((c) => { map[c] = { live: 0, soon: 0 }; });
    live.forEach((l) => { if (map[l.category]) map[l.category].live += 1; });
    sched.forEach((l) => { if (map[l.category]) map[l.category].soon += 1; });
    return map;
  }, [live, sched]);

  const inCategory = useMemo(
    () => (category ? [...live, ...sched].filter((l) => l.category === category) : []),
    [category, live, sched]
  );

  const cardProps = (l) => ({
    live: l,
    mine: l.userId === myUid,
    paid: paidIds.has(l.id),
    buying: buying === l.id,
    onOpen: () => open(l),
    onBuy: () => buy(l),
  });

  const banner = banners[bannerIdx];

  return (
    <div style={styles.page}>
      <style>{`
        .lv-wrap { display: grid; grid-template-columns: minmax(0, 1fr) 270px; gap: 28px; }
        @media (max-width: 1100px) { .lv-wrap { grid-template-columns: minmax(0, 1fr); } .lv-side { display: none; } }
        .lv-card:hover .lv-thumb { transform: scale(1.03); }
        .lv-chan:hover { background: #141414; }
        .lv-side { scrollbar-width: none; -ms-overflow-style: none; }
        .lv-side::-webkit-scrollbar { display: none; }
        .lv-cat:hover { transform: translateY(-2px); }
      `}</style>
      <div style={styles.glow} aria-hidden />

      <div className="lv-wrap" style={{ position: 'relative', zIndex: 1 }}>
        {/* ============ CENTRO ============ */}
        <main style={{ minWidth: 0 }}>
          {error && <p style={styles.error}>{error}</p>}

          {loading ? (
            <p style={styles.muted}>Carregando...</p>
          ) : (
            <>
              {/* 1. Banners / indicações */}
              {banner ? (
                <section
                  style={styles.banner}
                  onMouseEnter={() => setBannerHover(true)}
                  onMouseLeave={() => setBannerHover(false)}
                >
                  <Media src={banner.teaserUrl || banner.thumbnail} autoPlay style={styles.bannerMedia} />
                  <div style={styles.bannerShade} />
                  {banner.isPremium && <span style={styles.prizeBadge}><Trophy size={12} /> PREMIADA</span>}

                  {banners.length > 1 && (
                    <>
                      <button type="button" aria-label="Anterior" style={{ ...styles.arrow, left: 12 }}
                        onClick={() => setBannerIdx((i) => (i - 1 + banners.length) % banners.length)}>
                        <ChevronLeft size={22} />
                      </button>
                      <button type="button" aria-label="Próximo" style={{ ...styles.arrow, right: 12 }}
                        onClick={() => setBannerIdx((i) => (i + 1) % banners.length)}>
                        <ChevronRight size={22} />
                      </button>
                    </>
                  )}

                  <div style={styles.bannerInfo}>
                    <div style={styles.bannerTop}>
                      {banner.status === 'live' ? (
                        <span style={styles.liveBadge}><span style={styles.liveDot} /> AO VIVO</span>
                      ) : (
                        <span style={styles.schedBadge}><CalendarClock size={13} /> {fmtWhen(banner.scheduledDate)}</span>
                      )}
                      {banner.status === 'live' && <span style={styles.bannerViewers}><Eye size={15} /> {banner.viewers || 0}</span>}
                    </div>
                    <div style={styles.bannerRow}>
                      <Creator live={banner} size={46} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <p style={styles.bannerTitle}>{banner.title}</p>
                        <p style={styles.bannerSub}>
                          {banner.userName || 'Criador'}
                          {banner.category ? ` · ${banner.category}` : ''}
                          {' · '}{banner.price > 0 ? brl(banner.price) : 'Grátis'}
                        </p>
                      </div>
                      <BannerAction live={banner} {...cardProps(banner)} />
                    </div>
                    {banners.length > 1 && (
                      <div style={styles.dots}>
                        {banners.map((b, i) => (
                          <button key={b.id} type="button" aria-label={`Banner ${i + 1}`}
                            style={styles.dot(i === bannerIdx)} onClick={() => setBannerIdx(i)} />
                        ))}
                      </div>
                    )}
                  </div>
                </section>
              ) : (
                <div style={styles.empty}>
                  <Radio size={36} color="#333" />
                  <p style={styles.muted}>Nenhuma live no ar ou programada neste momento.</p>
                </div>
              )}

              {/* 2. Quem eu sigo */}
              <Section title="Ao vivo de quem você segue">
                {following.length === 0 ? (
                  <p style={styles.muted}>
                    {followingIds.length === 0
                      ? 'Você ainda não segue ninguém. Siga criadores para ver aqui quando entrarem ao vivo.'
                      : 'Ninguém que você segue está ao vivo agora.'}
                  </p>
                ) : (
                  <div style={styles.grid}>
                    {following.map((l) => <LiveCard key={l.id} {...cardProps(l)} />)}
                  </div>
                )}
              </Section>

              {/* 3. Categorias */}
              <Section title="Categorias que você pode gostar">
                <div style={styles.catGrid}>
                  {LIVE_CATEGORIES.map((c) => {
                    const { Icon, bg } = CATEGORY_STYLE[c] || CATEGORY_STYLE.Outros;
                    const n = countByCategory[c] || { live: 0, soon: 0 };
                    const active = category === c;
                    return (
                      <button key={c} type="button" className="lv-cat"
                        style={{ ...styles.cat, background: bg, outline: active ? '2px solid #52fa35' : 'none' }}
                        onClick={() => setCategory(active ? '' : c)}>
                        <Icon size={18} color="#fff" style={{ opacity: 0.9 }} />
                        <span style={styles.catName}>{c}</span>
                        <span style={styles.catCount}>
                          {n.live > 0 ? `${n.live} ao vivo` : n.soon > 0 ? `${n.soon} programada${n.soon > 1 ? 's' : ''}` : 'Sem lives'}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {category && (
                  <div style={{ marginTop: 22 }}>
                    <div style={styles.filterHead}>
                      <h3 style={styles.subTitle}>{category}</h3>
                      <button type="button" style={styles.clear} onClick={() => setCategory('')}><X size={14} /> Limpar</button>
                    </div>
                    {inCategory.length === 0 ? (
                      <p style={styles.muted}>Nenhuma live nesta categoria por enquanto.</p>
                    ) : (
                      <div style={styles.grid}>
                        {inCategory.map((l) => <LiveCard key={l.id} {...cardProps(l)} />)}
                      </div>
                    )}
                  </div>
                )}
              </Section>

              {/* 4. Rankings em destaque */}
              <Rankings />

              {/* 5. Próximas lives, separadas por quando começam (mantém a compra de lives programadas) */}
              {upcomingGroups.length > 0 && (
                <Section title="Próximas lives">
                  {upcomingGroups.map((g) => (
                    <div key={g.key} style={{ marginBottom: 22 }}>
                      <h3 style={styles.subTitle}>{g.title}</h3>
                      <HRow>
                        {g.items.map((l) => (
                          <div key={l.id} style={styles.rowItem}><LiveCard {...cardProps(l)} /></div>
                        ))}
                      </HRow>
                    </div>
                  ))}
                </Section>
              )}
            </>
          )}
        </main>

        {/* ============ DIREITA: canais recomendados ============ */}
        <aside className="lv-side" style={styles.side}>
          <h3 style={styles.sideTitle}>Canais recomendados</h3>
          {channels.length === 0 ? (
            <p style={styles.muted}>Nenhum canal ao vivo agora.</p>
          ) : (
            <>
              {(showAllChannels ? channels : channels.slice(0, 8)).map((l) => (
                <div key={l.userId} className="lv-chan" style={styles.chan} onClick={() => open(l)} role="button">
                  <Creator live={l} size={36} plain />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <p style={styles.chanName}>{l.userName || 'Criador'}</p>
                    <p style={styles.chanSub}>{l.category || l.title}</p>
                  </div>
                  <span style={styles.chanViewers}><span style={styles.redDot} /> {l.viewers || 0}</span>
                </div>
              ))}
              {channels.length > 8 && (
                <button type="button" style={styles.more} onClick={() => setShowAllChannels((v) => !v)}>
                  {showAllChannels ? 'Mostrar menos' : 'Mostrar mais'}
                </button>
              )}
            </>
          )}

          <h3 style={{ ...styles.sideTitle, marginTop: 26 }}>Seguindo</h3>
          {followingList.length === 0 ? (
            <p style={styles.muted}>Você ainda não segue ninguém.</p>
          ) : (
            <>
              {(showAllFollowing ? followingList : followingList.slice(0, 8)).map(({ user, live: l }) => (
                <div
                  key={user.id}
                  className="lv-chan"
                  style={styles.chan}
                  role="button"
                  onClick={() => (l ? open(l) : navigate(`/u/${user.id}`))}
                >
                  {user.photoURL
                    ? <img src={user.photoURL} alt="" style={{ ...styles.sideAvatar }} />
                    : <div style={{ ...styles.sideAvatar }} />}
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <p style={styles.chanName}>{user.name || 'Usuário'}</p>
                    <p style={styles.chanSub}>{l ? (l.category || l.title) : 'Offline'}</p>
                  </div>
                  {l && <span style={styles.chanViewers}><span style={styles.redDot} /> {l.viewers || 0}</span>}
                </div>
              ))}
              {followingList.length > 8 && (
                <button type="button" style={styles.more} onClick={() => setShowAllFollowing((v) => !v)}>
                  {showAllFollowing ? 'Mostrar menos' : 'Mostrar mais'}
                </button>
              )}
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

/* ---------- pedaços ---------- */

function Section({ title, children }) {
  return (
    <section style={{ marginTop: 34 }}>
      <h2 style={styles.sectionTitle}>{title}</h2>
      {children}
    </section>
  );
}

function Media({ src, style, autoPlay = false, hoverPlay = false }) {
  if (!src) {
    return <div style={{ ...style, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'linear-gradient(160deg,#0b0b12,#050508)' }}><ImageOff size={36} color="#2a2a2a" /></div>;
  }
  if (isVideoUrl(src)) {
    return (
      <video
        src={src}
        style={style}
        className="lv-thumb"
        muted
        loop
        playsInline
        autoPlay={autoPlay}
        preload="metadata"
        onMouseEnter={hoverPlay ? (e) => e.currentTarget.play().catch(() => {}) : undefined}
        onMouseLeave={hoverPlay ? (e) => e.currentTarget.pause() : undefined}
      />
    );
  }
  return <img src={src} alt="" loading="lazy" decoding="async" className="lv-thumb" style={style} />;
}

// Foto do criador; clicar abre o perfil (exceto nas próprias lives)
function Creator({ live, size = 32, plain = false }) {
  const navigate = useNavigate();
  const canOpen = !!live.userId && live.userId !== auth.currentUser?.uid;
  const style = {
    width: size, height: size, borderRadius: '50%', objectFit: 'cover', flexShrink: 0,
    border: plain ? '2px solid #1f1f1f' : '2px solid #fff', cursor: canOpen ? 'pointer' : 'default',
    backgroundColor: '#2a2a2a',
  };
  const go = (e) => { if (!canOpen) return; e.stopPropagation(); navigate(`/u/${live.userId}`); };
  return live.userPhoto
    ? <img src={live.userPhoto} alt="" style={style} onClick={go} />
    : <div style={style} onClick={go} />;
}

function BannerAction({ live, mine, paid, buying, onOpen, onBuy }) {
  if (live.status === 'live' || mine) {
    return <button type="button" style={styles.watchBtn} onClick={onOpen}><Play size={16} fill="#000" /> {mine ? 'Continuar' : 'Assistir agora'}</button>;
  }
  if (paid) return <div style={styles.paidTag}><Check size={15} /> Na sua agenda</div>;
  if (live.price > 0) {
    return <button type="button" style={styles.watchBtn} onClick={onBuy} disabled={buying}>{buying ? 'Comprando...' : `Comprar · ${brl(live.price)}`}</button>;
  }
  return <div style={styles.paidTag}><CalendarClock size={15} /> Grátis · aguarde</div>;
}

// Fileira horizontal com setas (estilo Twitch/Kick)
function HRow({ children }) {
  const ref = React.useRef(null);
  const go = (dir) => ref.current?.scrollBy({ left: dir * 560, behavior: 'smooth' });
  return (
    <div style={{ position: 'relative' }}>
      <div ref={ref} style={styles.hrow}>{children}</div>
      <button type="button" aria-label="Anterior" style={{ ...styles.hArrow, left: -6 }} onClick={() => go(-1)}><ChevronLeft size={18} /></button>
      <button type="button" aria-label="Próximo" style={{ ...styles.hArrow, right: -6 }} onClick={() => go(1)}><ChevronRight size={18} /></button>
    </div>
  );
}

// Semana do ranking: começa na segunda 00:00 (São Paulo)
function weekBounds(nowMs) {
  const sp = new Date(nowMs - 3 * 60 * 60 * 1000);
  const dow = sp.getUTCDay();
  const sinceMon = (dow + 6) % 7;
  const start = Date.UTC(sp.getUTCFullYear(), sp.getUTCMonth(), sp.getUTCDate() - sinceMon, 3, 0);
  return { start, reset: start + 7 * 24 * 60 * 60 * 1000 };
}

// Rankings em destaque: canais mais presenteados e maiores presenteadores da semana.
// Fonte: extrato (`transactions`) de doações. Para beta; depois vira um agregado no servidor.
function Rankings() {
  const navigate = useNavigate();
  const [data, setData] = useState(null); // null = carregando
  const { start, reset } = useMemo(() => weekBounds(Date.now()), []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const snap = await getDocs(query(
          collection(db, 'transactions'),
          where('date', '>=', new Date(start).toISOString()),
          orderBy('date', 'desc'),
          limit(1000)
        ));
        const received = new Map();
        const sent = new Map();
        snap.docs.forEach((d) => {
          const t = d.data();
          if (t.type === 'donation_received') received.set(t.userId, (received.get(t.userId) || 0) + (Number(t.amountBruto ?? t.amount) || 0));
          if (t.type === 'donation_sent') sent.set(t.userId, (sent.get(t.userId) || 0) + (Number(t.amount) || 0));
        });
        const top = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
        const rows = { channels: top(received), givers: top(sent) };
        const ids = [...new Set([...rows.channels, ...rows.givers].map(([id]) => id))];
        const users = {};
        await Promise.all(ids.map((id) => getDoc(doc(db, 'users', id)).then((s) => { if (s.exists()) users[id] = s.data(); }).catch(() => {})));
        if (alive) setData({ ...rows, users });
      } catch (err) {
        console.error('[Lives] erro ao carregar rankings:', err);
        if (alive) setData({ channels: [], givers: [], users: {} });
      }
    })();
    return () => { alive = false; };
  }, [start]);

  const left = Math.max(reset - Date.now(), 0);
  const days = Math.floor(left / 86400000);
  const hours = Math.floor((left % 86400000) / 3600000);
  const resetText = `O ranking reseta em ${days} dia${days === 1 ? '' : 's'} e ${hours} hora${hours === 1 ? '' : 's'}`;

  const Card = ({ title, rows }) => (
    <div style={styles.rankCard}>
      <p style={styles.rankTitle}>{title}</p>
      <p style={styles.rankSub}>{resetText}</p>
      {data === null ? (
        <p style={styles.muted}>Carregando...</p>
      ) : rows.length === 0 ? (
        <p style={{ ...styles.muted, padding: '14px 0' }}>Ainda sem doações esta semana.</p>
      ) : rows.map(([id, total], i) => {
        const u = data.users[id] || {};
        return (
          <div key={id} style={styles.rankRow} role="button" onClick={() => navigate(`/u/${id}`)}>
            <span style={styles.rankPos(i)}>{i + 1}</span>
            {u.photoURL ? <img src={u.photoURL} alt="" style={styles.sideAvatar} /> : <div style={styles.sideAvatar} />}
            <span style={styles.rankName}>{u.name || 'Usuário'}</span>
            <span style={styles.rankValue}>{brl(total)}</span>
          </div>
        );
      })}
    </div>
  );

  return (
    <Section title="Rankings em destaque">
      <div style={styles.rankGrid}>
        <Card title="Canais mais presenteados desta semana" rows={data?.channels || []} />
        <Card title="Top presenteadores da semana" rows={data?.givers || []} />
      </div>
    </Section>
  );
}

function LiveCard({ live, mine, paid, buying, onOpen, onBuy }) {
  const isLive = live.status === 'live';
  const media = live.teaserUrl || live.thumbnail;

  let foot = null;
  if (!isLive && !mine) {
    if (paid) foot = <span style={styles.cardTag}><Check size={13} /> Na sua agenda</span>;
    else if (live.price > 0) {
      foot = (
        <button type="button" style={styles.buyBtn} disabled={buying}
          onClick={(e) => { e.stopPropagation(); onBuy(); }}>
          {buying ? 'Comprando...' : `Comprar · ${brl(live.price)}`}
        </button>
      );
    } else foot = <span style={styles.cardTag}><CalendarClock size={13} /> Grátis · aguarde o início</span>;
  }

  return (
    <div className="lv-card" style={styles.card} onClick={isLive || mine ? onOpen : undefined} role={isLive || mine ? 'button' : undefined}>
      <div style={styles.thumbBox}>
        <Media src={media} hoverPlay style={styles.thumb} />
        {isLive ? (
          <span style={{ ...styles.liveBadge, ...styles.thumbBadge }}><span style={styles.liveDot} /> AO VIVO</span>
        ) : (
          <span style={{ ...styles.schedBadge, ...styles.thumbBadge }}><CalendarClock size={12} /> {fmtWhen(live.scheduledDate)}</span>
        )}
        {isLive && <span style={styles.thumbViewers}><Eye size={13} /> {live.viewers || 0}</span>}
        {live.isPremium && <span style={styles.prizeSmall}><Trophy size={10} /> PREMIADA</span>}
      </div>
      <div style={styles.cardInfo}>
        <Creator live={live} size={38} plain />
        <div style={{ minWidth: 0, flex: 1 }}>
          <p style={styles.cardTitle}>{live.title}</p>
          <p style={styles.cardSub}>{live.userName || 'Criador'}</p>
          <p style={styles.cardSub}>
            {live.category || 'Live'} · {live.price > 0 ? brl(live.price) : 'Grátis'}
          </p>
        </div>
      </div>
      {foot && <div style={{ marginTop: 8 }}>{foot}</div>}
    </div>
  );
}

const styles = {
  page: { fontFamily: "'Plus Jakarta Sans', -apple-system, sans-serif", maxWidth: 1480, margin: '0 auto', position: 'relative', color: '#fff' },
  glow: {
    position: 'fixed', top: 0, left: 0, right: 0, height: 360, pointerEvents: 'none',
    background: 'radial-gradient(ellipse 80% 100% at 50% 0%, rgba(96,36,140,0.45) 0%, rgba(40,14,70,0.22) 45%, rgba(1,2,8,0) 100%)',
  },
  muted: { color: '#777', fontSize: 14, margin: 0 },
  error: { color: '#ff4444', fontSize: 13 },
  empty: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, padding: '70px 0', border: '1px dashed #1f1f1f', borderRadius: 14 },

  banner: { position: 'relative', height: 380, borderRadius: 16, overflow: 'hidden', backgroundColor: '#000', border: '1px solid #1a1a1a' },
  bannerMedia: { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' },
  bannerShade: { position: 'absolute', inset: 0, background: 'linear-gradient(transparent 30%, rgba(0,0,0,0.82) 75%, rgba(0,0,0,0.95))' },
  arrow: { position: 'absolute', top: '40%', width: 38, height: 38, borderRadius: '50%', border: 'none', backgroundColor: 'rgba(0,0,0,0.55)', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2 },
  bannerInfo: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: '18px 22px 16px' },
  bannerTop: { display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 },
  bannerViewers: { display: 'flex', alignItems: 'center', gap: 5, color: '#fff', fontSize: 14, fontWeight: 700 },
  bannerRow: { display: 'flex', alignItems: 'center', gap: 14 },
  bannerTitle: { margin: 0, fontSize: 22, fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  bannerSub: { margin: '3px 0 0', color: '#cfcfd6', fontSize: 14 },
  dots: { display: 'flex', gap: 7, justifyContent: 'center', marginTop: 14 },
  dot: (active) => ({ width: active ? 22 : 8, height: 8, borderRadius: 4, border: 'none', padding: 0, cursor: 'pointer', backgroundColor: active ? '#52fa35' : 'rgba(255,255,255,0.35)', transition: 'width .2s' }),
  prizeBadge: { position: 'absolute', top: 14, right: 14, display: 'flex', alignItems: 'center', gap: 4, backgroundColor: '#FFD700', color: '#000', fontSize: 11, fontWeight: 800, borderRadius: 8, padding: '4px 9px', zIndex: 2 },

  liveBadge: { display: 'inline-flex', alignItems: 'center', gap: 6, backgroundColor: '#e5303a', color: '#fff', fontSize: 12, fontWeight: 800, borderRadius: 6, padding: '4px 10px' },
  liveDot: { width: 7, height: 7, borderRadius: '50%', backgroundColor: '#fff' },
  schedBadge: { display: 'inline-flex', alignItems: 'center', gap: 5, backgroundColor: 'rgba(0,0,0,0.7)', color: '#52fa35', fontSize: 12, fontWeight: 800, borderRadius: 6, padding: '4px 10px' },

  watchBtn: { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7, border: 'none', borderRadius: 22, padding: '11px 22px', backgroundColor: '#52fa35', color: '#000', fontSize: 14, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' },
  paidTag: { display: 'flex', alignItems: 'center', gap: 7, borderRadius: 22, padding: '10px 18px', border: '1px solid #52fa35', color: '#52fa35', fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap' },

  sectionTitle: { fontSize: 18, fontWeight: 800, margin: '0 0 14px', color: '#fff' },
  subTitle: { fontSize: 16, fontWeight: 800, margin: 0 },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 18 },

  card: { cursor: 'default', minWidth: 0 },
  thumbBox: { position: 'relative', aspectRatio: '16 / 9', borderRadius: 10, overflow: 'hidden', backgroundColor: '#000', border: '1px solid #1a1a1a' },
  thumb: { width: '100%', height: '100%', objectFit: 'cover', display: 'block', transition: 'transform .25s' },
  thumbBadge: { position: 'absolute', top: 8, left: 8 },
  thumbViewers: { position: 'absolute', left: 8, bottom: 8, display: 'flex', alignItems: 'center', gap: 5, backgroundColor: 'rgba(0,0,0,0.7)', borderRadius: 6, padding: '3px 8px', fontSize: 12, fontWeight: 700 },
  prizeSmall: { position: 'absolute', top: 8, right: 8, display: 'flex', alignItems: 'center', gap: 3, backgroundColor: '#FFD700', color: '#000', fontSize: 9, fontWeight: 800, borderRadius: 6, padding: '3px 7px' },
  cardInfo: { display: 'flex', gap: 10, marginTop: 10 },
  cardTitle: { margin: 0, fontSize: 14, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  cardSub: { margin: '2px 0 0', color: '#9a9aa5', fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  cardTag: { display: 'inline-flex', alignItems: 'center', gap: 5, color: '#52fa35', fontSize: 12, fontWeight: 700 },
  buyBtn: { width: '100%', border: 'none', borderRadius: 18, padding: '9px 0', backgroundColor: '#fff', color: '#000', fontSize: 13, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' },

  catGrid: { display: 'grid', gridAutoFlow: 'column', gridAutoColumns: 'minmax(92px, 1fr)', gap: 8, overflowX: 'auto', paddingBottom: 2 },
  cat: { border: 'none', borderRadius: 10, padding: '10px 10px', height: 68, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', alignItems: 'flex-start', cursor: 'pointer', fontFamily: 'inherit', color: '#fff', textAlign: 'left', transition: 'transform .15s' },
  catName: { fontSize: 12, fontWeight: 800 },
  catCount: { fontSize: 10, color: 'rgba(255,255,255,0.8)' },
  filterHead: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  clear: { display: 'flex', alignItems: 'center', gap: 5, background: 'none', border: '1px solid #2a2a2a', color: '#bbb', borderRadius: 16, padding: '5px 12px', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' },

  side: { alignSelf: 'start', position: 'sticky', top: 16, paddingTop: 4, maxHeight: 'calc(100vh - 32px)', overflowY: 'auto', scrollbarWidth: 'none' },
  sideTitle: { fontSize: 13, fontWeight: 800, letterSpacing: 0.6, textTransform: 'uppercase', color: '#cfcfd6', margin: '0 0 10px' },
  chan: { display: 'flex', alignItems: 'center', gap: 10, padding: '8px 8px', borderRadius: 10, cursor: 'pointer' },
  chanName: { margin: 0, fontSize: 14, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  chanSub: { margin: '2px 0 0', color: '#8a8a95', fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  chanViewers: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, color: '#ddd' },
  redDot: { width: 8, height: 8, borderRadius: '50%', backgroundColor: '#e5303a' },
  sideAvatar: { width: 36, height: 36, borderRadius: '50%', objectFit: 'cover', flexShrink: 0, border: '2px solid #1f1f1f', backgroundColor: '#2a2a2a' },
  hrow: { display: 'flex', gap: 16, overflowX: 'auto', scrollSnapType: 'x proximity', paddingBottom: 6, scrollbarWidth: 'none' },
  rowItem: { flex: '0 0 250px', scrollSnapAlign: 'start' },
  hArrow: { position: 'absolute', top: 54, width: 32, height: 32, borderRadius: '50%', border: 'none', backgroundColor: 'rgba(0,0,0,0.7)', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2 },
  rankGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 },
  rankCard: { backgroundColor: '#0d0d0d', border: '1px solid #1a1a1a', borderRadius: 12, padding: '16px 18px' },
  rankTitle: { margin: 0, fontSize: 15, fontWeight: 800 },
  rankSub: { margin: '4px 0 10px', color: '#8a8a95', fontSize: 12 },
  rankRow: { display: 'flex', alignItems: 'center', gap: 12, padding: '9px 4px', borderTop: '1px solid #151515', cursor: 'pointer' },
  rankPos: (i) => ({ width: 22, height: 22, borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 800, color: '#000', backgroundColor: ['#f5c542', '#c0c6cf', '#cd7f32'][i] || '#2a2a2a', ...(i > 2 ? { color: '#ddd' } : {}) }),
  rankName: { flex: 1, fontSize: 14, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  rankValue: { fontSize: 13, fontWeight: 800 },
  more: { background: 'none', border: 'none', color: '#52fa35', fontSize: 13, fontWeight: 700, cursor: 'pointer', padding: '10px 8px', fontFamily: 'inherit' },
};
