// src/components/AdSlot.jsx
// Espaço de anúncio com altura reservada (a página não "pula" quando o anúncio carrega).
// A empresa parceira insere o anúncio pelo GTM dentro do <div id="uou-ad-<slot>">.
//   slot="chat_top"    -> 300x250, acima do chat
//   slot="below_video" -> 728x90 no desktop, 320x100 em tela estreita
import React, { useEffect } from 'react';
import { adsActive, loadGtm, pushAdEvent } from '../lib/ads';

const CSS = `
.uou-ad-chat_top{width:300px;height:250px}
.uou-ad-below_video{width:728px;height:90px}
@media (max-width:1000px){.uou-ad-below_video{width:320px;height:100px}}
`;

const SIZES = { chat_top: ['300x250'], below_video: ['728x90', '320x100'] };

export default function AdSlot({ slot }) {
  const active = adsActive();

  useEffect(() => {
    if (!active) return undefined;
    loadGtm();
    pushAdEvent({ event: 'uou_ad_slot_ready', slot, divId: `uou-ad-${slot}`, sizes: SIZES[slot] });
    return () => pushAdEvent({ event: 'uou_ad_slot_destroy', slot, divId: `uou-ad-${slot}` });
  }, [active, slot]);

  if (!active) return null;

  return (
    <div style={st.wrap}>
      <style>{CSS}</style>
      <span style={st.label}>Publicidade</span>
      <div id={`uou-ad-${slot}`} className={`uou-ad-${slot}`} style={st.box} />
    </div>
  );
}

const st = {
  wrap: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, margin: '8px 0', maxWidth: '100%', flexShrink: 0 },
  label: { color: '#555', fontSize: 10, letterSpacing: 0.5, textTransform: 'uppercase' },
  box: { maxWidth: '100%', overflow: 'hidden', backgroundColor: '#0d0d0d', borderRadius: 4 },
};
