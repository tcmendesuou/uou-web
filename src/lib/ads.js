// src/lib/ads.js
// Anúncios na tela de quem assiste a live (empresa parceira, via Google Tag Manager).
// CHAVE DE DESLIGAR: com ADS_ENABLED = false (ou GTM_ID vazio) NADA da empresa carrega
// e os espaços de anúncio nem aparecem. Para remover de vez, basta deixar assim.
export const ADS_ENABLED = false;
export const GTM_ID = ''; // ex.: 'GTM-XXXXXXX' — a empresa informa

export const adsActive = () => ADS_ENABLED && /^GTM-[A-Z0-9]+$/.test(GTM_ID);

let loaded = false;

// O GTM só é carregado quando um espaço de anúncio aparece (tela da live) — nunca no site inteiro.
export function loadGtm() {
  if (loaded || !adsActive() || typeof document === 'undefined') return;
  loaded = true;
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
  const s = document.createElement('script');
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtm.js?id=${GTM_ID}`;
  document.head.appendChild(s);
}

export function pushAdEvent(payload) {
  if (!adsActive()) return;
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push(payload);
}
