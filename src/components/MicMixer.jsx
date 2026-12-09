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
        <div style={st.strips}>
          <div style={st.strip}>
            <div style={st.faderArea}>
              <div style={st.meter}>
                <div style={{ ...st.meterFill, height: `${m.muted ? 0 : Math.round(m.level * 100)}%` }} />
              </div>
              <input
                type="range" min={0} max={150} step={1} value={Math.round(m.volume * 100)}
                onChange={(e) => micMixer.setVolume(Number(e.target.value) / 100)}
                style={st.fader}
                aria-label="Volume do microfone"
              />
            </div>
            <button type="button" style={st.mute(m.muted)} onClick={() => micMixer.toggleMute()} title={m.muted ? 'Ligar microfone' : 'Silenciar microfone'}>
              {m.muted ? <MicOff size={16} /> : <Mic size={16} />}
            </button>
            <span style={st.chName}>Mic (você)</span>
            <span style={st.chPct}>{Math.round(m.volume * 100)}%</span>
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
  strips: { display: 'flex', gap: 10, marginTop: 10, overflowX: 'auto' },
  strip: { width: 84, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, padding: '10px 6px', borderRadius: 10, backgroundColor: '#13141a', border: '1px solid #1a1b22' },
  faderArea: { display: 'flex', alignItems: 'stretch', justifyContent: 'center', gap: 10, height: 110 },
  meter: { width: 8, height: '100%', borderRadius: 4, backgroundColor: '#1a1a1a', display: 'flex', alignItems: 'flex-end', overflow: 'hidden' },
  meterFill: { width: '100%', backgroundColor: GREEN, transition: 'height 80ms linear' },
  fader: { writingMode: 'vertical-lr', direction: 'rtl', width: 22, height: '100%', accentColor: GREEN, margin: 0, cursor: 'pointer' },
  mute: (muted) => ({ width: 32, height: 32, borderRadius: '50%', border: '1px solid #2a2a2a', backgroundColor: muted ? '#3a1111' : '#1a1a1a', color: muted ? '#ff6b6b' : '#f0f0f0', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }),
  chName: { color: '#ddd', fontSize: 11, fontWeight: 700, textAlign: 'center' },
  chPct: { color: '#888', fontSize: 11 },
  hint: { color: '#777', fontSize: 12, lineHeight: 1.5, margin: '8px 0 0 0' },
  error: { color: '#ff4444', fontSize: 12, margin: '8px 0 0 0' },
};
