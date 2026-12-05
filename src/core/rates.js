// Manual, dated exchange rates. Pure, no deps. Owner: thread A.
// Rate = toman per 1 MAJOR unit of the currency (see money.js). IRT is always 1.
import { BASE } from './money.js';

/**
 * Rate of `currency` on `date`.
 * - latest rate with date <= target -> status 'ok'
 * - else earliest rate after target  -> status 'estimated'
 * - else                              -> status 'missing', rate null
 * Same-date ties: the most recently updated record wins.
 * @returns {{rate: number|null, status: 'ok'|'estimated'|'missing', date: string|null}}
 */
export function rateAt(rates, currency, date) {
  if (currency === BASE) return { rate: 1, status: 'ok', date };
  let before = null, after = null;
  for (const r of rates || []) {
    if (r.currency !== currency || r.archived || !(r.tomanPerUnit > 0)) continue;
    if (r.date <= date) { if (!before || newer(r, before)) before = r; }
    else if (!after || r.date < after.date || (r.date === after.date && (r.updatedAt || '') > (after.updatedAt || ''))) after = r;
  }
  if (before) return { rate: before.tomanPerUnit, status: 'ok', date: before.date };
  if (after) return { rate: after.tomanPerUnit, status: 'estimated', date: after.date };
  return { rate: null, status: 'missing', date: null };
}
const newer = (a, b) => a.date > b.date || (a.date === b.date && (a.updatedAt || '') > (b.updatedAt || ''));

/** Latest known rate per currency (for the rates list in UI). */
export function latestRates(rates) {
  const out = {};
  for (const r of rates || []) if (!r.archived && (!out[r.currency] || newer(r, out[r.currency]))) out[r.currency] = r;
  return out;
}
