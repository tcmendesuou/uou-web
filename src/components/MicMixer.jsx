// src/components/MicMixer.jsx
// "Mixer de áudio" do Live Studio (por enquanto só o microfone).
// Precisa estar dentro de <StreamVideo><StreamCall>.
import React, { useEffect, useSyncExternalStore } from 'react';
import { useCall } from '@stream-io/video-react-sdk';
import { Mic, MicOff } from 'lucide-react';
import { micMixer } from '../lib/micMixer';

const GREEN = '#52fa35';

export default function MicMixer() {
  const call = useCall();
  const m = useSyncExternalStore(micMixer.subscribe, micMixer.getSnapshot);

  // Ao sair do Studio, desliga o mixer
  useEffect(() => () => { micMixer.stop(call); }, [call]);

  return (
    <div style={st.wrap}>
      <div style={st.head}>
        <span style={st.title}>Mixer de áudio</span>
        {!m.active ? (
          <button type="button" style={st.on} onClick={() => micMixer.start(call)}>Ativar mixer do microfone</button>
        ) : (
          <button type="button" style={st.off} onClick={() => micMixer.stop(call)}>Desativar</button>
        )}
      </div>
      {m.error && <p style={st.error}>{m.error}</p>}
      {m.active ? (
        <div style={st.row}>
          <button type="button" style={st.mute(m.muted)} onClick={() => micMixer.toggleMute()} title={m.muted ? 'Ligar microfone' : 'Silenciar microfone'}>
            {m.muted ? <MicOff size={18} /> : <Mic size={18} />}
          </button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <p style={st.label}>Microfone (você) — {Math.round(m.volume * 100)}%</p>
            <div style={st.meter}><div style={{ ...st.meterFill, width: `${m.muted ? 0 : Math.round(m.level * 100)}%` }} /></div>
            <input
              type="range" min={0} max={150} step={1} value={Math.round(m.volume * 100)}
              onChange={(e) => micMixer.setVolume(Number(e.target.value) / 100)}
              style={{ width: '100%', accentColor: GREEN }}
            />
          </div>
        </div>
      ) : (
        <p style={st.hint}>Controla o volume do seu microfone para quem está assistindo. Os convidados, a música e os alertas entram quando existirem no web.</p>
      )}
    </div>
  );
}

const st = {
  wrap: { marginTop: 12, padding: 12, borderRadius: 12, border: '1px solid #1a1a1a', backgroundColor: '#0d0d0d', fontFamily: "'Plus Jakarta Sans', -apple-system, sans-serif" },
  head: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  title: { color: '#f0f0f0', fontSize: 13, fontWeight: 700 },
  on: { border: `1px solid ${GREEN}`, backgroundColor: 'rgba(82,250,53,0.1)', color: GREEN, borderRadius: 8, padding: '6px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' },
  off: { border: '1px solid #2a2a2a', backgroundColor: 'transparent', color: '#aaa', borderRadius: 8, padding: '6px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' },
  row: { display: 'flex', alignItems: 'center', gap: 12, marginTop: 10 },
  mute: (muted) => ({ width: 38, height: 38, borderRadius: '50%', border: '1px solid #2a2a2a', backgroundColor: muted ? '#3a1111' : '#1a1a1a', color: muted ? '#ff6b6b' : '#f0f0f0', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }),
  label: { color: '#bbb', fontSize: 12, margin: '0 0 6px 0' },
  meter: { height: 6, borderRadius: 3, backgroundColor: '#1a1a1a', overflow: 'hidden', marginBottom: 4 },
  meterFill: { height: '100%', backgroundColor: GREEN, transition: 'width 80ms linear' },
  hint: { color: '#777', fontSize: 12, lineHeight: 1.5, margin: '8px 0 0 0' },
  error: { color: '#ff4444', fontSize: 12, margin: '8px 0 0 0' },
};
