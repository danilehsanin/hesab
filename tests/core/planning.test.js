import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sample } from '../fixtures/sample.js';
import { budgetStatus, goalProgress, goalValue, dueReminders, installmentSeries, addJalaliMonths, validatePlan } from '../../src/core/planning.js';
import { netWorth } from '../../src/core/ledger.js';
import { createStore, ValidationError } from '../../src/core/store.js';
import { createMemoryBackend } from '../../src/core/db.js';

const TODAY = '2026-12-04'; // 13 Azar 1405
const b = (o) => ({ createdAt: 'x', updatedAt: 'x', ...o });

test('budgetStatus: over / near / pace warning, sub-categories roll up, unbudgeted spend', () => {
  const s = sample();
  s.categories.push(b({ id: 'c_home_sub', name: 'تعمیرات', type: 'expense', parentId: 'c_home' }));
  s.transactions.push(b({ id: 'x1', type: 'expense', status: 'posted', date: '2026-12-04', accountId: 'a_cash', amount: 500_000, categoryId: 'c_home_sub' }));
  s.budgets = [
    b({ id: 'b1', categoryId: 'c_home', amount: 5_000_000 }),             // 3.5M spent (incl. sub) = 70%, pace > limit
    b({ id: 'b2', categoryId: 'c_health', amount: 5_000_000 }),           // 5.5M (50 USD @110k) -> over
    b({ id: 'b3', categoryId: 'c_car', amount: 250_000 }),                // 200k = 80% -> near
    b({ id: 'b4', categoryId: 'c_car', amount: 1, archived: true }),
  ];
  const r = budgetStatus(s, '1405-09', TODAY);
  const by = Object.fromEntries(r.rows.map((x) => [x.categoryId, x]));
  assert.equal(r.rows.length, 3);
  assert.equal(by.c_home.spent, 3_500_000);
  assert.equal(by.c_home.level, 'ok');
  assert.equal(by.c_home.paceOver, true);
  assert.equal(by.c_health.level, 'over');
  assert.equal(by.c_health.remaining, -500_000);
  assert.equal(by.c_car.level, 'near');
  assert.equal(r.rows[0].categoryId, 'c_health');                      // worst first
  assert.equal(r.total.limit, 10_250_000);
  assert.equal(r.total.spent, 9_200_000);
  assert.equal(r.unbudgeted, 0);
  assert.equal(r.alerts.length, 3);
  // A past month: no pace projection.
  const past = budgetStatus(s, '1405-08', TODAY);
  assert.ok(past.rows.every((x) => x.spent === 0 && !x.paceOver));
});

test('goalProgress: networth toman, savings in USD behind schedule, liquidity floor, missing rate', () => {
  const s = sample();
  const nw = netWorth(s, TODAY).toman;
  const g1 = b({ id: 'g1', name: 'هدف', type: 'networth', currency: 'IRT', target: nw * 2, startDate: '2026-10-01', targetDate: '2028-10-01' });
  const p1 = goalProgress(s, g1, TODAY);
  assert.equal(p1.current, nw);
  assert.equal(p1.ratio, 0.5);
  assert.ok(p1.perMonth > 0 && p1.monthsLeft > 20);
  assert.ok(p1.history.length >= 2 && p1.history.at(-1).value === nw);

  const g2 = b({ id: 'g2', name: 'دلار', type: 'savings', currency: 'USD', target: 200_000, accountIds: ['a_usd'], startDate: '2026-10-01', targetDate: '2027-10-01' });
  const p2 = goalProgress(s, g2, TODAY);
  assert.equal(p2.current, 95_000);                                     // 950.00 USD
  assert.equal(p2.startValue, 100_000);
  assert.equal(p2.status, 'behind');

  const g3 = b({ id: 'g3', name: 'کف', type: 'liquidity', currency: 'IRT', target: 10_000_000, startDate: '2026-10-01' });
  assert.equal(goalProgress(s, g3, TODAY).status, 'done');
  assert.equal(goalProgress(s, { ...g3, target: 10_000_000_000 }, TODAY).status, 'below-floor');

  const g4 = { ...g1, targetDate: undefined, target: nw + 1 };
  assert.equal(goalProgress(s, g4, TODAY).status, 'open');
  assert.equal(goalProgress(s, { ...g1, target: 1 }, TODAY).status, 'done');

  const noRate = { ...s, rates: s.rates.filter((r) => r.currency !== 'USD') };
  assert.equal(goalValue(noRate, g2, TODAY), null);
  assert.equal(goalProgress(noRate, g2, TODAY).status, 'no-rate');
});

test('dueReminders: open dues + receivable/payable accounts, levels, done skipped, totals', () => {
  const s = sample();
  s.dues = [
    b({ id: 'd1', title: 'چک نمونه', kind: 'cheque', direction: 'out', amount: 1_000_000, currency: 'IRT', date: '2026-12-03' }),
    b({ id: 'd2', title: 'قسط نمونه', kind: 'installment', direction: 'out', amount: 2_000_000, currency: 'IRT', date: '2026-12-04' }),
    b({ id: 'd3', title: 'چک دریافتی', kind: 'cheque', direction: 'in', amount: 3_000_000, currency: 'IRT', date: '2026-12-06' }),
    b({ id: 'd4', title: 'پرداخت‌شده', kind: 'bill', direction: 'out', amount: 9, currency: 'IRT', date: '2026-12-05', doneAt: '2026-12-04T09:00:00Z' }),
    b({ id: 'd5', title: 'دور', kind: 'other', direction: 'in', amount: 9, currency: 'IRT', date: '2027-12-01' }),
    b({ id: 'd6', title: 'دلاری', kind: 'other', direction: 'in', amount: 10_000, currency: 'USD', date: '2026-12-25' }),
  ];
  const r = dueReminders(s, TODAY);
  assert.deepEqual(r.items.map((i) => i.id), ['d1', 'd2', 'd3', 'a_recv', 'd6', 'a_pay']);
  assert.deepEqual(r.items.slice(0, 3).map((i) => i.level), ['overdue', 'today', 'soon']);
  const recv = r.items.find((i) => i.id === 'a_recv'), pay = r.items.find((i) => i.id === 'a_pay');
  assert.equal(recv.direction, 'in'); assert.equal(recv.toman, 5_000_000); assert.equal(recv.src, 'account');
  assert.equal(pay.direction, 'out'); assert.equal(pay.toman, 2_000_000);
  assert.equal(r.items.find((i) => i.id === 'd6').toman, 11_000_000);  // 100 USD @110k
  assert.equal(r.urgent.length, 3);
  assert.equal(r.totals.overdueOut, 1_000_000);
  assert.equal(r.totals.in30, 3_000_000 + 5_000_000 + 11_000_000);
  assert.equal(r.totals.out30, 3_000_000);                              // payable due in 37 days is outside 30
});

test('installmentSeries and Jalali month stepping (end-of-month clamp)', () => {
  // 31 Shahrivar 1405 -> 30 Mehr (Mehr has 30 days)
  assert.equal(addJalaliMonths('2026-09-22', 1), '2026-10-22');
  const series = installmentSeries({ title: 'وام', kind: 'installment', direction: 'out', amount: 100, currency: 'IRT', date: '2026-12-04' }, 12);
  assert.equal(series.length, 12);
  assert.equal(series[0].date, '2026-12-04');
  assert.equal(series[1].date, '2027-01-03');                           // 13 Dey 1405
  assert.equal(series[11].of, 12);
  assert.ok(series.every((x) => x.groupId === series[0].groupId));
  assert.match(series[2].title, /قسط 3 از 12/);
  assert.equal(installmentSeries({ title: 'x', date: '2026-12-04' }, 1).length, 1);
});

test('store: planning kinds are validated, encrypted, hard-deleted, and in snapshot', async () => {
  const s = createStore({ backend: createMemoryBackend(), iterations: 1000, now: () => new Date('2026-12-04T10:00:00Z') });
  await s.setupPin('123456');
  const exp = s.list('categories').find((c) => c.type === 'expense');
  const inc = s.list('categories').find((c) => c.type === 'income');
  await assert.rejects(s.put('budgets', { categoryId: inc.id, amount: 10 }), (e) => e instanceof ValidationError && e.field === 'categoryId');
  await assert.rejects(s.put('budgets', { categoryId: exp.id, amount: 0 }), (e) => e.field === 'amount');
  const bud = await s.put('budgets', { categoryId: exp.id, amount: 5_000_000 });
  await assert.rejects(s.put('budgets', { categoryId: exp.id, amount: 1 }), /ثبت شده/);
  await s.put('budgets', { id: bud.id, amount: 6_000_000 });            // editing itself is fine
  await assert.rejects(s.put('goals', { name: 'x', type: 'savings', currency: 'IRT', target: 1, startDate: '2026-12-04' }), (e) => e.field === 'accountIds');
  await s.put('goals', { name: 'خالص دارایی', type: 'networth', currency: 'USD', target: 100_000_00, startDate: '2026-12-04', targetDate: '2030-03-20' });
  const due = await s.put('dues', { title: 'چک', kind: 'cheque', direction: 'out', amount: 1_000, date: '2026-12-10' });
  assert.equal(due.currency, 'IRT');
  assert.equal(s.snapshot().budgets.length, 1);
  assert.equal(s.snapshot().goals.length, 1);
  await s.remove('dues', due.id);
  assert.equal(s.snapshot().dues.length, 0);
  assert.equal(validatePlan('dues', { title: 'x', kind: 'cheque', direction: 'up', amount: 1, currency: 'IRT', date: '2026-12-10' }, { has: () => true, currencyKnown: () => true })[0], 'direction');
});
