// Monthly recurring transactions. Pure, no deps. Owner: thread A.
// A Recurring rule fires once per Jalali month on `dayOfMonth` (clamped to the month length).
import { jalaliToIso, jalaliMonthLength, addMonths, monthKeyOf } from './jalali.js';

/** ISO date of the rule's occurrence in a Jalali month key. */
export function occurrenceDate(rule, monthKey) {
  const [jy, jm] = monthKey.split('-').map(Number);
  return jalaliToIso(jy, jm, Math.min(Math.max(1, rule.dayOfMonth | 0), jalaliMonthLength(jy, jm)));
}

/** Occurrences of a rule with date in [from, to] (inclusive). Ignores lastMonth. */
export function occurrences(rule, from, to) {
  if (rule.archived) return [];
  const out = [];
  let mk = monthKeyOf(from);
  if (rule.startMonth > mk) mk = rule.startMonth;
  const lastMk = monthKeyOf(to);
  for (; mk <= lastMk; mk = addMonths(mk, 1)) {
    if (rule.endMonth && mk > rule.endMonth) break;
    const date = occurrenceDate(rule, mk);
    if (date >= from && date <= to) out.push({ monthKey: mk, date });
  }
  return out;
}

/** True if the occurrence in monthKey was already generated as a transaction. */
export function isGenerated(rule, monthKey) { return !!rule.lastMonth && monthKey <= rule.lastMonth; }

/**
 * Transactions that are due (occurrence date <= today) and not generated yet.
 * mode 'auto' -> status 'posted'; mode 'planned' -> status 'planned' (user confirms later).
 * @returns {{transactions: object[], ruleUpdates: {id: string, lastMonth: string}[]}}
 *   transactions have no id/createdAt (store.put assigns them).
 */
export function dueRecurring(snap, today) {
  const transactions = [], ruleUpdates = [];
  for (const rule of snap.recurring || []) {
    if (rule.archived || !rule.template) continue;
    const startMk = rule.lastMonth ? addMonths(rule.lastMonth, 1) : rule.startMonth;
    if (startMk > monthKeyOf(today)) continue;
    let last = null;
    for (let mk = startMk; mk <= monthKeyOf(today); mk = addMonths(mk, 1)) {
      if (rule.endMonth && mk > rule.endMonth) break;
      const date = occurrenceDate(rule, mk);
      if (date > today) break;
      transactions.push({ ...structuredClone(rule.template), date, status: rule.mode === 'planned' ? 'planned' : 'posted', recurringId: rule.id });
      last = mk;
    }
    if (last) ruleUpdates.push({ id: rule.id, lastMonth: last });
  }
  return { transactions, ruleUpdates };
}

