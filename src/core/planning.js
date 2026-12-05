// v2 planning: monthly budgets per category, goals, and due-date reminders (cheques, installments, bills).
// Additive to the T-contract (DECISIONS log 2026-12-04 "v2 planning"): three extra store kinds (PLAN_KINDS);
// SCHEMA_VERSION unchanged (new kinds start empty). Pure functions over a Snapshot; no DOM, no store.
//
// @typedef {Base & { categoryId: Id, amount: Units (toman, > 0), warnBp?: number (default 8000 = 80%), note?: string }} Budget
//   Monthly cap for one EXPENSE category (sub-categories roll up to their parent, like the monthly report).
// @typedef {Base & { name: string, type: 'networth'|'savings'|'liquidity', currency: 'IRT'|'USD',
//   target: Units (in `currency`), startDate: IsoDate, targetDate?: IsoDate,
//   accountIds?: Id[] (savings only: which accounts count), note?: string }} Goal
//   networth = net worth reaches target; savings = sum of chosen accounts reaches target;
//   liquidity = keep at least `target` of cash available (a floor, not a finish line).
// @typedef {Base & { title: string, kind: 'cheque'|'installment'|'bill'|'other', direction: 'in'|'out',
//   amount: Units (> 0), currency: string, date: IsoDate, personId?: Id, accountId?: Id,
//   groupId?: string, seq?: number, of?: number,   // installments created together
//   doneAt?: string (ISO timestamp), note?: string }} Due
import { netWorth, liquidity, accountValueToman, tomanToSecond, toToman } from './ledger.js';
import { monthKeyOf, monthRange, addMonths, addDays, isoToJalali, jalaliToIso, jalaliMonthLength } from './jalali.js';
import { monthlyReport } from '../report/monthly.js';
import { newId } from './ids.js';

export const PLAN_KINDS = ['budgets', 'goals', 'dues'];
export const PLAN_HARD_DELETE = ['budgets', 'dues'];

export const GOAL_TYPES = { networth: 'خالص دارایی', savings: 'پس‌انداز برای یک هدف', liquidity: 'کف نقد در دسترس' };
export const DUE_KINDS = { cheque: 'چک', installment: 'قسط', bill: 'قبض و پرداخت', other: 'سایر' };
export const DEFAULT_WARN_BP = 8000;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const str = (v) => typeof v === 'string' && v.trim();
const posInt = (v) => Number.isInteger(v) && v > 0;

/**
 * Validate an entity of a PLAN kind. helpers: has(kind,id), currencyKnown(code), get(kind,id), all(kind) -> array.
 * Returns null if valid, else [field, persianMessage].
 */
export function validatePlan(kind, o, { has, currencyKnown, get, all }) {
  if (kind === 'budgets') {
    if (!has('categories', o.categoryId)) return ['categoryId', 'دسته را انتخاب کنید'];
    if (get('categories', o.categoryId)?.type !== 'expense') return ['categoryId', 'بودجه فقط برای دسته‌ی خرج است'];
    if (!posInt(o.amount)) return ['amount', 'سقف بودجه باید بیشتر از صفر باشد'];
    if (o.warnBp != null && !(Number.isInteger(o.warnBp) && o.warnBp >= 1000 && o.warnBp <= 10000)) return ['warnBp', 'درصد هشدار باید بین ۱۰ تا ۱۰۰ باشد'];
    if ((all?.('budgets') || []).some((b) => b.id !== o.id && !b.archived && b.categoryId === o.categoryId)) return ['categoryId', 'برای این دسته بودجه ثبت شده است'];
    return null;
  }
  if (kind === 'goals') {
    if (!str(o.name)) return ['name', 'نام هدف را وارد کنید'];
    if (!GOAL_TYPES[o.type]) return ['type', 'نوع هدف نامعتبر است'];
    if (o.currency !== 'IRT' && o.currency !== 'USD') return ['currency', 'واحد هدف باید تومان یا دلار باشد'];
    if (!posInt(o.target)) return ['target', 'مبلغ هدف باید بیشتر از صفر باشد'];
    if (!ISO_DATE.test(o.startDate || '')) return ['startDate', 'تاریخ شروع نامعتبر است'];
    if (o.targetDate != null && o.targetDate !== '') {
      if (!ISO_DATE.test(o.targetDate)) return ['targetDate', 'تاریخ هدف نامعتبر است'];
      if (o.targetDate <= o.startDate) return ['targetDate', 'تاریخ هدف باید بعد از امروز باشد'];
    }
    if (o.type === 'savings') {
      if (!Array.isArray(o.accountIds) || !o.accountIds.length) return ['accountIds', 'حساب‌هایی را که برای این هدف پس‌انداز می‌شوند انتخاب کنید'];
      if (o.accountIds.some((id) => !has('accounts', id))) return ['accountIds', 'حساب پیدا نشد'];
    }
    return null;
  }
  if (kind === 'dues') {
    if (!str(o.title)) return ['title', 'عنوان را وارد کنید'];
    if (!DUE_KINDS[o.kind]) return ['kind', 'نوع سررسید نامعتبر است'];
    if (o.direction !== 'in' && o.direction !== 'out') return ['direction', 'دریافتی یا پرداختی را مشخص کنید'];
    if (!posInt(o.amount)) return ['amount', 'مبلغ باید بیشتر از صفر باشد'];
    if (!currencyKnown(o.currency)) return ['currency', 'ارز نامعتبر است'];
    if (!ISO_DATE.test(o.date || '')) return ['date', 'تاریخ نامعتبر است'];
    if (o.personId && !has('people', o.personId)) return ['personId', 'شخص پیدا نشد'];
    if (o.accountId && !has('accounts', o.accountId)) return ['accountId', 'حساب پیدا نشد'];
    return null;
  }
  return ['kind', 'نوع نامعتبر'];
}

const active = (arr) => (arr || []).filter((x) => !x.archived);
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

// ---------------------------------------------------------------- budgets

/**
 * Budget usage for a Jalali month. Spent = posted expenses of the category (+ its sub-categories), toman at tx date.
 * level: 'over' (spent > limit) | 'near' (spent >= warn%) | 'ok'.
 * For the current month, `projected` = spent extrapolated to month end and `paceOver` = projected > limit.
 * @returns {{monthKey, elapsed, rows: Array<{budgetId, categoryId, name, limit, spent, remaining, ratio, level, projected, paceOver}>,
 *   total: {limit, spent, remaining, ratio}, unbudgeted: number, alerts: Array}}
 */
export function budgetStatus(snap, monthKey, today) {
  const { start, end } = monthRange(monthKey);
  const report = monthlyReport(snap, monthKey);
  const spentBy = new Map(report.byCategory.map((r) => [r.categoryId, r.toman]));
  const cats = new Map((snap.categories || []).map((c) => [c.id, c]));
  const totalDays = daysBetween(start, end) + 1;
  const elapsed = today < start ? 0 : today > end ? 1 : (daysBetween(start, today) + 1) / totalDays;
  const isCurrent = today >= start && today <= end;

  const rows = active(snap.budgets).filter((b) => cats.has(b.categoryId)).map((b) => {
    const spent = spentBy.get(b.categoryId) || 0;
    const warn = (b.warnBp ?? DEFAULT_WARN_BP) / 10000;
    const ratio = spent / b.amount;
    const level = spent > b.amount ? 'over' : ratio >= warn ? 'near' : 'ok';
    const projected = isCurrent && elapsed > 0 ? Math.round(spent / elapsed) : spent;
    return { budgetId: b.id, categoryId: b.categoryId, name: cats.get(b.categoryId).name, limit: b.amount, spent,
      remaining: b.amount - spent, ratio, level, warn, projected, paceOver: isCurrent && level === 'ok' && elapsed >= 0.25 && projected > b.amount };
  }).sort((a, b) => b.ratio - a.ratio);

  const limit = rows.reduce((s, r) => s + r.limit, 0);
  const spent = rows.reduce((s, r) => s + r.spent, 0);
  const budgeted = new Set(rows.map((r) => r.categoryId));
  const unbudgeted = report.byCategory.filter((r) => !budgeted.has(r.categoryId)).reduce((s, r) => s + r.toman, 0);
  return {
    monthKey, elapsed, isCurrent, rows,
    total: { limit, spent, remaining: limit - spent, ratio: limit > 0 ? spent / limit : null },
    unbudgeted,
    alerts: rows.filter((r) => r.level !== 'ok' || r.paceOver),
  };
}

// ---------------------------------------------------------------- goals

/** Value a goal measures at `date`, in the goal's currency units (toman, or USD cents). null if USD rate missing. */
export function goalValue(snap, goal, date) {
  let toman;
  if (goal.type === 'networth') toman = netWorth(snap, date).toman;
  else if (goal.type === 'liquidity') toman = liquidity(snap, date).liquidToman;
  else toman = (goal.accountIds || []).reduce((s, id) => {
    try { return s + accountValueToman(snap, id, date).toman; } catch { return s; }
  }, 0);
  return goal.currency === 'USD' ? tomanToSecond(snap, toman, date) : toman;
}

/**
 * Progress of one goal at `today`.
 * status: 'done' | 'on-track' | 'behind' | 'open' (no target date) | 'below-floor' (liquidity under target) | 'no-rate'
 * perMonth = what still has to be added per remaining month to reach the target on time (null without a date).
 * history = value at the end of each of the last `months` Jalali months (+ today), for the progress chart.
 */
export function goalProgress(snap, goal, today, { months = 12 } = {}) {
  const current = goalValue(snap, goal, today);
  const target = goal.target;
  if (current == null) return { goal, current: null, target, ratio: null, status: 'no-rate', history: [] };
  const startValue = goalValue(snap, goal, goal.startDate < today ? goal.startDate : today) ?? 0;
  const ratio = target > 0 ? current / target : null;
  const remaining = Math.max(0, target - current);

  let status, expected = null, monthsLeft = null, perMonth = null;
  if (goal.type === 'liquidity') status = current >= target ? 'done' : 'below-floor';
  else if (current >= target) status = 'done';
  else if (!goal.targetDate) status = 'open';
  else {
    const total = Math.max(1, daysBetween(goal.startDate, goal.targetDate));
    const passed = Math.min(total, Math.max(0, daysBetween(goal.startDate, today)));
    expected = Math.round(startValue + (target - startValue) * (passed / total));
    monthsLeft = Math.max(0, daysBetween(today, goal.targetDate) / 30.4375);
    perMonth = monthsLeft >= 1 ? Math.round(remaining / monthsLeft) : remaining;
    status = today > goal.targetDate ? 'behind' : current >= expected ? 'on-track' : 'behind';
  }

  const history = [];
  const mk = monthKeyOf(today);
  for (let i = months - 1; i >= 1; i--) {
    const k = addMonths(mk, -i); const date = monthRange(k).end;
    const v = goalValue(snap, goal, date);
    history.push({ monthKey: k, date, value: v });
  }
  history.push({ monthKey: mk, date: today, value: current });
  while (history.length > 2 && !history[0].value) history.shift();

  return { goal, current, target, startValue, ratio, remaining, status, expected, monthsLeft, perMonth, history };
}

export const goalsProgress = (snap, today) => active(snap.goals).map((g) => goalProgress(snap, g, today));

// ---------------------------------------------------------------- dues / reminders

/**
 * Everything with a due date that still needs attention: open `dues` (cheques, installments, bills)
 * plus receivable/payable accounts with a dueDate and a non-zero balance.
 * level: 'overdue' | 'today' | 'soon' (within `soonDays`) | 'later'.
 * Items after today + `days` are left out (overdue are always in). Sorted by date.
 */
export function dueReminders(snap, today, { days = 60, soonDays = 3 } = {}) {
  const horizon = addDays(today, days);
  const items = [];
  const levelOf = (date) => (date < today ? 'overdue' : date === today ? 'today' : date <= addDays(today, soonDays) ? 'soon' : 'later');
  for (const d of active(snap.dues)) {
    if (d.doneAt || d.date > horizon) continue;
    const { toman, rateStatus } = toToman(snap, d.amount, d.currency || 'IRT', today);
    items.push({ id: d.id, src: 'dues', kind: d.kind, title: d.title, date: d.date, direction: d.direction,
      amount: d.amount, currency: d.currency || 'IRT', toman, rateStatus, personId: d.personId, seq: d.seq, of: d.of,
      daysLeft: daysBetween(today, d.date), level: levelOf(d.date) });
  }
  for (const a of active(snap.accounts)) {
    if (!a.dueDate || a.dueDate > horizon || (a.kind !== 'receivable' && a.kind !== 'payable')) continue;
    let v; try { v = accountValueToman(snap, a.id, today); } catch { continue; }
    if (!v.units) continue;
    items.push({ id: a.id, src: 'account', kind: a.kind, title: a.name, date: a.dueDate, direction: v.toman > 0 ? 'in' : 'out',
      amount: Math.abs(v.units), currency: a.currency, toman: Math.abs(v.toman), rateStatus: v.rateStatus, personId: a.personId,
      daysLeft: daysBetween(today, a.dueDate), level: levelOf(a.dueDate) });
  }
  items.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
  const sum = (dir, f) => items.filter((i) => i.direction === dir && f(i)).reduce((s, i) => s + i.toman, 0);
  return {
    items,
    urgent: items.filter((i) => i.level !== 'later'),
    totals: {
      in30: sum('in', (i) => i.daysLeft <= 30), out30: sum('out', (i) => i.daysLeft <= 30),
      overdueIn: sum('in', (i) => i.level === 'overdue'), overdueOut: sum('out', (i) => i.level === 'overdue'),
    },
  };
}

/** Same Jalali day `n` months after `iso` (clamped to the month length). */
export function addJalaliMonths(iso, n) {
  const { jy, jm, jd } = isoToJalali(iso);
  const [y, m] = addMonths(`${jy}-${String(jm).padStart(2, '0')}`, n).split('-').map(Number);
  return jalaliToIso(y, m, Math.min(jd, jalaliMonthLength(y, m)));
}

/** Build `count` monthly installment dues starting at base.date (not saved). Titles get "قسط k از n". */
export function installmentSeries(base, count) {
  const n = Math.max(1, Math.min(120, Math.floor(count)));
  if (n === 1) return [{ ...base }];
  const groupId = 'g_' + newId();
  return Array.from({ length: n }, (_, i) => ({
    ...base, date: addJalaliMonths(base.date, i), groupId, seq: i + 1, of: n,
    title: `${base.title} (قسط ${i + 1} از ${n})`,
  }));
}
