import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sample } from '../fixtures/sample.js';
import { rateAt, latestRates } from '../../src/core/rates.js';
import * as L from '../../src/core/ledger.js';

const D = '2026-12-04';

test('rateAt: before / estimated / missing / IRT', () => {
  const s = sample();
  assert.deepEqual(rateAt(s.rates, 'USD', '2026-11-19'), { rate: 100_000, status: 'ok', date: '2026-10-01' });
  assert.deepEqual(rateAt(s.rates, 'USD', '2026-11-20'), { rate: 110_000, status: 'ok', date: '2026-11-20' });
  assert.deepEqual(rateAt(s.rates, 'USD', '2026-09-01'), { rate: 100_000, status: 'estimated', date: '2026-10-01' });
  assert.equal(rateAt(s.rates, 'EUR', D).status, 'missing');
  assert.equal(rateAt(s.rates, 'IRT', D).rate, 1);
  assert.equal(latestRates(s.rates).USD.tomanPerUnit, 110_000);
});

test('accountBalance: valuations + posted tx, planned ignored', () => {
  const s = sample();
  assert.equal(L.accountBalance(s, 'a_cash', D), 800_000);
  assert.equal(L.accountBalance(s, 'a_bank', D), 64_000_000);           // 50M +20M -3M -5M +2M (planned t7 ignored)
  assert.equal(L.accountBalance(s, 'a_bank', '2026-11-25'), 70_000_000);
  assert.equal(L.accountBalance(s, 'a_usd', D), 95_000);                // 1000.00 - 50.00 USD
  assert.equal(L.accountBalance(s, 'a_recv', D), 5_000_000);
  assert.equal(L.accountBalance(s, 'a_pay', D), -2_000_000);
  assert.equal(L.accountBalance(s, 'a_bank', '2026-09-01'), 0);          // before any valuation
});

test('accountBalance: mid-month valuation resets the base', () => {
  const s = sample();
  assert.equal(L.accountBalance(s, 'a_prop', '2026-11-14'), 5_000_000_000);
  assert.equal(L.accountBalance(s, 'a_prop', '2026-11-15'), 5_500_000_000);
  // a valuation on a bank account (reconciliation) overrides earlier tx; only later tx apply
  s.valuations.push({ id: 'vx', accountId: 'a_bank', date: '2026-11-30', amount: 60_000_000 });
  assert.equal(L.accountBalance(s, 'a_bank', D), 60_000_000 - 5_000_000 + 2_000_000);
});

test('multi-currency transfer: USD -> IRT with different amounts', () => {
  const s = sample();
  s.transactions.push({ id: 'tx', type: 'transfer', status: 'posted', date: '2026-12-04', accountId: 'a_usd', amount: 10_000, toAccountId: 'a_bank', toAmount: 11_500_000 });
  assert.equal(L.accountBalance(s, 'a_usd', D), 85_000);
  assert.equal(L.accountBalance(s, 'a_bank', D), 75_500_000);
});

test('accountValueToman and currency conversion', () => {
  const s = sample();
  assert.deepEqual(L.accountValueToman(s, 'a_usd', D), { toman: 104_500_000, rateStatus: 'ok', units: 95_000 });
  assert.equal(L.accountValueToman(s, 'a_gold', D).toman, 100_000_000);
  s.accounts.push({ id: 'a_eur', name: 'یورو', kind: 'fx', currency: 'EUR' });
  s.valuations.push({ id: 've', accountId: 'a_eur', date: '2026-10-01', amount: 10_000 });
  assert.deepEqual(L.accountValueToman(s, 'a_eur', D), { toman: 0, rateStatus: 'missing', units: 10_000 });
});

test('netWorth with negative payable, liquid, byKind, USD', () => {
  const nw = L.netWorth(sample(), D);
  assert.equal(nw.assets, 5_774_300_000);
  assert.equal(nw.liabilities, 2_000_000);
  assert.equal(nw.toman, 5_772_300_000);
  assert.equal(nw.liquid, 169_300_000);
  assert.equal(nw.usd, 5_247_545);                // 52,475.45 USD (cents) at 110,000
  assert.equal(nw.byKind.payable, -2_000_000);
  assert.equal(nw.byKind.property, 5_500_000_000);
  assert.deepEqual(nw.missing, []);
});

test('netWorth: missing rate is excluded and reported; archived excluded', () => {
  const s = sample();
  s.rates = s.rates.filter((r) => r.currency !== 'GOLD18');
  s.accounts.find((a) => a.id === 'a_prop').archived = true;
  const nw = L.netWorth(s, D);
  assert.deepEqual(nw.missing, ['GOLD18']);
  assert.equal(nw.toman, 5_772_300_000 - 100_000_000 - 5_500_000_000);
});

test('netWorth: liquid override on account', () => {
  const s = sample();
  s.accounts.find((a) => a.id === 'a_gold').liquid = true;
  assert.equal(L.netWorth(s, D).liquid, 269_300_000);
});

test('netWorthTrend: Jalali month ends, oldest first', () => {
  const tr = L.netWorthTrend(sample(), '1405-09', 3);
  assert.deepEqual(tr.map((p) => p.monthKey), ['1405-07', '1405-08', '1405-09']);
  assert.deepEqual(tr.map((p) => p.date), ['2026-10-22', '2026-11-21', '2026-12-21']);
  // end of Aban (2026-11-21): cash 1M, bank 50M, usd 1000*110k, gold 100M, property 5.5B
  assert.equal(tr[1].toman, 1_000_000 + 50_000_000 + 110_000_000 + 100_000_000 + 5_500_000_000);
  assert.equal(tr[0].toman, 1_000_000 + 50_000_000 + 100_000_000 + 100_000_000 + 5_000_000_000);
});

test('liquidity', () => {
  const lq = L.liquidity(sample(), D);
  assert.equal(lq.liquidToman, 169_300_000);
  assert.deepEqual(lq.accounts.map((a) => a.accountId).sort(), ['a_bank', 'a_cash', 'a_usd']);
});

test('forecast: planned, due receivable, payable outside window, recurring', () => {
  const s = sample();
  let f = L.forecast(s, D, 30);
  assert.equal(f.end, '2027-01-03');
  assert.deepEqual(f.items.map((i) => [i.kind, i.date, i.sign, i.toman]), [
    ['planned', '2026-12-15', -1, 4_000_000],
    ['due', '2026-12-20', 1, 5_000_000],
  ]);
  assert.equal(f.projectedLiquid, 169_300_000 - 4_000_000 + 5_000_000);

  f = L.forecast(s, D, 40);                                    // payable due 2027-01-10 enters
  assert.equal(f.items.at(-1).kind, 'due');
  assert.equal(f.items.at(-1).sign, -1);
  assert.equal(f.items.at(-1).toman, 2_000_000);

  s.recurring.push({ id: 'rc', dayOfMonth: 1, startMonth: '1405-09', mode: 'auto', lastMonth: '1405-09',
    template: { type: 'expense', accountId: 'a_bank', amount: 1_500_000, categoryId: 'c_home' } });
  f = L.forecast(s, D, 30);                                    // 1 Dey 1405 = 2026-12-22
  const r = f.items.find((i) => i.kind === 'recurring');
  assert.deepEqual([r.date, r.sign, r.toman, r.label], ['2026-12-22', -1, 1_500_000, 'خانه و خانواده']);
});

test('forecast: overdue planned flagged; transfer between liquid accounts has no effect', () => {
  const s = sample();
  s.transactions.push({ id: 'old', type: 'expense', status: 'planned', date: '2026-11-30', accountId: 'a_cash', amount: 100_000, categoryId: 'c_car' });
  s.transactions.push({ id: 'mv', type: 'transfer', status: 'planned', date: '2026-12-10', accountId: 'a_bank', amount: 1_000, toAccountId: 'a_cash', toAmount: 1_000 });
  const f = L.forecast(s, D, 30);
  assert.equal(f.items[0].overdue, true);
  assert.ok(!f.items.some((i) => i.refId === 'mv'));
});

test('forecast: dues (cheques/installments) in, out, done and foreign currency', () => {
  const s = sample();
  s.dues = [
    { id: 'd1', title: 'چک نمونه', kind: 'cheque', direction: 'out', amount: 3_000_000, date: '2026-12-10' },
    { id: 'd2', title: 'قسط دریافتی', kind: 'installment', direction: 'in', amount: 1_000, currency: 'USD', date: '2026-12-12' }, // 10.00 USD
    { id: 'd3', title: 'پرداخت‌شده', direction: 'out', amount: 9_000_000, date: '2026-12-11', doneAt: '2026-12-01T00:00:00Z' },
    { id: 'd4', title: 'دور', direction: 'out', amount: 9_000_000, date: '2027-03-01' },
  ];
  const f = L.forecast(s, D, 30);
  const dues = f.items.filter((i) => i.src === 'dues');
  assert.deepEqual(dues.map((i) => [i.dueId, i.sign, i.toman]), [['d1', -1, 3_000_000], ['d2', 1, 1_100_000]]);
  assert.equal(f.projectedLiquid, 169_300_000 - 4_000_000 + 5_000_000 - 3_000_000 + 1_100_000);
});
