import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectSummary, brokerageSummary, portfolio, commissionIncome, migrateDealsV2, splitByShare, validateRe } from '../../src/core/realestate.js';
import { migrate } from '../../src/core/migrations.js';
import { SCHEMA_VERSION } from '../../src/core/contracts.js';
import { brokerageYear, soldDealsYear } from '../../src/report/annual.js';

const t = '2026-01-01T00:00:00.000Z';
const base = { createdAt: t, updatedAt: t };
const self = { id: 'me', name: 'خودم', self: true, shareBp: 5000 };
const oth = { id: 'ot', name: 'شریک نمونه', shareBp: 5000 };

// Own-capital deal: one land, bought 2000 on 2026-01-01, tax 100, sold 2600 on 2026-07-02 (182 days), split 50/50.
const capital = (over = {}) => ({
  reProjects: [{ id: 'd1', name: 'زمین نمونه', dealType: 'capital', status: 'sold', currency: 'IRT', salePrice: 2600, saleDate: '2026-07-02', partners: [self, oth], ...base, ...over }],
  reUnits: [],
  reEntries: [
    { id: 'a', projectId: 'd1', type: 'purchase', date: '2026-01-01', amount: 2000, ...base },
    { id: 'b', projectId: 'd1', type: 'cost', costCategory: 'tax', date: '2026-02-01', amount: 100, ...base },
    { id: 'c', projectId: 'd1', type: 'contribution', partnerId: 'me', date: '2026-01-01', amount: 1000, ...base },
    { id: 'd', projectId: 'd1', type: 'contribution', partnerId: 'ot', date: '2026-01-01', amount: 1050, ...base },
    { id: 'e', projectId: 'd1', type: 'sale', date: '2026-07-02', amount: 2600, ...base },
    { id: 'f', projectId: 'd1', type: 'distribution', partnerId: 'me', date: '2026-07-02', amount: 1300, ...base },
  ],
});

test('capital deal (single property): profit, my share, holding days, annualized, capital tied', () => {
  const s = projectSummary(capital(), 'd1');
  assert.equal(s.dealType, 'capital');
  assert.equal(s.totalCost, 2100);
  assert.equal(s.realizedProfit, 500);
  assert.equal(s.projectedProfit, 500);
  assert.equal(s.myProfit, 250);
  assert.equal(s.days, 182);
  assert.ok(Math.abs(s.roi - 500 / 2100) < 1e-9);
  assert.ok(s.annualized > s.roi);                       // 182 days -> annualized above the period return
  assert.equal(s.me.profitShare, 250);
  assert.equal(s.myCapitalTied, 0);                      // sold and fully paid
  assert.equal(s.done, true);
});

test('capital deal not yet sold: estValue gives forecast profit, capital tied = my contribution − my withdrawals', () => {
  const f = capital({ status: 'listed', salePrice: undefined, saleDate: undefined, estValue: 2500 });
  f.reEntries = f.reEntries.filter((e) => e.type !== 'sale' && e.type !== 'distribution');
  const s = projectSummary(f, 'd1', '2026-06-01');
  assert.equal(s.remainingValue, 2500);
  assert.equal(s.projectedProfit, 400);
  assert.equal(s.myProfit, 200);
  assert.equal(s.myCapitalTied, 1000);
  assert.equal(s.days, 151);                             // 2026-01-01 -> 2026-06-01
  assert.equal(s.myEquity, 1000 + 200);
});

test('sold with price but buyer still owes: buyerOwed counted, capital still tied', () => {
  const f = capital();
  f.reEntries = f.reEntries.filter((e) => e.type !== 'distribution');
  f.reEntries.find((e) => e.type === 'sale').amount = 1600;
  const s = projectSummary(f, 'd1');
  assert.equal(s.buyerOwed, 1000);
  assert.equal(s.projectedProfit, 500);
});

test('brokerage deal: my share of commission, received, outstanding, net; no capital', () => {
  const f = {
    reProjects: [{ id: 'b1', name: 'واسطه‌گری نمونه', dealType: 'brokerage', status: 'contract', currency: 'IRT', commissionTotal: 300, dealValue: 10000,
      partners: [{ ...self, shareBp: 6000 }, { ...oth, shareBp: 4000 }], ...base }],
    reEntries: [
      { id: 'x', projectId: 'b1', type: 'commission', date: '2026-03-10', amount: 100, ...base },
      { id: 'y', projectId: 'b1', type: 'cost', costCategory: 'ad', date: '2026-03-01', amount: 20, ...base },
    ],
  };
  const s = projectSummary(f, 'b1');
  assert.equal(s.dealType, 'brokerage');
  assert.equal(s.myExpected, 180);
  assert.equal(s.received, 100);
  assert.equal(s.outstanding, 80);
  assert.equal(s.net, 80);
  assert.equal(s.myEquity, 0);
  assert.equal(s.myCapitalTied, 0);
  f.reProjects[0].status = 'lead';
  const l = brokerageSummary(f, 'b1');
  assert.equal(l.outstanding, 0); assert.equal(l.forecast, 80);
  f.reProjects[0].status = 'cancelled';
  assert.equal(brokerageSummary(f, 'b1').myProfit, 80);   // only what was actually received minus costs
  f.reProjects[0].status = 'contract';
  f.reProjects[0].partners = [];                          // solo broker: whole commission is mine
  assert.equal(brokerageSummary(f, 'b1').myExpected, 300);
});

test('portfolio totals mix both deal types; commission income per period', () => {
  const f = capital({ status: 'listed', salePrice: undefined, estValue: 2500 });
  f.reEntries = f.reEntries.filter((e) => e.type !== 'sale' && e.type !== 'distribution');
  f.reProjects.push({ id: 'b1', name: 'ب', dealType: 'brokerage', status: 'contract', currency: 'IRT', commissionTotal: 300, partners: [], ...base });
  f.reEntries.push({ id: 'z', projectId: 'b1', type: 'commission', date: '2026-04-01', amount: 120, ...base });
  const { totals } = portfolio(f, '2026-08-01');
  assert.equal(totals.IRT.capitalTied, 1000);
  assert.equal(totals.IRT.commissionReceived, 120);
  assert.equal(totals.IRT.commissionOutstanding, 180);
  const ci = commissionIncome(f, '2026-03-20', '2026-12-31');
  assert.equal(ci.byCurrency.IRT.total, 120);
  assert.equal(ci.deals, 1);
  const by = brokerageYear(f, '2026-03-20', '2026-12-31');
  assert.equal(by.currencies.IRT.received, 120);
  assert.equal(by.currencies.IRT.outstanding, 180);
  assert.equal(Object.values(by.currencies.IRT.byMonth)[0], 120);
});

test('soldDealsYear: sold deal profit, days and annualized in the period', () => {
  const rows = soldDealsYear(capital(), '2026-03-20', '2026-12-31');
  assert.equal(rows.length, 1); assert.equal(rows[0].profit, 250); assert.equal(rows[0].days, 182);
  assert.equal(soldDealsYear(capital(), '2026-07-02', '2026-12-31').length, 0);
});

test('splitByShare: parts add up to the total (remainder to the last)', () => {
  const r = splitByShare(1000, [{ shareBp: 3333 }, { shareBp: 3333 }, { shareBp: 3334 }]);
  assert.equal(r.reduce((a, x) => a + x.amount, 0), 1000);
});

test('validation: commission only on brokerage deals; bad deal type rejected', () => {
  const f = capital(); const get = (k, id) => (f[k] || []).find((x) => x.id === id);
  const ctx = { has: (k, id) => !!get(k, id), currencyKnown: () => true, get };
  assert.deepEqual(validateRe('reEntries', { projectId: 'd1', type: 'commission', date: '2026-01-01', amount: 5 }, ctx)?.[0], 'type');
  assert.equal(validateRe('reProjects', { ...f.reProjects[0], dealType: 'x' }, ctx)?.[0], 'dealType');
  assert.equal(validateRe('reProjects', f.reProjects[0], ctx), null);
});

// ---- migration v1 -> v2 ----
const oldSnap = () => ({
  reProjects: [
    { id: 'p1', name: 'قدیمی ۱', status: 'building', currency: 'IRT', partners: [], accountId: 'acc', location: 'جایی', totalArea: 400, ...base },
    { id: 'p2', name: 'قدیمی ۲', status: 'selling', currency: 'IRT', partners: [{ id: 'me', name: 'خودم', self: true, shareBp: 4000 }, { id: 'ot', name: 'ا', shareBp: 6000 }], ...base },
    { id: 'p3', name: 'قدیمی ۳', status: 'done', currency: 'IRT', partners: [], ...base },
    { id: 'p4', name: 'قدیمی ۴', status: 'land', currency: 'IRT', partners: [], ...base },
  ],
  reUnits: [{ id: 'u1', projectId: 'p1', name: 'واحد ۱', status: 'sold', salePrice: 900, ...base }],
  reEntries: [
    { id: 'e1', projectId: 'p1', type: 'purchase', date: '2026-01-01', amount: 500, ...base },
    { id: 'e2', projectId: 'p1', type: 'sale', unitId: 'u1', date: '2026-05-01', amount: 900, ...base },
  ],
  transactions: [{ id: 't1', amount: 5 }],
});

test('migration v1->v2: projects become capital deals, statuses mapped, solo = me 100%, nothing lost, values unchanged', () => {
  assert.equal(SCHEMA_VERSION, 2);
  const input = oldSnap();
  const before = JSON.stringify(input);
  const out = migrate(input, 1, 2);
  assert.equal(JSON.stringify(input), before);                   // input untouched
  assert.deepEqual(out.reProjects.map((p) => p.status), ['holding', 'listed', 'sold', 'holding']);
  assert.ok(out.reProjects.every((p) => p.dealType === 'capital'));
  assert.equal(out.reProjects[0].legacyStatus, 'building');
  assert.equal(out.reProjects[0].partners[0].self, true);
  assert.equal(out.reProjects[0].partners[0].shareBp, 10000);
  assert.equal(out.reProjects[1].partners.length, 2);            // partners untouched
  assert.deepEqual(out.reEntries, input.reEntries); assert.deepEqual(out.reUnits, input.reUnits); assert.deepEqual(out.transactions, input.transactions);
  assert.equal(out.reProjects[0].location, 'جایی'); assert.equal(out.reProjects[0].accountId, 'acc');
  // equity / profit numbers of old data are the same before and after
  const a = projectSummary(input, 'p1'), b = projectSummary(out, 'p1');
  for (const k of ['totalCost', 'sales', 'projectedProfit', 'equity', 'myEquity', 'myProfit']) assert.equal(b[k], a[k], k);
  const c = projectSummary(input, 'p2'), d = projectSummary(out, 'p2');
  assert.equal(d.myEquity, c.myEquity);
});

test('migration is idempotent and a v2 backup of new deals passes through untouched', () => {
  const once = migrateDealsV2(oldSnap()); const twice = migrateDealsV2(once);
  assert.deepEqual(twice, once);
  const b = { reProjects: [{ id: 'b1', dealType: 'brokerage', status: 'lead', partners: [], currency: 'IRT', name: 'x' }] };
  assert.deepEqual(migrateDealsV2(b).reProjects[0], b.reProjects[0]);
});

test('bank accounts: optional bank key validated; overhead is a deal cost category', async () => {
  const { createStore } = await import('../../src/core/store.js');
  const { createMemoryBackend } = await import('../../src/core/db.js');
  const { BANKS, bankName } = await import('../../src/core/banks.js');
  const { COST_CATEGORIES, DEAL_COST_CATEGORIES } = await import('../../src/core/realestate.js');
  const S = createStore({ backend: createMemoryBackend(), iterations: 1000 });
  await S.setupPin('123456');
  const a = await S.createAccount({ name: 'بانک ملی', kind: 'bank', currency: 'IRT', bank: 'melli' }, 500, '2026-12-01');
  assert.equal(a.bank, 'melli');
  assert.equal(bankName('melli'), 'بانک ملی');
  await assert.rejects(() => S.put('accounts', { id: a.id, bank: 'nope' }), /بانک/);
  assert.ok(Object.keys(BANKS).length >= 25);
  assert.ok(COST_CATEGORIES.buyCommission && DEAL_COST_CATEGORIES.includes('sellCommission') && !DEAL_COST_CATEGORIES.includes('overhead'));
});

test('agent commission paid on buy and sell counts in cost, profit and commissionPaid', () => {
  const f = capital();
  f.reEntries.push({ id: 'k1', projectId: 'd1', type: 'cost', costCategory: 'buyCommission', date: '2026-01-02', amount: 40, ...base },
    { id: 'k2', projectId: 'd1', type: 'cost', costCategory: 'sellCommission', date: '2026-07-02', amount: 60, ...base });
  const s = projectSummary(f, 'd1');
  assert.equal(s.commissionPaid, 100);
  assert.equal(s.totalCost, 2200);
  assert.equal(s.realizedProfit, 400);
});

test('restore: a soft-deleted account/deal comes back; archivedItems lists it', async () => {
  const { createStore } = await import('../../src/core/store.js');
  const { createMemoryBackend } = await import('../../src/core/db.js');
  const { restoreArchived, archivedItems } = await import('../../src/core/restore.js');
  const S = createStore({ backend: createMemoryBackend(), iterations: 1000 });
  await S.setupPin('123456');
  const a = await S.createAccount({ name: 'طلا', kind: 'gold', currency: 'IRT' }, 100, '2026-12-01');
  await S.remove('accounts', a.id);
  assert.equal(S.list('accounts').length, 0);
  assert.equal(archivedItems(S)[0].name, 'طلا');
  await restoreArchived(S, 'accounts', a.id);
  assert.equal(S.list('accounts').length, 1); assert.equal(archivedItems(S).length, 0);
});
