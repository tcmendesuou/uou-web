// src/components/ScenesLibrary.jsx
// Biblioteca de CENAS (página Editar): o criador sobe as imagens que vai usar nas lives.
// Elas aparecem na aba "Cenas" do Live Studio.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Upload, Search, Trash2, Pencil } from 'lucide-react';
import { listScenes, uploadScene, deleteScene, renameScene, MAX_SCENE_MB } from '../lib/scenes';

export default function ScenesLibrary({ uid }) {
  const [scenes, setScenes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState('');
  const fileRef = useRef(null);

  const load = useCallback(async () => {
    if (!uid) return;
    try {
      setScenes(await listScenes(uid));
    } catch (e) {
      console.error('[cenas] listar:', e);
      setMsg('Não foi possível carregar suas cenas.');
    } finally {
      setLoading(false);
    }
  }, [uid]);

  useEffect(() => { load(); }, [load]);

  const onPick = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    setSending(true);
    setMsg('');
    let ok = 0;
    const errors = [];
    for (const f of files) {
      try {
        // eslint-disable-next-line no-await-in-loop
        await uploadScene(uid, f, f.name.replace(/\.[^.]+$/, ''));
        ok += 1;
      } catch (err) {
        errors.push(`${f.name}: ${err?.message || 'erro'}`);
      }
    }
    await load();
    setSending(false);
    setMsg(errors.length ? `${ok} enviada(s). Falhou: ${errors.join(' | ')}` : `${ok} cena(s) enviada(s).`);
  };

  const rename = async (scene) => {
    const name = window.prompt('Novo nome da cena:', scene.name);
    if (name === null || !name.trim()) return;
    try {
      await renameScene(scene, name.trim());
      setScenes((l) => l.map((x) => (x.id === scene.id ? { ...x, name: name.trim() } : x)));
    } catch (e) {
      console.error('[cenas] renomear:', e);
      setMsg('Não foi possível renomear.');
    }
  };

  const remove = async (scene) => {
    if (!window.confirm(`Apagar a cena "${scene.name}"?`)) return;
    try {
      await deleteScene(scene);
      setScenes((l) => l.filter((x) => x.id !== scene.id));
    } catch (e) {
      console.error('[cenas] apagar:', e);
      setMsg('Não foi possível apagar a cena.');
    }
  };

  const q = search.trim().toLowerCase();
  const shown = q ? scenes.filter((s) => s.name.toLowerCase().includes(q)) : scenes;

  return (
    <div>
      <div style={st.top}>
        <label style={st.upBtn}>
          <Upload size={18} />
          {sending ? 'Enviando...' : 'Adicionar cenas'}
          <input ref={fileRef} type="file" accept="image/*" multiple onChange={onPick} disabled={sending} style={st.hidden} />
        </label>
        <div style={st.searchBox}>
          <Search size={14} color="#777" />
          <input style={st.search} placeholder="Buscar cena..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>
      <p style={st.hint}>Imagens de até {MAX_SCENE_MB} MB. Durante a live, elas aparecem na aba Cenas do Studio.</p>
      {msg && <p style={st.msg}>{msg}</p>}

      {loading ? (
        <p style={st.empty}>Carregando cenas...</p>
      ) : shown.length === 0 ? (
        <p style={st.empty}>{scenes.length === 0 ? 'Nenhuma cena ainda.' : 'Nenhuma cena com esse nome.'}</p>
      ) : (
        <div style={st.grid}>
          {shown.map((s) => (
            <div key={s.id} style={st.card}>
              <img src={s.url} alt={s.name} style={st.thumb} />
              <p style={st.name} title={s.name}>{s.name}</p>
              <div style={st.actions}>
                <button type="button" style={st.iconBtn} onClick={() => rename(s)} title="Renomear"><Pencil size={15} color="#bbb" /></button>
                <button type="button" style={st.iconBtn} onClick={() => remove(s)} title="Apagar"><Trash2 size={15} color="#ff4444" /></button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const st = {
  top: { display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 },
  upBtn: { display: 'inline-flex', alignItems: 'center', gap: 8, backgroundColor: '#2a2a2d', border: '1px solid #3a3a3d', borderRadius: 8, padding: '10px 18px', color: '#f0f0f0', fontSize: 13, fontWeight: 600, cursor: 'pointer', position: 'relative' },
  hidden: { position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' },
  searchBox: { flex: 1, minWidth: 180, display: 'flex', alignItems: 'center', gap: 6, backgroundColor: '#222224', border: '1px solid #3a3a3d', borderRadius: 8, padding: '0 10px' },
  search: { flex: 1, minWidth: 0, background: 'transparent', border: 'none', outline: 'none', color: '#f0f0f0', fontSize: 13, padding: '10px 0', fontFamily: 'inherit' },
  hint: { color: '#777', fontSize: 12, margin: '0 0 14px 0' },
  msg: { color: '#bbb', fontSize: 12.5, margin: '0 0 12px 0' },
  empty: { color: '#666', fontSize: 13, padding: '30px 0' },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 16 },
  card: { backgroundColor: '#222224', borderRadius: 6, overflow: 'hidden' },
  thumb: { width: '100%', aspectRatio: '16 / 9', objectFit: 'cover', backgroundColor: '#000', display: 'block' },
  name: { color: '#f0f0f0', fontSize: 12, fontWeight: 600, margin: 0, padding: '8px 10px 0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  actions: { display: 'flex', justifyContent: 'flex-end', padding: '4px 6px 6px' },
  iconBtn: { background: 'transparent', border: 'none', cursor: 'pointer', padding: 6, display: 'flex' },
};
