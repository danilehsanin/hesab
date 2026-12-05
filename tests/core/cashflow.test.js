import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectCashflow, cashFloor } from '../../src/core/cashflow.js';
import { occurrences } from '../../src/core/recurring.js';

const FROM = '2026-12-05';
const b = (o) => ({ createdAt: 'x', updatedAt: 'x', ...o });
const base = () => ({
  currencies: [], sources: [], people: [], categories: [b({ id: 'c1', name: 'خانه', type: 'expense' })],
  accounts: [b({ id: 'bank', name: 'بانک', kind: 'bank', currency: 'IRT' }), b({ id: 'home', name: 'ملک', kind: 'property', currency: 'IRT' })],
  valuations: [b({ id: 'v1', accountId: 'bank', date: '2026-11-01', amount: 10_000_000 })],
  rates: [], transactions: [], recurring: [], settings: {}, goals: [], dues: [], cfItems: [],
});

test('12 months, recurring + planned + expected items; month rows add up; scenarios differ', () => {
  const s = base();
  s.recurring = [b({ id: 'r1', template: { type: 'expense', accountId: 'bank', amount: 3_000_000, categoryId: 'c1' }, dayOfMonth: 20, startMonth: '1405-09', mode: 'auto' })];
  s.transactions = [
    b({ id: 'p1', type: 'income', status: 'planned', date: '2026-12-20', accountId: 'bank', amount: 5_000_000 }),
    b({ id: 'p0', type: 'expense', status: 'planned', date: '2026-12-01', accountId: 'bank', amount: 1_000_000, categoryId: 'c1' }), // overdue
  ];
  s.cfItems = [
    b({ id: 'c_sale', title: 'فروش واحد', date: '2027-02-01', direction: 'in', amount: 100_000_000, currency: 'IRT', kind: 'sale', probBp: 5000 }),
    b({ id: 'c_cost', title: 'هزینه‌ی پروژه', date: '2027-01-01', direction: 'out', amount: 20_000_000, currency: 'IRT', kind: 'cost' }),
    b({ id: 'c_done', title: 'انجام‌شده', date: '2027-01-05', direction: 'out', amount: 777, currency: 'IRT', kind: 'cost', doneAt: 'x' }),
  ];
  const p = projectCashflow(s, FROM, { floor: 0 });
  assert.equal(p.months.length, 12);
  assert.equal(p.months[0].monthKey, '1405-09');
  assert.equal(p.months[11].monthKey, '1406-08');
  assert.equal(p.startLiquid, 10_000_000);
  const n = occurrences(s.recurring[0], FROM, p.end).length;
  assert.ok(n >= 11);
  assert.equal(p.endExpected, 10_000_000 + 5_000_000 - 1_000_000 - 3_000_000 * n - 20_000_000 + 50_000_000);
  assert.equal(p.endConservative, 10_000_000 + 5_000_000 - 1_000_000 - 3_000_000 * n - 20_000_000);
  const net = p.months.reduce((x, m) => x + m.inflow - m.outflow, 0);
  assert.equal(net, p.endExpected - p.startLiquid);
  assert.equal(p.months[0].by.planned.out, 1_000_000);               // overdue planned lands on day 0
  assert.equal(p.months[0].open, 10_000_000);
  assert.equal(p.months[1].open, p.months[0].close);
  assert.ok(p.months.every((m) => m.close === m.open + m.inflow - m.outflow));
  // cash dips below zero when the project cost is paid: first shortfall is on/after 2027-01-01
  assert.ok(p.firstShortfall && p.firstShortfall.amount > 0);
  assert.equal(p.firstShortfall.scenario, 'expected');
  assert.ok(p.months.some((m) => m.below));
  assert.ok(p.minExpected.amount < 0 && p.minConservative.amount <= p.minExpected.amount);
});

test('conservative-only shortfall: expected fine, cautious case dips below zero', () => {
  const s = base();
  s.cfItems = [
    b({ id: 'a', title: 'دریافت احتمالی', date: '2026-12-10', direction: 'in', amount: 20_000_000, currency: 'IRT', kind: 'sale', probBp: 9000 }),
    b({ id: 'b', title: 'پرداخت قطعی', date: '2026-12-15', direction: 'out', amount: 25_000_000, currency: 'IRT', kind: 'cost' }),
  ];
  const p = projectCashflow(s, FROM, { floor: 0 });
  assert.equal(p.endExpected, 10_000_000 + 18_000_000 - 25_000_000);
  assert.equal(p.firstShortfall.scenario, 'conservative');
  assert.equal(p.firstShortfall.date, '2026-12-15');
  assert.equal(p.firstShortfall.amount, 15_000_000);
});

test('floor: warns when cash falls under the floor even if still positive; none when safe', () => {
  const s = base();
  s.transactions = [b({ id: 'x', type: 'expense', status: 'planned', date: '2026-12-10', accountId: 'bank', amount: 4_000_000, categoryId: 'c1' })];
  const w = projectCashflow(s, FROM, { floor: 7_000_000 }).firstShortfall;
  assert.equal(w.amount, 1_000_000);
  assert.equal(w.date, '2026-12-10');
  assert.equal(projectCashflow(s, FROM, { floor: 5_000_000 }).firstShortfall, null);
});

test('cashFloor derivation', () => {
  const s = base();
  assert.equal(cashFloor(s, {}), 0);
  s.goals = [b({ id: 'g', type: 'liquidity', currency: 'IRT', target: 8_000_000, name: 'کف', startDate: '2026-01-01' })];
  assert.equal(cashFloor(s, {}), 8_000_000);
  assert.equal(cashFloor(s, { cashFloor: 3_000_000 }), 3_000_000);
});

test('foreign-currency expected item converts at today rate; items outside the window are ignored', () => {
  const s = base();
  s.rates = [b({ id: 'r', currency: 'USD', date: '2026-12-01', tomanPerUnit: 100_000 })];
  s.cfItems = [
    b({ id: 'u', title: 'دلاری', date: '2027-01-10', direction: 'in', amount: 100_000, currency: 'USD', kind: 'sale' }),   // 1,000 USD
    b({ id: 'f', title: 'دور', date: '2030-01-01', direction: 'in', amount: 1_000, currency: 'IRT', kind: 'sale' }),
  ];
  const p = projectCashflow(s, FROM, { floor: 0 });
  assert.equal(p.endExpected, 10_000_000 + 100_000_000);
  assert.equal(p.items.length, 1);
});
