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
 * Per-currency, per-partner accounting across all active files.
 * Row: { id, name, self, paid (contributions), costShare, diff (paid − costShare: >0 = others owe them),
 *        received (distributions), realizedProfit, projectedProfit, commissionShare, owedByOffice (paid − received + realizedProfit) }
 * settlements: who should pay whom to even out `diff` (greedy; residual caused by costs paid from fund cash is ignored).
 */
export function officeLedger(snap, settings, date = '9999-12-31') {
  const reg = registryOf(settings);
  const byCur = {};
  for (const p of (snap.reProjects || []).filter((x) => !x.archived)) {
    let s; try { s = projectSummary(snap, p.id, date); } catch { continue; }
    const cur = (byCur[p.currency] ||= { rows: new Map(), files: 0 });
    cur.files++;
    for (const pt of s.partners || []) {
      const r = cur.rows.get(pt.id) || { id: pt.id, name: reg.find((x) => x.id === pt.id)?.name || pt.name, self: !!pt.self, paid: 0, costShare: 0, received: 0, realizedProfit: 0, projectedProfit: 0, commissionShare: 0 };
      if (dealTypeOf(p) === 'brokerage') r.commissionShare += Math.round(s.received * (pt.shareBp / 10000));
      else {
        r.paid += pt.contributed; r.costShare += pt.expected; r.received += pt.received;
        r.realizedProfit += pt.realizedProfitShare; r.projectedProfit += pt.profitShare;
      }
      cur.rows.set(pt.id, r);
    }
  }
  const out = {};
  for (const [cur, v] of Object.entries(byCur)) {
    const rows = [...v.rows.values()].map((r) => ({ ...r, diff: r.paid - r.costShare, owedByOffice: r.paid - r.received + r.realizedProfit }));
    out[cur] = { files: v.files, rows, settlements: settle(rows.map((r) => ({ id: r.id, name: r.name, amount: r.diff }))) };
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
