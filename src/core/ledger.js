// Balances, net worth, liquidity and cash-flow forecast. Pure functions over a Snapshot. Owner: thread A.
// All toman outputs are integers. Account balances are integer units of the account's currency.
import { ACCOUNT_KINDS } from './contracts.js';
import { BASE, SECOND, unitsToToman, currencyOf } from './money.js';
import { rateAt } from './rates.js';
import { addDays, monthRange, addMonths } from './jalali.js';
import { occurrences, isGenerated } from './recurring.js';

const active = (arr) => (arr || []).filter((x) => !x.archived);
const byId = (arr, id) => (arr || []).find((x) => x.id === id);

/** Is this account counted as "cash available now"? account.liquid overrides the kind default. */
export function isLiquid(account) {
  if (typeof account.liquid === 'boolean') return account.liquid;
  return !!ACCOUNT_KINDS[account.kind]?.liquid;
}
export const isLiability = (account) => ACCOUNT_KINDS[account.kind]?.side === 'liability';

/** Signed effect of one transaction on each account: {[accountId]: units}. */
export function txEffects(tx) {
  const e = {};
  const add = (id, v) => { if (id) e[id] = (e[id] || 0) + v; };
  if (tx.type === 'income') add(tx.accountId, tx.amount);
  else if (tx.type === 'expense') add(tx.accountId, -tx.amount);
  else if (tx.type === 'transfer') { add(tx.accountId, -tx.amount); add(tx.toAccountId, tx.toAmount ?? tx.amount); }
  return e;
}

/** Latest valuation of an account with date <= `date` (ties: last updated). */
export function latestValuation(snap, accountId, date) {
  let best = null;
  for (const v of snap.valuations || []) {
    if (v.accountId !== accountId || v.date > date) continue;
    if (!best || v.date > best.date || (v.date === best.date && (v.updatedAt || '') > (best.updatedAt || ''))) best = v;
  }
  return best;
}

/**
 * Balance in account currency units at END of `date`:
 * latest valuation (<= date) + posted tx effects with valuation.date < tx.date <= date.
 */
export function accountBalance(snap, accountId, date) {
  const v = latestValuation(snap, accountId, date);
  let bal = v ? v.amount : 0;
  const after = v ? v.date : '';
  for (const tx of snap.transactions || []) {
    if (tx.status !== 'posted' || tx.date <= after || tx.date > date) continue;
    if (tx.accountId !== accountId && tx.toAccountId !== accountId) continue;
    bal += txEffects(tx)[accountId] || 0;
  }
  return bal;
}

/** Convert integer units of a currency to integer toman at `date`. */
export function toToman(snap, units, currency, date) {
  if (currency === BASE) return { toman: units, rateStatus: 'ok', rate: 1 };
  const r = rateAt(snap.rates, currency, date);
  if (r.status === 'missing') return { toman: 0, rateStatus: 'missing', rate: null };
  return { toman: unitsToToman(units, currency, r.rate, snap.currencies), rateStatus: r.status, rate: r.rate };
}

/** Account value in toman at `date`. Missing rate -> toman 0 + rateStatus 'missing'. */
export function accountValueToman(snap, accountId, date) {
  const a = byId(snap.accounts, accountId);
  if (!a) throw new Error('Unknown account ' + accountId);
  const units = accountBalance(snap, accountId, date);
  const { toman, rateStatus } = toToman(snap, units, a.currency, date);
  return { toman, rateStatus, units };
}

/** Toman value of a transaction amount at its own date (for lists/reports). */
export function txToman(snap, tx) {
  const a = byId(snap.accounts, tx.accountId);
  return a ? toToman(snap, tx.amount, a.currency, tx.date) : { toman: 0, rateStatus: 'missing', rate: null };
}

/** Toman -> integer minor units of USD (cents) at date; null if no USD rate. */
export function tomanToSecond(snap, toman, date) {
  const r = rateAt(snap.rates, SECOND, date);
  if (r.status === 'missing') return null;
  return Math.round((toman / r.rate) * 10 ** currencyOf(SECOND).scale);
}

/**
 * Net worth at END of `date`. Archived accounts are excluded.
 * @returns {{toman, usd, usdStatus, assets, liabilities, liquid, byKind, missing: string[], estimated: string[]}}
 *   usd = integer USD cents (format with formatMoney(usd, 'USD')), null if no USD rate.
 *   liabilities is a positive number; toman = assets - liabilities.
 */
export function netWorth(snap, date) {
  let assets = 0, liabilities = 0, liquid = 0;
  const byKind = {}, missing = new Set(), estimated = new Set();
  for (const a of active(snap.accounts)) {
    const { toman, rateStatus } = accountValueToman(snap, a.id, date);
    if (rateStatus === 'missing') { if (accountBalance(snap, a.id, date) !== 0) missing.add(a.currency); continue; }
    if (rateStatus === 'estimated') estimated.add(a.currency);
    byKind[a.kind] = (byKind[a.kind] || 0) + toman;
    if (isLiability(a)) liabilities -= toman; else assets += toman;
    if (isLiquid(a)) liquid += toman;
  }
  const toman = assets - liabilities;
  const usd = tomanToSecond(snap, toman, date);
  const usdStatus = rateAt(snap.rates, SECOND, date).status;
  return { toman, usd, usdStatus, assets, liabilities, liquid, byKind, missing: [...missing], estimated: [...estimated] };
}

/** Net worth at the end of each of the last `months` Jalali months, ending with endMonthKey (oldest first). */
export function netWorthTrend(snap, endMonthKey, months = 12) {
  const out = [];
  for (let i = months - 1; i >= 0; i--) {
    const monthKey = addMonths(endMonthKey, -i);
    const date = monthRange(monthKey).end;
    const nw = netWorth(snap, date);
    out.push({ monthKey, date, toman: nw.toman, usd: nw.usd, liquid: nw.liquid });
  }
  return out;
}

/** Cash available now: sum of liquid, non-archived accounts. */
export function liquidity(snap, date) {
  let liquidToman = 0;
  const accounts = [], missing = new Set();
  for (const a of active(snap.accounts)) {
    if (!isLiquid(a)) continue;
    const { toman, rateStatus, units } = accountValueToman(snap, a.id, date);
    if (rateStatus === 'missing' && units !== 0) missing.add(a.currency);
    liquidToman += toman;
    accounts.push({ accountId: a.id, units, toman, rateStatus });
  }
  return { liquidToman, accounts, missing: [...missing] };
}

/** Effect of a transaction on liquid accounts, in toman at `date` rates. */
function liquidEffectToman(snap, tx, date) {
  let sum = 0;
  for (const [id, units] of Object.entries(txEffects(tx))) {
    const a = byId(snap.accounts, id);
    if (!a || a.archived || !isLiquid(a)) continue;
    sum += toToman(snap, units, a.currency, date).toman;
  }
  return sum;
}

const txLabel = (snap, tx) => tx.note || byId(snap.categories, tx.categoryId)?.name || byId(snap.sources, tx.sourceId)?.name
  || (tx.type === 'transfer' ? 'انتقال' : tx.type === 'income' ? 'درآمد' : 'خرج');

/**
 * Cash flow expected in [fromDate, fromDate + days] and its effect on liquid cash.
 * items (sorted by date):
 *  - planned:   transactions with status 'planned' (overdue ones before fromDate included with overdue: true)
 *  - recurring: occurrences of recurring rules in the window that are not generated yet
 *  - due:       receivable (+) / payable (−) accounts with non-zero balance and dueDate <= end (overdue flagged)
 *               and unpaid snap.dues (cheque/installment/bill) with src: 'dues', dueId
 * Each item: {date, kind, label, toman (>= 0), sign (+1|-1), overdue, refId}
 * Planned/recurring items that do not touch liquid accounts are left out.
 */
export function forecast(snap, fromDate, days = 30) {
  const end = addDays(fromDate, days);
  const items = [];
  const push = (it) => { if (it.toman !== 0) items.push({ ...it, toman: Math.abs(it.toman), sign: it.toman > 0 ? 1 : -1, overdue: it.date < fromDate }); };

  for (const tx of snap.transactions || []) {
    if (tx.status !== 'planned' || tx.date > end) continue;
    push({ date: tx.date, kind: 'planned', label: txLabel(snap, tx), toman: liquidEffectToman(snap, tx, fromDate), refId: tx.id });
  }
  for (const rule of active(snap.recurring)) {
    if (!rule.template) continue;
    for (const o of occurrences(rule, fromDate, end)) {
      if (isGenerated(rule, o.monthKey)) continue;
      const tx = { ...rule.template, date: o.date };
      push({ date: o.date, kind: 'recurring', label: txLabel(snap, tx), toman: liquidEffectToman(snap, tx, fromDate), refId: rule.id });
    }
  }
  for (const a of active(snap.accounts)) {
    if (!a.dueDate || a.dueDate > end || (a.kind !== 'receivable' && a.kind !== 'payable')) continue;
    const { toman } = accountValueToman(snap, a.id, fromDate); // receivable > 0, payable < 0
    push({ date: a.dueDate, kind: 'due', label: a.name, toman, refId: a.id });
  }
  // Cheques, installments, bills (planning thread's `dues` kind). Unpaid only; overdue included.
  for (const d of snap.dues || []) {
    if (d.archived || d.doneAt || !d.date || d.date > end || !(d.amount > 0)) continue;
    const { toman } = toToman(snap, d.amount, d.currency || BASE, fromDate);
    push({ date: d.date, kind: 'due', src: 'dues', label: d.title || 'سررسید', toman: d.direction === 'in' ? toman : -toman, refId: d.id, dueId: d.id });
  }
  items.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
  const start = liquidity(snap, fromDate).liquidToman;
  const projectedLiquid = items.reduce((s, it) => s + it.sign * it.toman, start);
  return { start: fromDate, end, startLiquid: start, items, projectedLiquid };
}
