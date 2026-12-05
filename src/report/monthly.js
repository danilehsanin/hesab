// Monthly report math (thread C). Pure functions over a Snapshot; no DOM, no store.
// Contract: DECISIONS.md T6 `monthlyReport`. Extra fields beyond the contract are additive only.
// Rules: only status 'posted'; transfers excluded; foreign amounts -> toman at the tx date (manual dated rates).
import { monthRange, addMonths } from '../core/jalali.js';
import { BASE, unitsToToman } from '../core/money.js';
import { rateAt } from '../core/rates.js';

const NO_SOURCE = 'بدون منبع';
const NO_CATEGORY = 'بدون دسته';

const byId = (arr = []) => { const m = new Map(); for (const x of arr) m.set(x.id, x); return m; };

/** Convert one transaction's amount to toman at its date. Returns {toman, status}. */
export function txToman(snap, tx, accounts = byId(snap.accounts)) {
  const acc = accounts.get(tx.accountId);
  const code = acc?.currency || BASE;
  if (code === BASE) return { toman: tx.amount, status: 'ok' };
  const r = rateAt(snap.rates || [], code, tx.date);
  if (!r || r.status === 'missing' || !(r.rate > 0)) return { toman: 0, status: 'missing', currency: code };
  return { toman: unitsToToman(tx.amount, code, r.rate, snap.currencies || []), status: r.status, currency: code };
}

/** Raw month totals; internal building block. */
function monthTotals(snap, monthKey, maps) {
  const { start, end } = monthRange(monthKey);
  const { accounts, sources, categories } = maps;
  let income = 0, expense = 0;
  const src = new Map(), cat = new Map(), missing = new Set();
  let estimated = 0, count = 0;
  for (const tx of snap.transactions || []) {
    if (tx.status !== 'posted' || tx.type === 'transfer') continue;
    if (tx.date < start || tx.date > end) continue;
    const c = txToman(snap, tx, accounts);
    if (c.status === 'missing') { missing.add(c.currency); continue; }
    if (c.status === 'estimated') estimated++;
    count++;
    if (tx.type === 'income') {
      income += c.toman;
      const k = tx.sourceId || null;
      src.set(k, (src.get(k) || 0) + c.toman);
    } else if (tx.type === 'expense') {
      expense += c.toman;
      // Roll sub-categories up to their parent so the report stays readable.
      let k = tx.categoryId || null;
      const catObj = k && categories.get(k);
      if (catObj?.parentId && categories.has(catObj.parentId)) k = catObj.parentId;
      cat.set(k, (cat.get(k) || 0) + c.toman);
    }
  }
  return { start, end, income, expense, src, cat, missing: [...missing], estimated, count, sources, categories };
}

const savings = (inc, exp) => (inc > 0 ? (inc - exp) / inc : null);
const pct = (cur, prev) => (prev > 0 ? (cur - prev) / prev : null);

/**
 * monthlyReport(snap, '1405-09')
 * Contract fields: monthKey, incomeToman, expenseToman, net, savingsRate, bySource, byCategory, prev, delta.
 * Extras: range, missingCurrencies, estimatedCount, txCount, delta.incomePct/expensePct,
 *         bySource[].prevToman, byCategory[].prevToman.
 */
export function monthlyReport(snap, monthKey) {
  const maps = { accounts: byId(snap.accounts), sources: byId(snap.sources), categories: byId(snap.categories) };
  const cur = monthTotals(snap, monthKey, maps);
  const prevKey = addMonths(monthKey, -1);
  const prv = monthTotals(snap, prevKey, maps);

  const keys = (a, b) => [...new Set([...a.keys(), ...b.keys()])];
  const bySource = keys(cur.src, prv.src)
    .map((id) => ({ sourceId: id, name: id ? (maps.sources.get(id)?.name ?? '؟') : NO_SOURCE, toman: cur.src.get(id) || 0, prevToman: prv.src.get(id) || 0 }))
    .filter((r) => r.toman > 0 || r.prevToman > 0)
    .sort((a, b) => b.toman - a.toman || b.prevToman - a.prevToman);
  const byCategory = keys(cur.cat, prv.cat)
    .map((id) => {
      const toman = cur.cat.get(id) || 0;
      return { categoryId: id, name: id ? (maps.categories.get(id)?.name ?? '؟') : NO_CATEGORY, toman,
        share: cur.expense > 0 ? toman / cur.expense : 0, prevToman: prv.cat.get(id) || 0 };
    })
    .filter((r) => r.toman > 0 || r.prevToman > 0)
    .sort((a, b) => b.toman - a.toman || b.prevToman - a.prevToman);

  return {
    monthKey,
    range: { start: cur.start, end: cur.end },
    incomeToman: cur.income,
    expenseToman: cur.expense,
    net: cur.income - cur.expense,
    savingsRate: savings(cur.income, cur.expense),
    bySource,
    byCategory,
    prev: { monthKey: prevKey, incomeToman: prv.income, expenseToman: prv.expense, net: prv.income - prv.expense, savingsRate: savings(prv.income, prv.expense) },
    delta: {
      income: cur.income - prv.income, expense: cur.expense - prv.expense,
      incomePct: pct(cur.income, prv.income), expensePct: pct(cur.expense, prv.expense),
    },
    missingCurrencies: cur.missing,
    estimatedCount: cur.estimated,
    txCount: cur.count,
  };
}

/** Income/expense for the `months` months ending at endMonthKey (oldest first). For the trend chart. */
export function monthlyHistory(snap, endMonthKey, months = 6) {
  const maps = { accounts: byId(snap.accounts), sources: byId(snap.sources), categories: byId(snap.categories) };
  const out = [];
  for (let i = months - 1; i >= 0; i--) {
    const k = addMonths(endMonthKey, -i);
    const t = monthTotals(snap, k, maps);
    out.push({ monthKey: k, incomeToman: t.income, expenseToman: t.expense, net: t.income - t.expense, savingsRate: savings(t.income, t.expense) });
  }
  return out;
}

/** Month keys that contain any posted transaction, newest first (for the month picker). */
export function monthsWithData(snap, monthKeyOf) {
  const s = new Set();
  for (const tx of snap.transactions || []) if (tx.status === 'posted') s.add(monthKeyOf(tx.date));
  return [...s].sort().reverse();
}
