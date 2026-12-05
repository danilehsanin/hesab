import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sample } from '../fixtures/sample.js';
import { annualReport, realEstateYear, yearsWithData } from '../../src/report/annual.js';
import { netWorth } from '../../src/core/ledger.js';

const b = (o) => ({ createdAt: 'x', updatedAt: 'x', ...o });

test('annualReport 1405 (partial, as of today): totals, net worth change, months', () => {
  const s = sample();
  const r = annualReport(s, 1405, '2026-12-04');
  assert.equal(r.range.start, '2026-03-21');
  assert.equal(r.asOf, '2026-12-04');
  assert.equal(r.partial, true);
  assert.equal(r.incomeToman, 20_000_000);
  assert.equal(r.expenseToman, 8_700_000);
  assert.equal(r.savingsRate, 11_300_000 / 20_000_000);
  assert.deepEqual(r.bySource.map((x) => [x.sourceId, x.toman, x.share]), [['src_a', 20_000_000, 1]]);
  assert.equal(r.byCategory[0].categoryId, 'c_health');
  assert.equal(r.months.length, 9);                                     // Farvardin..Azar
  assert.equal(r.netWorth.start, 0);                                     // no data before the year
  assert.equal(r.netWorth.end, netWorth(s, '2026-12-04').toman);
  assert.equal(r.netWorth.changePct, null);
  assert.equal(r.netWorth.usdEnd, netWorth(s, '2026-12-04').usd);
  assert.equal(r.months.at(-1).netWorth, r.netWorth.end);
});

test('annualReport for a past year spans 12 months; usd growth', () => {
  const s = sample();
  s.valuations.push(b({ id: 'old', accountId: 'a_bank', date: '2025-01-01', amount: 10_000_000 }));
  s.rates.push(b({ id: 'old_r', currency: 'USD', date: '2025-01-01', tomanPerUnit: 50_000 }));
  const r = annualReport(s, 1404, '2026-12-04');
  assert.equal(r.partial, false);
  assert.equal(r.months.length, 12);
  assert.equal(r.netWorth.start, 10_000_000);
  assert.equal(r.netWorth.usdStart, 20_000);                             // 200.00 USD
  assert.deepEqual(yearsWithData(s, '2026-12-04'), [1405, 1403]);
});

test('realEstateYear: my gain net of contributions and distributions', () => {
  const s = sample();
  s.reProjects = [b({ id: 'pr', name: 'پروژه', status: 'building', currency: 'IRT', partners: [] })];
  s.reUnits = [b({ id: 'u', projectId: 'pr', name: 'واحد', status: 'unsold', estValue: 0 })];
  s.reEntries = [
    b({ id: 'e1', projectId: 'pr', date: '2026-01-01', type: 'contribution', amount: 1_000 }),
    b({ id: 'e2', projectId: 'pr', date: '2026-01-02', type: 'purchase', amount: 1_000 }),
    b({ id: 'e3', projectId: 'pr', date: '2026-06-01', type: 'contribution', amount: 500 }),
    b({ id: 'e4', projectId: 'pr', date: '2026-06-02', type: 'cost', amount: 500 }),
  ];
  // Before the period: equity = 1000 cash−1000 purchase + unit 0 = 0. Raise the unit value to 2,000 for "now".
  const s2 = { ...s, reUnits: [{ ...s.reUnits[0], estValue: 2_000 }] };
  const rows = realEstateYear(s2, '2026-03-20', '2026-12-04');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].contributed, 500);
  assert.equal(rows[0].endEquity, 2_000);
  assert.equal(rows[0].gain, rows[0].endEquity - rows[0].startEquity - 500);
});
