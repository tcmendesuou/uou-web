// src/lib/financeRules.js
// Livro de Regras financeiro — espelho do doc `settings/financeConfig` (editado no
// uou-admin). Mesma lógica de services/financeRules.js do app: toda partilha de
// dinheiro do web deve passar por aqui, para o web e o app calcularem IGUAL.
// Cadeia: settings/financeConfig → (se ausente) settings/liveConfig legado → defaults.
// Nunca lança erro: sempre devolve um objeto utilizável.
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';

export const FINANCE_RULES_DEFAULT = {
  live: { estruturaPercent: 10, uouPercent: 20, minPaid: 5, minPremiada: 10 },
  donation: { liveUouPercent: 25, postUouPercent: 25 },
  subscription: { uouPercent: 25, minAmount: 3 },
  verification: { price: 5, uouPercent: 100 },
  external: { depositFeePercent: 3.5, withdrawFeePercent: 2, withdrawBankPercent: 1 },
  limits: { minDeposit: 5, minWithdraw: 5, dailyLimit: 3500, monthlyLimit: 15000, holdHours: 24 },
};

export const floorCents = (n) => Math.floor(n * 100 + 1e-9) / 100;
export const roundCents = (n) => Math.round(n * 100) / 100;

function createDefaultRules() {
  const rules = {};
  for (const [section, values] of Object.entries(FINANCE_RULES_DEFAULT)) rules[section] = { ...values };
  return rules;
}

function sanitizeValue(value, defaultValue, key) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return defaultValue;
  return key.endsWith('Percent') ? Math.min(n, 100) : n;
}

function sanitizeRules(rules) {
  const out = {};
  for (const [section, defaults] of Object.entries(FINANCE_RULES_DEFAULT)) {
    out[section] = {};
    const src = rules && rules[section] && typeof rules[section] === 'object' ? rules[section] : {};
    for (const [key, defVal] of Object.entries(defaults)) out[section][key] = sanitizeValue(src[key], defVal, key);
  }
  return out;
}

export async function getFinanceRules() {
  const base = createDefaultRules();
  try {
    const snap = await getDoc(doc(db, 'settings', 'financeConfig'));
    if (snap.exists()) {
      const data = snap.data() || {};
      for (const section of Object.keys(FINANCE_RULES_DEFAULT)) {
        const src = data[section];
        if (!src || typeof src !== 'object') continue;
        for (const key of Object.keys(FINANCE_RULES_DEFAULT[section])) {
          if (Object.prototype.hasOwnProperty.call(src, key)) base[section][key] = src[key];
        }
      }
      return sanitizeRules(base);
    }
  } catch (e) {
    // segue para o legado
  }
  try {
    const liveSnap = await getDoc(doc(db, 'settings', 'liveConfig'));
    if (liveSnap.exists()) {
      const d = liveSnap.data() || {};
      if ('estruturaPercent' in d) base.live.estruturaPercent = d.estruturaPercent;
      if ('uouPercent' in d) base.live.uouPercent = d.uouPercent;
    }
  } catch (e) {
    // mantém defaults
  }
  return sanitizeRules(base);
}

// Partilha da entrada de live: estrutura → UOU → criador (sem imposto separado).
export function calcLiveShares(amount, liveRules) {
  const estrutura = floorCents(amount * (liveRules.estruturaPercent / 100));
  const disponivel = roundCents(amount - estrutura);
  const uou = floorCents(disponivel * (liveRules.uouPercent / 100));
  const creator = roundCents(disponivel - uou);
  return { estrutura, disponivel, uou, creator };
}
