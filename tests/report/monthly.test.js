import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sample } from '../fixtures/sample.js';
import { monthlyReport, monthlyHistory, monthsWithData } from '../../src/report/monthly.js';
import { toCsv, csvCell, CSV_HEADER } from '../../src/report/csv.js';
import { monthKeyOf } from '../../src/core/jalali.js';

const b = (o) => ({ createdAt: 'x', updatedAt: 'x', ...o });

test('monthlyReport on shared sample: posted only, transfers excluded, USD at tx-date rate', () => {
  const r = monthlyReport(sample(), '1405-09');
  assert.equal(r.incomeToman, 20_000_000);
  // 3,000,000 home + 200,000 car + 50 USD * 110,000 (rate of 2026-11-20) ; planned rent excluded
  assert.equal(r.expenseToman, 8_700_000);
  assert.equal(r.net, 11_300_000);
  assert.equal(r.savingsRate, 11_300_000 / 20_000_000);
  assert.deepEqual(r.bySource.map((x) => [x.sourceId, x.toman]), [['src_a', 20_000_000]]);
  assert.deepEqual(r.byCategory.map((x) => [x.categoryId, x.toman]), [['c_health', 5_500_000], ['c_home', 3_000_000], ['c_car', 200_000]]);
  const shares = r.byCategory.reduce((s, x) => s + x.share, 0);
  assert.ok(Math.abs(shares - 1) < 1e-9);
  assert.equal(r.prev.monthKey, '1405-08');
  assert.equal(r.prev.incomeToman, 0);
  assert.equal(r.prev.savingsRate, null);
  assert.equal(r.delta.expense, 8_700_000);
  assert.equal(r.delta.expensePct, null);
  assert.deepEqual(r.missingCurrencies, []);
  assert.equal(r.txCount, 4);
});

test('savingsRate is null with zero income; negative when spending exceeds income', () => {
  const s = sample();
  s.transactions = s.transactions.filter((t) => t.type !== 'income');
  assert.equal(monthlyReport(s, '1405-09').savingsRate, null);
  s.transactions.push(b({ id: 'i', type: 'income', status: 'posted', date: '2026-12-05', accountId: 'a_bank', amount: 4_350_000 }));
  const r = monthlyReport(s, '1405-09');
  assert.equal(r.savingsRate, (4_350_000 - 8_700_000) / 4_350_000);
  assert.equal(r.bySource[0].sourceId, null);
  assert.equal(r.bySource[0].name, 'بدون منبع');
});

test('comparison with previous month, per source and per category', () => {
  const s = sample();
  s.transactions.push(
    b({ id: 'p1', type: 'income', status: 'posted', date: '2026-11-10', accountId: 'a_bank', amount: 10_000_000, sourceId: 'src_a' }),
    b({ id: 'p2', type: 'income', status: 'posted', date: '2026-11-11', accountId: 'a_bank', amount: 5_000_000, sourceId: 'src_b' }),
    b({ id: 'p3', type: 'expense', status: 'posted', date: '2026-11-21', accountId: 'a_bank', amount: 6_000_000, categoryId: 'c_home' }), // last day of Aban
  );
  const r = monthlyReport(s, '1405-09');
  assert.equal(r.prev.incomeToman, 15_000_000);
  assert.equal(r.prev.expenseToman, 6_000_000);
  assert.equal(r.prev.savingsRate, 0.6);
  assert.equal(r.delta.income, 5_000_000);
  assert.equal(r.delta.expense, 2_700_000);
  assert.equal(r.delta.expensePct, 2_700_000 / 6_000_000);
  const b2 = Object.fromEntries(r.bySource.map((x) => [x.sourceId, x]));
  assert.equal(b2.src_a.toman, 20_000_000); assert.equal(b2.src_a.prevToman, 10_000_000);
  assert.equal(b2.src_b.toman, 0); assert.equal(b2.src_b.prevToman, 5_000_000);
  assert.equal(r.byCategory.find((x) => x.categoryId === 'c_home').prevToman, 6_000_000);
});

test('missing rate excludes the tx and reports the currency; estimated rate is used and counted', () => {
  const s = sample();
  s.accounts.push(b({ id: 'a_eur', name: 'یورو', kind: 'fx', currency: 'EUR' }));
  s.transactions.push(b({ id: 'e1', type: 'expense', status: 'posted', date: '2026-12-04', accountId: 'a_eur', amount: 1_000, categoryId: 'c_home' }));
  let r = monthlyReport(s, '1405-09');
  assert.deepEqual(r.missingCurrencies, ['EUR']);
  assert.equal(r.expenseToman, 8_700_000);
  // a rate dated after the tx only -> estimated, still converted
  s.rates.push(b({ id: 're', currency: 'EUR', date: '2026-12-10', tomanPerUnit: 120_000 }));
  r = monthlyReport(s, '1405-09');
  assert.deepEqual(r.missingCurrencies, []);
  assert.equal(r.estimatedCount, 1);
  assert.equal(r.expenseToman, 8_700_000 + 1_200_000);
});

test('gold and custom currency convert by scale; subcategories roll up to parent', () => {
  const s = sample();
  s.currencies = [{ code: 'XAU_OZ', name: 'اونس', short: 'oz', scale: 2 }];
  s.rates.push(b({ id: 'rx', currency: 'XAU_OZ', date: '2026-01-01', tomanPerUnit: 300_000_000 }));
  s.accounts.push(b({ id: 'a_oz', name: 'اونس', kind: 'gold', currency: 'XAU_OZ' }));
  s.categories.push(b({ id: 'c_home_rent', name: 'اجاره', type: 'expense', parentId: 'c_home' }));
  s.transactions.push(
    b({ id: 'g1', type: 'expense', status: 'posted', date: '2026-12-06', accountId: 'a_gold', amount: 500, categoryId: 'c_home_rent' }), // 0.5 g * 10M
    b({ id: 'g2', type: 'expense', status: 'posted', date: '2026-12-06', accountId: 'a_oz', amount: 10, categoryId: 'c_car' }),       // 0.10 oz * 300M
  );
  const r = monthlyReport(s, '1405-09');
  const c = Object.fromEntries(r.byCategory.map((x) => [x.categoryId, x.toman]));
  assert.equal(c.c_home, 3_000_000 + 5_000_000);
  assert.equal(c.c_car, 200_000 + 30_000_000);
  assert.equal(c.c_home_rent, undefined);
});

test('month boundaries follow the Jalali calendar', () => {
  const s = sample();
  s.transactions = [
    b({ id: 'x1', type: 'expense', status: 'posted', date: '2026-11-21', accountId: 'a_bank', amount: 1, categoryId: 'c_home' }), // 30 Aban
    b({ id: 'x2', type: 'expense', status: 'posted', date: '2026-11-22', accountId: 'a_bank', amount: 10, categoryId: 'c_home' }), // 1 Azar
    b({ id: 'x3', type: 'expense', status: 'posted', date: '2026-12-21', accountId: 'a_bank', amount: 100, categoryId: 'c_home' }), // 30 Azar
    b({ id: 'x4', type: 'expense', status: 'posted', date: '2026-12-22', accountId: 'a_bank', amount: 1000, categoryId: 'c_home' }), // 1 Dey
  ];
  assert.equal(monthlyReport(s, '1405-09').expenseToman, 110);
  assert.equal(monthlyReport(s, '1405-08').expenseToman, 1);
  assert.equal(monthlyReport(s, '1405-10').expenseToman, 1000);
});

test('monthlyHistory returns oldest-first series; monthsWithData newest first', () => {
  const h = monthlyHistory(sample(), '1405-09', 3);
  assert.deepEqual(h.map((x) => x.monthKey), ['1405-07', '1405-08', '1405-09']);
  assert.equal(h[2].expenseToman, 8_700_000);
  assert.equal(h[0].incomeToman, 0);
  assert.deepEqual(monthsWithData(sample(), monthKeyOf), ['1405-09']);
});

test('CSV: BOM, header, posted rows only, toman column, escaping and formula guard', () => {
  const s = sample();
  s.transactions.find((t) => t.id === 't2').note = 'خرید "ماهانه", ۲ قلم';
  s.transactions.find((t) => t.id === 't3').note = '=HYPERLINK("x")';
  const csv = toCsv(s, { monthKey: '1405-09' });
  assert.equal(csv.charCodeAt(0), 0xfeff);
  const lines = csv.slice(1).trimEnd().split('\r\n');
  assert.equal(lines[0], CSV_HEADER.join(','));
  assert.equal(lines.length, 1 + 6); // 6 posted (incl. 2 transfers), planned excluded
  assert.ok(lines[1].startsWith('1405/09/04,2026-11-25,درآمد,20000000,IRT,20000000,بانک نمونه,,برداشت از شرکت,شرکت نمونه الف'));
  assert.ok(lines.some((l) => l.includes('"خرید ""ماهانه"", ۲ قلم"')));
  assert.ok(lines.some((l) => l.includes(`"'=HYPERLINK(""x"")"`)));
  const usd = lines.find((l) => l.includes(',USD,'));
  assert.ok(usd.includes(',50,USD,5500000,دلار نقد,,درمان'));
  const transfer = lines.find((l) => l.includes('انتقال') && l.includes('طلب از شخص نمونه'));
  assert.ok(transfer);
  assert.equal(csvCell(-5), '-5'); // numbers are not formula-guarded
});
