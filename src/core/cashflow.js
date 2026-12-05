// v3 future cash flow: 12-month projection of cash available (liquid accounts) from everything known to come:
// recurring rules, planned transactions, dues (cheques/installments/bills), receivable/payable due dates, and
// expected items (`cfItems`: property sales/costs, taxes, big purchases) weighted by their probability.
// Pure functions over a Snapshot. Two scenarios: 'expected' (probability-weighted) and 'conservative'
// (outflows in full, inflows only when certain = 100%).
import { forecast, liquidity, toToman } from './ledger.js';
import { addDays, addMonths, monthKeyOf, monthRange } from './jalali.js';
import { rateAt } from './rates.js';
import { SECOND } from './money.js';

const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

/**
 * Minimum cash the user wants to keep: settings.cashFloor (toman) if set, else the largest liquidity goal (in toman),
 * else 0.
 */
export function cashFloor(snap, settings = {}) {
  if (Number.isInteger(settings.cashFloor) && settings.cashFloor > 0) return settings.cashFloor;
  let floor = 0;
  for (const g of snap.goals || []) {
    if (g.archived || g.type !== 'liquidity') continue;
    let t = g.target;
    if (g.currency === 'USD') { const r = rateAt(snap.rates, SECOND, '9999-12-31'); t = r.status === 'missing' ? 0 : Math.round((g.target / 100) * r.rate); }
    floor = Math.max(floor, t);
  }
  return floor;
}

/** Expected one-off items of the window as flow rows (already in toman at `from` rates). */
function expectedItems(snap, from, end) {
  const out = [];
  for (const c of snap.cfItems || []) {
    if (c.archived || c.doneAt || c.date > end) continue;
    const toman = toToman(snap, c.amount, c.currency || 'IRT', from).toman;
    if (!toman) continue;
    const prob = (c.probBp ?? 10000) / 10000;
    out.push({ date: c.date < from ? from : c.date, kind: 'expected', label: c.title, sign: c.direction === 'in' ? 1 : -1,
      toman, prob, certain: prob >= 1, refId: c.id, cfKind: c.kind, projectId: c.projectId, overdue: c.date < from });
  }
  return out;
}

/**
 * Project cash available over the next `months` Jalali months (current month counts as the first, from `from` on).
 * @returns {{from, end, floor, startLiquid, months: Array, items: Array, minExpected, minConservative,
 *   firstShortfall: {date, amount, scenario}|null, endExpected, endConservative}}
 * month row: {monthKey, open, inflow, outflow, close, min, minDate, closeCons, minCons, below, belowCons,
 *   by: {recurring,planned,due,expected: {in,out}}}
 */
export function projectCashflow(snap, from, { months = 12, floor = 0 } = {}) {
  const lastKey = addMonths(monthKeyOf(from), months - 1);
  const end = monthRange(lastKey).end;
  const base = forecast(snap, from, daysBetween(from, end)).items
    .map((it) => ({ ...it, date: it.date < from ? from : it.date, prob: 1, certain: true }));
  const items = [...base, ...expectedItems(snap, from, end)].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const startLiquid = liquidity(snap, from).liquidToman;

  let bal = startLiquid, balC = startLiquid;
  let minE = { v: startLiquid, date: from }, minC = { v: startLiquid, date: from };
  let firstShort = null;
  const rows = [];
  for (let i = 0; i < months; i++) {
    const monthKey = addMonths(monthKeyOf(from), i);
    const mr = monthRange(monthKey);
    const open = bal, openC = balC;
    const row = { monthKey, open, openC, inflow: 0, outflow: 0, inflowC: 0, outflowC: 0, min: bal, minDate: i === 0 ? from : mr.start, minCons: balC,
      by: { recurring: { in: 0, out: 0 }, planned: { in: 0, out: 0 }, due: { in: 0, out: 0 }, expected: { in: 0, out: 0 } } };
    for (const it of items) {
      if (it.date < (i === 0 ? from : mr.start) || it.date > mr.end) continue;
      const w = it.sign > 0 ? it.prob : (it.kind === 'expected' ? it.prob : 1); // outflows of expected items are weighted too
      const wc = it.sign > 0 ? (it.certain ? 1 : 0) : 1;
      const e = it.sign * it.toman * w, c = it.sign * it.toman * wc;
      bal += e; balC += c;
      if (e >= 0) row.inflow += e; else row.outflow += -e;
      if (c >= 0) row.inflowC += c; else row.outflowC += -c;
      const slot = row.by[it.kind === 'due' || it.kind === 'planned' || it.kind === 'recurring' ? it.kind : 'expected'];
      if (e >= 0) slot.in += e; else slot.out += -e;
      if (bal < row.min) { row.min = bal; row.minDate = it.date; }
      if (balC < row.minCons) row.minCons = balC;
      if (bal < minE.v) minE = { v: bal, date: it.date };
      if (balC < minC.v) minC = { v: balC, date: it.date };
      if (!firstShort && floor > 0 && bal < floor) firstShort = { date: it.date, amount: floor - bal, scenario: 'expected' };
      if (!firstShort && bal < 0) firstShort = { date: it.date, amount: -bal, scenario: 'expected' };
    }
    Object.assign(row, { close: bal, closeCons: balC, below: row.min < floor || row.min < 0, belowCons: row.minCons < floor || row.minCons < 0 });
    for (const k of ['inflow', 'outflow', 'inflowC', 'outflowC']) row[k] = Math.round(row[k]);
    rows.push(row);
  }
  for (const r of rows) for (const k of ['open', 'close', 'min', 'openC', 'closeCons', 'minCons']) r[k] = Math.round(r[k]);
  // Conservative-only shortfall (expected is fine but the cautious case dips under the floor).
  let consShort = null;
  if (!firstShort) {
    let b = startLiquid;
    for (const it of items) {
      b += it.sign * it.toman * (it.sign > 0 ? (it.certain ? 1 : 0) : 1);
      if ((floor > 0 && b < floor) || b < 0) { consShort = { date: it.date, amount: Math.round((b < 0 ? 0 : floor) - b), scenario: 'conservative' }; break; }
    }
  }
  return {
    from, end, floor, startLiquid, months: rows, items,
    minExpected: { amount: Math.round(minE.v), date: minE.date }, minConservative: { amount: Math.round(minC.v), date: minC.date },
    firstShortfall: firstShort ? { ...firstShort, amount: Math.round(firstShort.amount) } : consShort,
    endExpected: rows[rows.length - 1].close, endConservative: rows[rows.length - 1].closeCons,
  };
}

/** Items of the projection that fall in the next `days` (for the home alert text). */
export const nextItems = (proj, days = 30) => proj.items.filter((i) => i.date <= addDays(proj.from, days));
