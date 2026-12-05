// Annual report (v2). Pure functions over a Snapshot; no DOM, no store.
// Year = Jalali year (Farvardin 1 .. Esfand end). For the current year, figures run to `today`.
// Rules follow monthlyReport: only posted tx, transfers excluded, foreign amounts -> toman at tx date.
import { monthlyReport } from './monthly.js';
import { netWorth } from '../core/ledger.js';
import { jalaliToIso, monthRange, addDays, isoToJalali } from '../core/jalali.js';
import { projectSummary } from '../core/realestate.js';

const pad = (n) => String(n).padStart(2, '0');
const growthPct = (a, b) => (a != null && b != null && a > 0 ? (b - a) / a : null);

/**
 * annualReport(snap, 1405, '2026-12-04')
 * @returns {{year, range:{start,end}, asOf, partial,
 *   netWorth:{start, end, change, changePct, usdStart, usdEnd, usdChange, usdChangePct},
 *   incomeToman, expenseToman, net, savingsRate,
 *   bySource:[{sourceId,name,toman,share}], byCategory:[{categoryId,name,toman,share}],
 *   months:[{monthKey, incomeToman, expenseToman, net, netWorth}],
 *   realEstate:[{projectId,name,currency,startEquity,endEquity,contributed,received,gain,returnPct}],
 *   missingCurrencies:string[]}}
 */
export function annualReport(snap, year, today) {
  const start = jalaliToIso(year, 1, 1);
  const end = monthRange(`${year}-12`).end;
  const asOf = today && today < end ? (today < start ? start : today) : end;
  const before = addDays(start, -1);

  const nw0 = netWorth(snap, before), nw1 = netWorth(snap, asOf);
  let income = 0, expense = 0;
  const src = new Map(), cat = new Map(), missing = new Set();
  const months = [];
  const lastMonth = isoToJalali(asOf).jm;
  for (let m = 1; m <= lastMonth; m++) {
    const key = `${year}-${pad(m)}`;
    const r = monthlyReport(snap, key);
    income += r.incomeToman; expense += r.expenseToman;
    for (const x of r.bySource) if (x.toman) { const e = src.get(x.sourceId) || { sourceId: x.sourceId, name: x.name, toman: 0 }; e.toman += x.toman; src.set(x.sourceId, e); }
    for (const x of r.byCategory) if (x.toman) { const e = cat.get(x.categoryId) || { categoryId: x.categoryId, name: x.name, toman: 0 }; e.toman += x.toman; cat.set(x.categoryId, e); }
    for (const c of r.missingCurrencies || []) missing.add(c);
    const mEnd = m === lastMonth ? asOf : monthRange(key).end;
    months.push({ monthKey: key, incomeToman: r.incomeToman, expenseToman: r.expenseToman, net: r.incomeToman - r.expenseToman, netWorth: netWorth(snap, mEnd).toman });
  }
  const share = (rows, total) => rows.map((r) => ({ ...r, share: total > 0 ? r.toman / total : 0 })).sort((a, b) => b.toman - a.toman);

  return {
    year, range: { start, end }, asOf, partial: asOf < end,
    netWorth: {
      start: nw0.toman, end: nw1.toman, change: nw1.toman - nw0.toman, changePct: growthPct(nw0.toman, nw1.toman),
      usdStart: nw0.usd, usdEnd: nw1.usd,
      usdChange: nw0.usd != null && nw1.usd != null ? nw1.usd - nw0.usd : null,
      usdChangePct: growthPct(nw0.usd, nw1.usd),
    },
    incomeToman: income, expenseToman: expense, net: income - expense,
    savingsRate: income > 0 ? (income - expense) / income : null,
    bySource: share([...src.values()], income),
    byCategory: share([...cat.values()], expense),
    months,
    realEstate: realEstateYear(snap, before, asOf),
    missingCurrencies: [...missing],
  };
}

/**
 * My return on each real-estate project over (from, to]:
 * gain = myEquity(to) − myEquity(from) − my contributions in the period + my distributions in the period.
 * returnPct = gain / (myEquity(from) + contributions) when that base is > 0.
 */
export function realEstateYear(snap, from, to) {
  const out = [];
  for (const p of (snap.reProjects || []).filter((x) => !x.archived)) {
    let s0, s1;
    try { s0 = projectSummary(snap, p.id, from); s1 = projectSummary(snap, p.id, to); } catch { continue; }
    const me = s1.me;
    const solo = !(p.partners || []).length;
    const mine = (e) => solo || (me && e.partnerId === me.id);
    let contributed = 0, received = 0;
    for (const e of snap.reEntries || []) {
      if (e.projectId !== p.id || e.date <= from || e.date > to || !mine(e)) continue;
      if (e.type === 'contribution') contributed += e.amount;
      else if (e.type === 'distribution') received += e.amount;
    }
    if (!s0.myEquity && !s1.myEquity && !contributed && !received) continue;
    const gain = s1.myEquity - s0.myEquity - contributed + received;
    const base = s0.myEquity + contributed;
    out.push({ projectId: p.id, name: p.name, currency: p.currency, startEquity: s0.myEquity, endEquity: s1.myEquity,
      contributed, received, gain, returnPct: base > 0 ? gain / base : null });
  }
  return out.sort((a, b) => b.gain - a.gain);
}

/** Jalali years that have any posted transaction or valuation, newest first (always includes the current year). */
export function yearsWithData(snap, today) {
  const ys = new Set([isoToJalali(today).jy]);
  for (const t of snap.transactions || []) if (t.status === 'posted') ys.add(isoToJalali(t.date).jy);
  for (const v of snap.valuations || []) ys.add(isoToJalali(v.date).jy);
  return [...ys].filter((y) => y <= isoToJalali(today).jy).sort((a, b) => b - a);
}
