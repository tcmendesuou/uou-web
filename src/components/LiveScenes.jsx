// src/components/LiveScenes.jsx
// Aba "Cenas" do Live Studio: biblioteca de imagens do criador + colocar no ar.
// Precisa estar dentro de <StreamVideo><StreamCall>.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useCall } from '@stream-io/video-react-sdk';
import { Upload, Search, Trash2, Camera } from 'lucide-react';
import { listScenes, uploadScene, deleteScene, sceneToStream } from '../lib/scenes';

const GREEN = '#52fa35';
// Valor do SCREEN_SHARE do GetStream (o enum não é exportado na versão instalada do SDK)
const SCREEN_SHARE = 3;

export default function LiveScenes({ uid }) {
  const call = useCall();
  const [scenes, setScenes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [activeId, setActiveId] = useState(null);
  const [error, setError] = useState('');
  const current = useRef(null); // { stream, stop } da cena no ar
  const fileRef = useRef(null);

  const load = useCallback(async () => {
    if (!uid) return;
    try {
      setScenes(await listScenes(uid));
    } catch (e) {
      console.error('[cenas] listar:', e);
      setError('Não foi possível carregar suas cenas.');
    } finally {
      setLoading(false);
    }
  }, [uid]);

  useEffect(() => {
    load();
  }, [load]);

  const stopCurrent = useCallback(async () => {
    if (current.current) {
      try {
        if (call?.stopPublish) await call.stopPublish(SCREEN_SHARE);
      } catch (e) {
        console.warn('[cenas] parar:', e?.message);
      }
      current.current.stop();
      current.current = null;
    }
    setActiveId(null);
  }, [call]);

  // Ao sair da página, derruba a cena
  useEffect(() => () => { if (current.current) { try { call?.stopPublish?.(SCREEN_SHARE); } catch { /* ok */ } current.current.stop(); } }, [call]);

  const putOnAir = async (scene) => {
    if (!call || busy) return;
    setBusy(true);
    setError('');
    try {
      await stopCurrent();
      // Se estava compartilhando a tela de verdade, troca pela cena
      try { await call.screenShare.disable(); } catch { /* ok */ }
      const s = await sceneToStream(scene.url);
      if (call.publish) await call.publish(s.stream, SCREEN_SHARE);
      else await call.publishScreenShareStream(s.stream);
      current.current = s;
      setActiveId(scene.id);
    } catch (e) {
      console.error('[cenas] colocar no ar:', e);
      setError(e?.message || 'Não foi possível colocar a cena no ar.');
    } finally {
      setBusy(false);
    }
  };

  const onPick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const base = file.name.replace(/\.[^.]+$/, '');
    const name = window.prompt('Nome da cena:', base);
    if (name === null) return;
    setBusy(true);
    setError('');
    try {
      await uploadScene(uid, file, name.trim() || base);
      await load();
    } catch (err) {
      console.error('[cenas] enviar:', err);
      setError(err?.message || 'Não foi possível enviar a imagem.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (scene) => {
    if (!window.confirm(`Apagar a cena "${scene.name}"?`)) return;
    if (activeId === scene.id) await stopCurrent();
    try {
      await deleteScene(scene);
      setScenes((list) => list.filter((x) => x.id !== scene.id));
    } catch (e) {
      console.error('[cenas] apagar:', e);
      setError('Não foi possível apagar a cena.');
    }
  };

  const q = search.trim().toLowerCase();
  const shown = q ? scenes.filter((s) => s.name.toLowerCase().includes(q)) : scenes;

  return (
    <div style={st.wrap}>
      <div style={st.top}>
        <div style={st.searchBox}>
          <Search size={14} color="#777" />
          <input style={st.search} placeholder="Buscar cena..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <button type="button" style={st.upBtn} onClick={() => fileRef.current?.click()} disabled={busy}>
          <Upload size={14} /> Enviar
        </button>
        <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={onPick} />
      </div>

      {activeId && (
        <button type="button" style={st.cameraBtn} onClick={stopCurrent} disabled={busy}>
          <Camera size={15} /> Tirar a cena do ar
        </button>
      )}
      {error && <p style={st.error}>{error}</p>}

      {loading ? (
        <p style={st.muted}>Carregando cenas...</p>
      ) : shown.length === 0 ? (
        <p style={st.muted}>
          {scenes.length === 0
            ? 'Nenhuma cena ainda. Envie imagens (até 10 MB) para usar durante a live.'
            : 'Nenhuma cena com esse nome.'}
        </p>
      ) : (
        <div style={st.grid}>
          {shown.map((s) => (
            <div key={s.id} style={st.card(activeId === s.id)}>
              <button type="button" style={st.thumbBtn} onClick={() => putOnAir(s)} disabled={busy} title="Colocar no ar">
                <img src={s.url} alt={s.name} style={st.thumb} />
                {activeId === s.id && <span style={st.onair}>NO AR</span>}
              </button>
              <div style={st.nameRow}>
                <span style={st.name}>{s.name}</span>
                <button type="button" style={st.del} onClick={() => remove(s)} title="Apagar cena">
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const st = {
  wrap: { padding: 12, fontFamily: "'Plus Jakarta Sans', -apple-system, sans-serif", color: '#f0f0f0' },
  top: { display: 'flex', gap: 8, marginBottom: 10 },
  searchBox: { flex: 1, display: 'flex', alignItems: 'center', gap: 6, backgroundColor: '#0d0d0d', border: '1px solid #1a1a1a', borderRadius: 10, padding: '0 10px', minWidth: 0 },
  search: { flex: 1, minWidth: 0, background: 'transparent', border: 'none', outline: 'none', color: '#f0f0f0', fontSize: 13, padding: '9px 0', fontFamily: 'inherit' },
  upBtn: { display: 'flex', alignItems: 'center', gap: 6, border: `1px solid ${GREEN}`, backgroundColor: 'rgba(82,250,53,0.1)', color: GREEN, borderRadius: 10, padding: '0 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' },
  cameraBtn: { width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, marginBottom: 10, padding: '9px 0', borderRadius: 10, border: '1px solid #2a2a2a', backgroundColor: '#1a1a1a', color: '#f0f0f0', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 },
  card: (on) => ({ borderRadius: 10, overflow: 'hidden', backgroundColor: '#0d0d0d', border: on ? `2px solid ${GREEN}` : '1px solid #1a1a1a' }),
  thumbBtn: { position: 'relative', display: 'block', width: '100%', padding: 0, border: 'none', backgroundColor: '#000', cursor: 'pointer', aspectRatio: '16 / 9' },
  thumb: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' },
  onair: { position: 'absolute', top: 5, left: 5, backgroundColor: '#e5262b', color: '#fff', fontSize: 10, fontWeight: 800, padding: '2px 6px', borderRadius: 6 },
  nameRow: { display: 'flex', alignItems: 'center', gap: 4, padding: '6px 8px' },
  name: { flex: 1, minWidth: 0, fontSize: 12, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  del: { border: 'none', background: 'transparent', color: '#888', cursor: 'pointer', display: 'flex', padding: 2 },
  muted: { color: '#888', fontSize: 13, margin: '8px 0', lineHeight: 1.5 },
  error: { color: '#ff4444', fontSize: 12, margin: '0 0 10px 0' },
};
