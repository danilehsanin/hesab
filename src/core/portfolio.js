// v3 portfolio: holdings = existing investable accounts (equity, fund, gold, crypto, fx, property, investment...).
// Additive to the T-contract (DECISIONS log 2026-12-05 "v3"): two extra store kinds (PF_KINDS), SCHEMA_VERSION unchanged
// (new kinds start empty, old backups restore fine). Pure functions over a Snapshot; no DOM, no store.
//
// How cost basis / return are derived (no duplicate data entry):
//  - Current value  = the account's balance (latest Valuation + later transfers), converted to toman / USD.
//  - Money in/out   = (a) posted TRANSFERS into / out of the holding account dated after its first Valuation,
//                     (b) explicit `pfFlows` for money that did not pass through one of my accounts
//                         (invest / divest) and for income paid out (dividend, rent, profit share).
//  - Opening        = the first Valuation (> 0) counts as money invested on its date, unless an explicit invest flow
//                     dated on/before it exists (then the user entered the true history).
//  - Foreign currency flows are converted at the rate of the flow's own date (toman and USD views).
//
// @typedef {Base & { accountId: Id, date: IsoDate, type: 'invest'|'divest'|'income', amount: Units (>0, account currency),
//   txId?: Id, note?: string }} PfFlow
//   invest/divest also adjust the account balance through a Valuation written by the UI; income does not.
// @typedef {Base & { title: string, date: IsoDate, direction: 'in'|'out', amount: Units (>0), currency: string,
//   kind: 'sale'|'cost'|'income'|'invest'|'tax'|'other', probBp?: number (1..10000, default 10000),
//   projectId?: Id, doneAt?: string, note?: string }} CfItem   expected future cash flow (feeds the 12-month projection)
import { accountValueToman, toToman, tomanToSecond, isLiability, latestValuation } from './ledger.js';

export const PF_KINDS = ['pfFlows', 'cfItems'];
export const PF_HARD_DELETE = ['pfFlows', 'cfItems'];

export const FLOW_TYPES = { invest: 'سرمایه‌گذاری بیشتر', divest: 'برداشت یا فروش بخشی', income: 'سود یا درآمد دریافتی' };
export const CF_KINDS = { sale: 'فروش (ملک، سهم…)', cost: 'هزینه‌ی پروژه یا ملک', income: 'درآمد', invest: 'سرمایه‌گذاری', tax: 'مالیات و عوارض', other: 'سایر' };

/** Asset classes shown in the allocation view. account.kind -> class. */
export const ASSET_CLASSES = {
  cash: { label: 'نقد و بانک', kinds: ['cash', 'bank'] },
  fund: { label: 'صندوق', kinds: ['fund'] },
  fx: { label: 'ارز', kinds: ['fx'] },
  gold: { label: 'طلا و سکه', kinds: ['gold'] },
  crypto: { label: 'رمزارز', kinds: ['crypto'] },
  property: { label: 'ملک', kinds: ['property'] },
  equity: { label: 'سهم شرکت‌ها', kinds: ['equity'] },
  investment: { label: 'سایر سرمایه‌گذاری', kinds: ['investment'] },
  receivable: { label: 'طلب', kinds: ['receivable'] },
  other: { label: 'سایر', kinds: ['other'] },
};
export const classOf = (account) => Object.keys(ASSET_CLASSES).find((c) => ASSET_CLASSES[c].kinds.includes(account.kind)) || 'other';
/** Account kinds that are holdings of the portfolio (cash/bank, debts and receivables are not). */
export const HOLDING_KINDS = ['fund', 'fx', 'gold', 'crypto', 'property', 'equity', 'investment'];

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const str = (v) => typeof v === 'string' && v.trim();
const posInt = (v) => Number.isInteger(v) && v > 0;

/** Validate a PF kind. helpers: has(kind,id), currencyKnown(code), get(kind,id). Returns null or [field, persianMessage]. */
export function validatePf(kind, o, { has, currencyKnown, get }) {
  if (kind === 'pfFlows') {
    if (!has('accounts', o.accountId)) return ['accountId', 'دارایی را انتخاب کنید'];
    if (!FLOW_TYPES[o.type]) return ['type', 'نوع نامعتبر است'];
    if (!ISO_DATE.test(o.date || '')) return ['date', 'تاریخ نامعتبر است'];
    if (!posInt(o.amount)) return ['amount', 'مبلغ باید بیشتر از صفر باشد'];
    if (o.txId && !has('transactions', o.txId)) return ['txId', 'تراکنش پیوندشده پیدا نشد'];
    return null;
  }
  if (kind === 'cfItems') {
    if (!str(o.title)) return ['title', 'عنوان را وارد کنید'];
    if (!ISO_DATE.test(o.date || '')) return ['date', 'تاریخ نامعتبر است'];
    if (o.direction !== 'in' && o.direction !== 'out') return ['direction', 'ورودی یا خروجی را انتخاب کنید'];
    if (!posInt(o.amount)) return ['amount', 'مبلغ باید بیشتر از صفر باشد'];
    if (!currencyKnown(o.currency)) return ['currency', 'ارز نامعتبر است'];
    if (!CF_KINDS[o.kind]) return ['kind', 'نوع نامعتبر است'];
    if (o.probBp != null && !(Number.isInteger(o.probBp) && o.probBp >= 100 && o.probBp <= 10000)) return ['probBp', 'احتمال باید بین ۱ تا ۱۰۰ درصد باشد'];
    if (o.projectId && !has('reProjects', o.projectId)) return ['projectId', 'پروژه پیدا نشد'];
    return null;
  }
  return ['kind', 'نوع نامعتبر'];
}

// ------------------------------------------------------------------ XIRR

const DAY = 864e5;
const years = (a, b) => (Date.parse(b) - Date.parse(a)) / DAY / 365;

/**
 * Annualised internal rate of return for dated flows [{date, amount}] (negative = money I put in).
 * Returns null when it is undefined or meaningless: no sign change, or the whole span is under 30 days.
 */
export function xirr(flows) {
  const f = flows.filter((x) => x.amount !== 0).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  if (f.length < 2 || !f.some((x) => x.amount < 0) || !f.some((x) => x.amount > 0)) return null;
  const t0 = f[0].date;
  if ((Date.parse(f[f.length - 1].date) - Date.parse(t0)) / DAY < 30) return null;
  const npv = (r) => f.reduce((s, x) => s + x.amount / (1 + r) ** years(t0, x.date), 0);
  let lo = -0.9999, hi = 1;
  let flo = npv(lo), fhi = npv(hi);
  while (flo * fhi > 0 && hi < 1e6) { hi *= 4; fhi = npv(hi); }
  if (flo * fhi > 0) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2, fm = npv(mid);
    if (Math.abs(fm) < 1e-7 * Math.max(1, Math.abs(f[0].amount))) return mid;
    if (flo * fm < 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; }
  }
  return (lo + hi) / 2;
}

// ------------------------------------------------------------------ holdings

/** Dated flows of one account up to `date`: [{date, type:'invest'|'divest'|'income', units, src}] (units in account currency, > 0). */
export function holdingFlows(snap, accountId, date) {
  const a = (snap.accounts || []).find((x) => x.id === accountId);
  if (!a) return [];
  const vals = (snap.valuations || []).filter((v) => v.accountId === accountId).sort((x, y) => (x.date < y.date ? -1 : 1));
  const first = vals[0];
  const explicit = (snap.pfFlows || []).filter((f) => f.accountId === accountId && f.date <= date);
  const out = explicit.map((f) => ({ date: f.date, type: f.type, units: f.amount, src: 'flow', id: f.id }));
  const hasEarlyInvest = first && explicit.some((f) => f.type === 'invest' && f.date <= first.date);
  if (first && first.amount > 0 && first.date <= date && !hasEarlyInvest) out.push({ date: first.date, type: 'invest', units: first.amount, src: 'opening' });
  const cutoff = first ? first.date : '';
  for (const tx of snap.transactions || []) {
    if (tx.type !== 'transfer' || tx.status !== 'posted' || tx.date > date || tx.date <= cutoff) continue;
    if (tx.toAccountId === accountId && tx.accountId !== accountId) out.push({ date: tx.date, type: 'invest', units: tx.toAmount ?? tx.amount, src: 'transfer', id: tx.id });
    else if (tx.accountId === accountId && tx.toAccountId !== accountId) out.push({ date: tx.date, type: 'divest', units: tx.amount, src: 'transfer', id: tx.id });
  }
  return out.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
}

const sum = (arr, f) => arr.reduce((s, x) => s + f(x), 0);

function metricsFrom(flowsT, value, date) {
  const invested = sum(flowsT.filter((f) => f.type === 'invest'), (f) => f.v);
  const divested = sum(flowsT.filter((f) => f.type === 'divest'), (f) => f.v);
  const income = sum(flowsT.filter((f) => f.type === 'income'), (f) => f.v);
  const returned = divested + income;
  const gain = value + returned - invested;
  const cash = flowsT.map((f) => ({ date: f.date, amount: f.type === 'invest' ? -f.v : f.v }));
  cash.push({ date, amount: value });
  return {
    invested, divested, income, returned, value, gain,
    netInvested: Math.max(0, invested - divested),
    returnPct: invested > 0 ? gain / invested : null,
    moic: invested > 0 ? (value + returned) / invested : null,
    irr: xirr(cash),
  };
}

/**
 * Metrics of one holding at `date`, in three views: toman, USD (cents; null if a USD rate is missing) and native units.
 * staleDays = days since the last Valuation (null if none). incomplete = a foreign-currency rate was missing.
 */
export function holdingMetrics(snap, accountId, date) {
  const a = snap.accounts.find((x) => x.id === accountId);
  const flows = holdingFlows(snap, accountId, date);
  let incomplete = false, usdOk = true;
  const rows = flows.map((f) => {
    const t = toToman(snap, f.units, a.currency, f.date);
    if (t.rateStatus === 'missing') incomplete = true;
    const u = tomanToSecond(snap, t.toman, f.date);
    if (u == null) usdOk = false;
    return { ...f, v: t.toman, u: u ?? 0 };
  });
  const val = accountValueToman(snap, accountId, date);
  if (val.rateStatus === 'missing' && val.units !== 0) incomplete = true;
  const valUsd = tomanToSecond(snap, val.toman, date);
  const toman = metricsFrom(rows, val.toman, date);
  const usd = usdOk && valUsd != null ? metricsFrom(rows.map((f) => ({ ...f, v: f.u })), valUsd, date) : null;
  const native = metricsFrom(flows.map((f) => ({ ...f, v: f.units })), val.units, date);
  const lv = latestValuation(snap, accountId, date);
  return {
    accountId, name: a.name, kind: a.kind, currency: a.currency, assetClass: classOf(a),
    toman, usd, native, flows: rows, incomplete,
    lastValuationDate: lv?.date ?? null,
    staleDays: lv ? Math.round((Date.parse(date) - Date.parse(lv.date)) / DAY) : null,
  };
}

/** Holdings = active non-liability accounts of an investable kind, plus any account with explicit flows. */
export function holdingAccounts(snap) {
  const withFlows = new Set((snap.pfFlows || []).map((f) => f.accountId));
  return (snap.accounts || []).filter((a) => !a.archived && !isLiability(a)
    && (HOLDING_KINDS.includes(a.kind) || withFlows.has(a.id)));
}

/**
 * Whole portfolio at `date`: per holding metrics (largest value first), pooled totals (all flows together, so IRR is
 * the portfolio's own), best/worst, and stale holdings (value not updated for `staleAfterDays`).
 */
export function portfolioSummary(snap, date, { staleAfterDays = 90 } = {}) {
  const holdings = holdingAccounts(snap).map((a) => holdingMetrics(snap, a.id, date))
    .sort((x, y) => y.toman.value - x.toman.value);
  const pool = (view) => {
    const hs = holdings.filter((h) => h[view]);
    if (!hs.length || (view === 'usd' && hs.length !== holdings.length)) return null;
    const all = hs.flatMap((h) => h.flows.map((f) => ({ date: f.date, type: f.type, v: view === 'usd' ? f.u : f.v })));
    return metricsFrom(all, sum(hs, (h) => h[view].value), date);
  };
  const totals = { toman: pool('toman'), usd: pool('usd') };
  const ranked = holdings.filter((h) => h.toman.invested > 0 && h.toman.returnPct != null).sort((x, y) => y.toman.returnPct - x.toman.returnPct);
  return {
    date, holdings, totals,
    best: ranked[0] || null, worst: ranked.length > 1 ? ranked[ranked.length - 1] : null,
    stale: holdings.filter((h) => h.toman.value > 0 && h.staleDays != null && h.staleDays > staleAfterDays && h.kind !== 'fx'),
    incomplete: holdings.some((h) => h.incomplete),
  };
}

// ------------------------------------------------------------------ allocation

/**
 * Allocation of ASSETS (liabilities excluded) by class at `date`, in toman and USD cents.
 * targets = {class: basisPoints} (settings.allocTargets); deviationBp = actual share − target (only when a target exists).
 * alerts = classes whose |deviation| >= toleranceBp (default 500 = 5 percentage points).
 */
export function allocation(snap, date, { targets = {}, toleranceBp = 500 } = {}) {
  const byClass = {};
  let total = 0;
  for (const a of snap.accounts || []) {
    if (a.archived || isLiability(a)) continue;
    const { toman, rateStatus } = accountValueToman(snap, a.id, date);
    if (rateStatus === 'missing' || toman <= 0) continue;
    const c = classOf(a);
    byClass[c] = (byClass[c] || 0) + toman;
    total += toman;
  }
  const classes = Object.keys(ASSET_CLASSES);
  const rows = classes.filter((c) => byClass[c] || targets[c]).map((c) => {
    const toman = byClass[c] || 0;
    const shareBp = total > 0 ? Math.round((toman / total) * 10000) : 0;
    const targetBp = Number.isInteger(targets[c]) ? targets[c] : null;
    return { class: c, label: ASSET_CLASSES[c].label, toman, usd: tomanToSecond(snap, toman, date), shareBp,
      targetBp, deviationBp: targetBp == null ? null : shareBp - targetBp,
      // toman needed to move this class back to its target (positive = buy more)
      rebalanceToman: targetBp == null ? null : Math.round((total * targetBp) / 10000) - toman };
  }).sort((x, y) => y.toman - x.toman);
  return { total, totalUsd: tomanToSecond(snap, total, date), rows,
    alerts: rows.filter((r) => r.deviationBp != null && Math.abs(r.deviationBp) >= toleranceBp) };
}

/** Targets are valid when each class is 0..10000 bp and they sum to exactly 10000. Returns null or a Persian message. */
export function validateTargets(targets) {
  const vals = Object.entries(targets || {});
  if (!vals.length) return null;
  for (const [c, v] of vals) if (!ASSET_CLASSES[c] || !Number.isInteger(v) || v < 0 || v > 10000) return 'درصد هدف نامعتبر است';
  if (vals.reduce((s, [, v]) => s + v, 0) !== 10000) return 'جمع درصدهای هدف باید ۱۰۰ باشد';
  return null;
}
