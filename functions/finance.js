// Regras financeiras no servidor. Espelha o Admin (Financial.jsx) e o Web (financeRules.js).
// A comissão total do UOU é a soma dos itens definidos no Admin e vai ao Mercado Pago como application_fee.
const floorCents = (n) => Math.floor(n * 100 + 1e-9) / 100;
const roundCents = (n) => Math.round(n * 100) / 100;

const DEFAULTS = {
  live: { estruturaPercent: 10, uouPercent: 20, minPaid: 5 },
  donation: { liveUouPercent: 25, postUouPercent: 25 },
  mercadoPago: { pixFeePercent: 0.99 },
  extraFees: { live: [], donationLive: [], donationPost: [] },
};

function num(v, def, isPercent) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return def;
  return isPercent ? Math.min(n, 100) : n;
}

// Lê settings/financeConfig (com legado liveConfig) e devolve regras seguras.
async function loadRules(db) {
  const rules = JSON.parse(JSON.stringify(DEFAULTS));
  let data = null;
  try {
    const snap = await db.doc('settings/financeConfig').get();
    if (snap.exists) data = snap.data() || {};
  } catch (e) { /* usa defaults */ }
  if (!data) {
    try {
      const snap = await db.doc('settings/liveConfig').get();
      if (snap.exists) {
        const d = snap.data() || {};
        if ('estruturaPercent' in d) rules.live.estruturaPercent = num(d.estruturaPercent, rules.live.estruturaPercent, true);
        if ('uouPercent' in d) rules.live.uouPercent = num(d.uouPercent, rules.live.uouPercent, true);
      }
    } catch (e) { /* defaults */ }
    return rules;
  }
  for (const section of ['live', 'donation', 'mercadoPago']) {
    const src = data[section];
    if (!src || typeof src !== 'object') continue;
    for (const key of Object.keys(DEFAULTS[section])) {
      if (key in src) rules[section][key] = num(src[key], DEFAULTS[section][key], key.endsWith('Percent'));
    }
  }
  const ex = data.extraFees && typeof data.extraFees === 'object' ? data.extraFees : {};
  for (const k of Object.keys(DEFAULTS.extraFees)) {
    const list = Array.isArray(ex[k]) ? ex[k] : [];
    rules.extraFees[k] = list.map((f, i) => ({
      id: (f && f.id) || `fee_${k}_${i}`,
      label: (f && f.label) || '',
      percent: num(f && f.percent, 0, true),
    }));
  }
  return rules;
}

// kind: 'live' | 'donLive' | 'donPost'. Igual ao commissionFor do Admin.
function commissionFor(kind, x, r) {
  const items = [];
  let extras = [];
  if (kind === 'live') {
    const estrutura = floorCents(x * (r.live.estruturaPercent / 100));
    const disp = roundCents(x - estrutura);
    const uou = floorCents(disp * (r.live.uouPercent / 100));
    items.push({ label: `Estrutura (${r.live.estruturaPercent}%)`, value: estrutura });
    items.push({ label: `Taxa UOU (${r.live.uouPercent}% do disponível)`, value: uou });
    extras = r.extraFees.live;
  } else {
    const pct = kind === 'donLive' ? r.donation.liveUouPercent : r.donation.postUouPercent;
    items.push({ label: `Taxa UOU (${pct}%)`, value: floorCents(x * (pct / 100)) });
    extras = kind === 'donLive' ? r.extraFees.donationLive : r.extraFees.donationPost;
  }
  extras.forEach((f) => {
    const pct = Number(f.percent) || 0;
    if (pct > 0) items.push({ label: `${(f.label || '').trim() || 'Taxa extra'} (${pct}%)`, value: floorCents(x * (pct / 100)) });
  });
  const total = roundCents(items.reduce((sum, it) => sum + it.value, 0));
  return { items, total, creator: roundCents(x - total) };
}

module.exports = { loadRules, commissionFor, floorCents, roundCents, DEFAULTS };
