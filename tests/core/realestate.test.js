import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectSummary, portfolio, validateRe, pctToBp, syncProjectValuation } from '../../src/core/realestate.js';
import { createStore } from '../../src/core/store.js';
import { createMemoryBackend } from '../../src/core/db.js';
import { netWorth, liquidity } from '../../src/core/ledger.js';

// Fake project: land 2B, costs 1B, 4 units of 100 m² each; partners me 40%, A 60%.
const t = '2026-01-01T00:00:00.000Z';
const fx = () => ({
  reProjects: [{ id: 'pr', name: 'پروژه نمونه', status: 'selling', currency: 'IRT', createdAt: t, updatedAt: t,
    partners: [{ id: 'me', name: 'خودم', self: true, shareBp: 4000 }, { id: 'pa', name: 'شریک نمونه', shareBp: 6000 }] }],
  reUnits: [
    { id: 'u1', projectId: 'pr', name: 'واحد ۱', area: 100, status: 'sold', salePrice: 1_500_000_000 },
    { id: 'u2', projectId: 'pr', name: 'واحد ۲', area: 100, status: 'sold', salePrice: 1_500_000_000 },
    { id: 'u3', projectId: 'pr', name: 'واحد ۳', area: 100, status: 'unsold', estValue: 1_600_000_000 },
    { id: 'u4', projectId: 'pr', name: 'واحد ۴', area: 100, status: 'kept', estValue: 1_600_000_000 },
  ],
  reEntries: [
    { id: 'e1', projectId: 'pr', date: '2026-01-10', type: 'contribution', partnerId: 'me', amount: 1_200_000_000 },
    { id: 'e2', projectId: 'pr', date: '2026-01-10', type: 'contribution', partnerId: 'pa', amount: 1_800_000_000 },
    { id: 'e3', projectId: 'pr', date: '2026-01-11', type: 'purchase', amount: 2_000_000_000 },
    { id: 'e4', projectId: 'pr', date: '2026-03-01', type: 'cost', costCategory: 'construction', amount: 800_000_000 },
    { id: 'e5', projectId: 'pr', date: '2026-04-01', type: 'cost', costCategory: 'permit', amount: 200_000_000 },
    { id: 'e6', projectId: 'pr', date: '2026-09-01', type: 'sale', unitId: 'u1', amount: 1_500_000_000 },
    { id: 'e7', projectId: 'pr', date: '2026-10-01', type: 'sale', unitId: 'u2', amount: 1_000_000_000 },   // 500M still owed
    { id: 'e8', projectId: 'pr', date: '2026-11-01', type: 'distribution', partnerId: 'me', amount: 400_000_000 },
    { id: 'e9', projectId: 'pr', date: '2026-11-01', type: 'distribution', partnerId: 'pa', amount: 600_000_000 },
  ],
});

test('projectSummary: cost, profit, cost per m², buyer owed, partner shares', () => {
  const s = projectSummary(fx(), 'pr');
  assert.equal(s.totalCost, 3_000_000_000);
  assert.deepEqual(s.costByCategory, { construction: 800_000_000, permit: 200_000_000 });
  assert.equal(s.costPerM2, 7_500_000);
  assert.equal(s.sales, 2_500_000_000);
  assert.equal(s.buyerOwed, 500_000_000);
  assert.equal(s.remainingValue, 3_200_000_000);
  assert.equal(s.realizedProfit, -500_000_000);
  assert.equal(s.projectedProfit, 3_200_000_000);
  assert.equal(s.cash, 3_000_000_000 + 2_500_000_000 - 3_000_000_000 - 1_000_000_000);
  assert.equal(s.equity, s.cash + 500_000_000 + 3_200_000_000);
  assert.deepEqual(s.unitCounts, { total: 4, sold: 2, unsold: 1, kept: 1 });
  const me = s.me;
  assert.equal(me.expected, 1_200_000_000);
  assert.equal(me.capitalBalance, 0);
  assert.equal(me.profitShare, 1_280_000_000);
  assert.equal(me.equityShare, 1_200_000_000 - 400_000_000 + 1_280_000_000);
  assert.equal(s.partners.reduce((a, p) => a + p.equityShare, 0), s.equity);
  assert.equal(s.myEquity, me.equityShare);
});

test('projectSummary at a past date ignores later entries; solo project is all mine', () => {
  const f = fx();
  assert.equal(projectSummary(f, 'pr', '2026-02-01').totalCost, 2_000_000_000);
  f.reProjects[0].partners = [];
  const s = projectSummary(f, 'pr');
  assert.equal(s.myEquity, s.equity);
  assert.equal(portfolio(f).totals.IRT.myEquity, s.equity);
});

test('validateRe: partner shares must sum to 100%, one self', () => {
  const ctx = { has: () => true, currencyKnown: () => true, get: () => fx().reProjects[0] };
  const p = fx().reProjects[0];
  assert.equal(validateRe('reProjects', p, ctx), null);
  assert.equal(validateRe('reProjects', { ...p, partners: [{ ...p.partners[0], shareBp: 3000 }, p.partners[1]] }, ctx)[0], 'partners');
  assert.equal(validateRe('reProjects', { ...p, partners: p.partners.map((x) => ({ ...x, self: true })) }, ctx)[0], 'partners');
  assert.equal(validateRe('reEntries', { projectId: 'pr', date: '2026-01-01', type: 'contribution', amount: 1, partnerId: 'zz' }, ctx)[0], 'partnerId');
  assert.equal(pctToBp(33.33), 3333);
});

test('store integration: project account carries my equity into net worth; my contribution leaves liquidity', async () => {
  const s = createStore({ backend: createMemoryBackend(), iterations: 1000, now: () => new Date('2026-12-04T10:00:00Z') });
  await s.setupPin('123456');
  const bank = await s.createAccount({ name: 'بانک', kind: 'bank', currency: 'IRT' }, 2_000_000_000, '2026-01-01');
  const acc = await s.createAccount({ name: 'پروژه نمونه', kind: 'property', currency: 'IRT' }, 0, '2026-01-01');
  const pr = await s.put('reProjects', { name: 'پروژه نمونه', status: 'building', accountId: acc.id,
    partners: [{ id: 'me', name: 'خودم', self: true, shareBp: 5000 }, { id: 'pa', name: 'شریک', shareBp: 5000 }] });
  await assert.rejects(s.put('reProjects', { name: 'x', partners: [{ id: 'a', name: 'a', shareBp: 10 }] }), (e) => e.field === 'partners');
  const tx = await s.put('transactions', { type: 'transfer', date: '2026-12-04', accountId: bank.id, amount: 1_000_000_000, toAccountId: acc.id });
  await s.put('reEntries', { projectId: pr.id, date: '2026-12-04', type: 'contribution', partnerId: 'me', amount: 1_000_000_000, txId: tx.id });
  await s.put('reEntries', { projectId: pr.id, date: '2026-12-04', type: 'contribution', partnerId: 'pa', amount: 1_000_000_000 });
  await s.put('reEntries', { projectId: pr.id, date: '2026-12-04', type: 'purchase', amount: 2_000_000_000 });
  const u = await s.put('reUnits', { projectId: pr.id, name: 'واحد ۱', estValue: 3_000_000_000 });
  assert.equal(u.status, 'unsold');
  await syncProjectValuation(s, pr.id, '2026-12-04');
  const snap = s.snapshot();
  assert.equal(liquidity(snap, '2026-12-04').liquidToman, 1_000_000_000);
  assert.equal(netWorth(snap, '2026-12-04').toman, 1_000_000_000 + 1_500_000_000);   // my half of the 3B unit
  await syncProjectValuation(s, pr.id, '2026-12-04');                                  // idempotent: still one valuation today
  assert.equal(s.list('valuations').filter((v) => v.reAuto).length, 1);
  await s.remove('reEntries', s.list('reEntries')[0].id);
  assert.equal(s.list('reEntries').length, 2);
  assert.ok(s.snapshot().reProjects.length === 1);
});
