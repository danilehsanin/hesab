// Office ledger (v4.3): the office is run by a few partners (the user + family). Files may have no share for the user
// personally. Partners are a small registry in settings (`officePartners`: [{id, name, self?}]) — names only.
// Personal net worth is unchanged: only the `self` partner's share counts (see realestate.projectSummary / myEquity).
import { projectSummary, dealTypeOf } from './realestate.js';

export const SELF_ID = 'pt_self';
export const defaultRegistry = () => [{ id: SELF_ID, name: 'خودم', self: true }];
/** Registry from settings; always contains the self partner. */
export function registryOf(settings) {
  const r = (settings?.officePartners || []).filter((p) => p && p.id && p.name);
  if (!r.some((p) => p.self)) r.unshift(...defaultRegistry());
  return r;
}

/**
 * Position of a partner in a file = what the others owe them (+) or they owe the others (−):
 *   contributed − received + share × realizedProfit      (received = money that reached THEM, e.g. sale proceeds)
 * Sums to the file's fund cash (0 when nobody left money in the fund).
 */
export const positionOf = (pt) => pt.contributed - pt.received + pt.realizedProfitShare;

/**
 * Per-currency, per-partner accounting across all active files.
 * Row: { id, name, self, paid, costShare, diff, received, realizedProfit, projectedProfit, commissionShare, position }
 *   position = what the office/other partners owe them (+) or they owe (−), after sales received and settlements.
 * debts: per file, who owes whom (greedy inside the file so it follows the money); `self` view sums them per partner.
 */
export function officeLedger(snap, settings, date = '9999-12-31') {
  const reg = registryOf(settings);
  const nameOf = (id, fb) => reg.find((x) => x.id === id)?.name || fb || id;
  const byCur = {};
  for (const p of (snap.reProjects || []).filter((x) => !x.archived)) {
    let s; try { s = projectSummary(snap, p.id, date); } catch { continue; }
    const cur = (byCur[p.currency] ||= { rows: new Map(), files: 0, debts: [] });
    cur.files++;
    const brk = dealTypeOf(p) === 'brokerage';
    for (const pt of s.partners || []) {
      const r = cur.rows.get(pt.id) || { id: pt.id, name: nameOf(pt.id, pt.name), self: !!pt.self, paid: 0, costShare: 0, received: 0, realizedProfit: 0, projectedProfit: 0, commissionShare: 0 };
      if (brk) r.commissionShare += Math.round(s.received * (pt.shareBp / 10000));
      else { r.costShare += pt.expected; r.projectedProfit += pt.profitShare; }
      r.paid += pt.contributed; r.received += pt.received; r.realizedProfit += pt.realizedProfitShare;
      cur.rows.set(pt.id, r);
    }
    const list = (s.partners || []).map((pt) => ({ id: pt.id, name: nameOf(pt.id, pt.name), amount: positionOf(pt) }));
    const d = settle(list);
    if (d.length) cur.debts.push({ projectId: p.id, name: p.name, debts: d });
  }
  const out = {};
  for (const [cur, v] of Object.entries(byCur)) {
    const rows = [...v.rows.values()].map((r) => ({ ...r, diff: r.paid - r.costShare, position: r.paid - r.received + r.realizedProfit }));
    rows.forEach((r) => { r.owedByOffice = r.position; });
    // pairwise totals (net per pair across files), and the self view
    const pair = new Map();
    for (const f of v.debts) for (const x of f.debts) {
      const k = x.from < x.to ? x.from + '|' + x.to : x.to + '|' + x.from;
      const sign = x.from < x.to ? 1 : -1;       // + : first id owes second
      const e = pair.get(k) || { a: x.from < x.to ? x.from : x.to, b: x.from < x.to ? x.to : x.from, net: 0, names: {} };
      e.net += sign * x.amount; e.names[x.from] = x.fromName; e.names[x.to] = x.toName; pair.set(k, e);
    }
    const pairs = [...pair.values()].filter((e) => e.net !== 0).map((e) => e.net > 0
      ? { from: e.a, fromName: e.names[e.a], to: e.b, toName: e.names[e.b], amount: e.net }
      : { from: e.b, fromName: e.names[e.b], to: e.a, toName: e.names[e.a], amount: -e.net });
    const selfId = rows.find((r) => r.self)?.id;
    out[cur] = { files: v.files, rows, byFile: v.debts, settlements: pairs,
      iOwe: pairs.filter((x) => x.from === selfId), oweMe: pairs.filter((x) => x.to === selfId), selfId };
  }
  return out;
}

/** Greedy settlement: positive amounts are creditors, negative are debtors. */
export function settle(list) {
  const cr = list.filter((x) => x.amount > 0).map((x) => ({ ...x })).sort((a, b) => b.amount - a.amount);
  const db = list.filter((x) => x.amount < 0).map((x) => ({ ...x, amount: -x.amount })).sort((a, b) => b.amount - a.amount);
  const out = [];
  let i = 0, j = 0;
  while (i < cr.length && j < db.length) {
    const m = Math.min(cr[i].amount, db[j].amount);
    if (m > 0) out.push({ from: db[j].id, fromName: db[j].name, to: cr[i].id, toName: cr[i].name, amount: m });
    cr[i].amount -= m; db[j].amount -= m;
    if (cr[i].amount === 0) i++;
    if (db[j].amount === 0) j++;
  }
  return out;
}
