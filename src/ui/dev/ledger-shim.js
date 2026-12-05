// DEV-ONLY fallback used when core/ledger.js (thread A) is not present yet.
// Implements the T6 ledger contract minimally so the UI can be built and demoed. Real logic lives in core/ledger.js.
import { ACCOUNT_KINDS } from '../../core/contracts.js';
import { unitsToToman, currencyOf } from '../../core/money.js';
import { monthRange, addMonths, addDays, monthKeyOf, todayIso } from '../../core/jalali.js';

export function rateAt(rates, currency, date) {
  if (currency === 'IRT') return { rate: 1, status: 'ok', date };
  const rs = (rates || []).filter((r) => r.currency === currency).sort((a, b) => a.date.localeCompare(b.date));
  let best = null;
  for (const r of rs) if (r.date <= date) best = r;
  if (best) return { rate: best.tomanPerUnit, status: 'ok', date: best.date };
  if (rs.length) return { rate: rs[0].tomanPerUnit, status: 'estimated', date: rs[0].date };
  return { rate: null, status: 'missing', date: null };
}
const isLiquid = (a) => (a.liquid ?? ACCOUNT_KINDS[a.kind]?.liquid) === true;

export function accountBalance(snap, accountId, date) {
  let base = 0, from = '0000-00-00';
  for (const v of snap.valuations || []) if (v.accountId === accountId && v.date <= date && v.date >= from) { base = v.amount; from = v.date; }
  let bal = base;
  for (const t of snap.transactions || []) {
    if (t.status !== 'posted' || t.date <= from || t.date > date) continue;
    if (t.accountId === accountId) bal += t.type === 'income' ? t.amount : -t.amount;
    if (t.type === 'transfer' && t.toAccountId === accountId) bal += t.toAmount ?? t.amount;
  }
  return bal;
}
export function accountValueToman(snap, accountId, date) {
  const a = (snap.accounts || []).find((x) => x.id === accountId);
  const units = accountBalance(snap, accountId, date);
  const r = rateAt(snap.rates, a.currency, date);
  if (r.status === 'missing') return { toman: 0, rateStatus: 'missing' };
  return { toman: unitsToToman(units, a.currency, r.rate, snap.currencies), rateStatus: r.status };
}
export function netWorth(snap, date) {
  let assets = 0, liabilities = 0, liquid = 0; const byKind = {}; const missing = new Set();
  for (const a of snap.accounts || []) {
    if (a.archived) continue;
    const v = accountValueToman(snap, a.id, date);
    if (v.rateStatus === 'missing') { missing.add(a.currency); continue; }
    byKind[a.kind] = (byKind[a.kind] || 0) + v.toman;
    if (v.toman < 0 || ACCOUNT_KINDS[a.kind]?.side === 'liability') liabilities += -v.toman; else assets += v.toman;
    if (isLiquid(a)) liquid += v.toman;
  }
  const toman = assets - liabilities;
  const u = rateAt(snap.rates, 'USD', date);
  return { toman, usd: u.rate ? Math.round((toman / u.rate) * 100) : null, assets, liabilities, liquid, byKind, missing: [...missing] };
}
export function netWorthTrend(snap, endMonthKey, months = 12) {
  const out = []; const today = todayIso();
  for (let i = months - 1; i >= 0; i--) {
    const mk = addMonths(endMonthKey, -i);
    let date = monthRange(mk).end; if (date > today) date = today;
    const nw = netWorth(snap, date);
    out.push({ monthKey: mk, date, toman: nw.toman, usd: nw.usd });
  }
  return out;
}
export function liquidity(snap, date) {
  const accounts = []; let liquidToman = 0;
  for (const a of snap.accounts || []) {
    if (a.archived || !isLiquid(a)) continue;
    const v = accountValueToman(snap, a.id, date);
    accounts.push({ accountId: a.id, units: accountBalance(snap, a.id, date), toman: v.toman });
    liquidToman += v.toman;
  }
  return { liquidToman, accounts };
}
export function forecast(snap, fromDate, days = 30) {
  const end = addDays(fromDate, days); const items = [];
  const acc = (id) => (snap.accounts || []).find((a) => a.id === id);
  const toT = (units, a, date) => { const r = rateAt(snap.rates, a.currency, date); return r.rate ? unitsToToman(units, a.currency, r.rate, snap.currencies) : 0; };
  for (const t of snap.transactions || []) {
    if (t.status !== 'planned' || t.date > end) continue;
    const a = acc(t.accountId); if (!a) continue;
    let sign = t.type === 'income' ? 1 : -1;
    if (t.type === 'transfer') { const b = acc(t.toAccountId); const la = isLiquid(a), lb = b && isLiquid(b); if (la === lb) continue; sign = la ? -1 : 1; }
    items.push({ date: t.date, kind: 'planned', label: t.note || '', toman: toT(t.amount, a, t.date), sign, overdue: t.date < fromDate, refId: t.id });
  }
  for (const a of snap.accounts || []) {
    if (a.archived || !a.dueDate || a.dueDate > end || !['receivable', 'payable'].includes(a.kind)) continue;
    const bal = accountBalance(snap, a.id, fromDate); if (!bal) continue;
    items.push({ date: a.dueDate, kind: 'due', label: a.name, toman: Math.abs(toT(bal, a, fromDate)), sign: a.kind === 'receivable' ? 1 : -1, overdue: a.dueDate < fromDate, refId: a.id });
  }
  items.sort((x, y) => x.date.localeCompare(y.date));
  const start = liquidity(snap, fromDate).liquidToman;
  const projectedLiquid = items.reduce((s, i) => s + i.sign * i.toman, start);
  return { start: fromDate, end, startLiquid: start, items, projectedLiquid };
}
export const _monthKeyOf = monthKeyOf; export const _currencyOf = currencyOf;
