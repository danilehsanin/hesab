import { test } from 'node:test';
import assert from 'node:assert/strict';
import { officeLedger, settle, registryOf } from '../../src/core/office.js';
import { projectSummary } from '../../src/core/realestate.js';

const t = '2026-01-01T00:00:00.000Z'; const base = { createdAt: t, updatedAt: t };
const P = (id, name, bp, self) => ({ id, name, shareBp: bp, ...(self ? { self: true } : {}) });
// File A: office-only (no share for me): father 50%, uncle 50%. File B: me 40%, father 30%, uncle 30%.
const snap = () => ({
  reProjects: [
    { id: 'A', name: 'ا', dealType: 'capital', status: 'holding', currency: 'IRT', estValue: 1200, partners: [P('fa', 'پدر', 5000), P('un', 'دایی', 5000)], ...base },
    { id: 'B', name: 'ب', dealType: 'capital', status: 'holding', currency: 'IRT', estValue: 0, partners: [P('pt_self', 'خودم', 4000, true), P('fa', 'پدر', 3000), P('un', 'دایی', 3000)], ...base },
  ],
  reEntries: [
    { id: '1', projectId: 'A', type: 'purchase', date: '2026-02-01', amount: 1000, ...base },
    { id: '2', projectId: 'A', type: 'contribution', partnerId: 'fa', date: '2026-02-01', amount: 1000, ...base },     // father paid it all
    { id: '3', projectId: 'B', type: 'cost', costCategory: 'tax', date: '2026-02-02', amount: 100, ...base },
    { id: '4', projectId: 'B', type: 'contribution', partnerId: 'un', date: '2026-02-02', amount: 100, ...base },     // uncle paid it
  ],
});

test('file without my share: my equity is 0 (personal net worth untouched), partners carry it', () => {
  const s = projectSummary(snap(), 'A');
  assert.equal(s.myEquity, 0); assert.equal(s.myProfit, 0);
  assert.equal(s.partners.find((x) => x.id === 'fa').equityShare, 1000 + 100);   // paid 1000 + 50% of 200 profit
});

test('office ledger: paid vs share of costs per partner, settlements even them out', () => {
  const L = officeLedger(snap(), {}).IRT;
  const r = Object.fromEntries(L.rows.map((x) => [x.id, x]));
  assert.equal(r.fa.paid, 1000); assert.equal(r.fa.costShare, 500 + 30);
  assert.equal(r.fa.diff, 470);
  assert.equal(r.un.paid, 100); assert.equal(r.un.costShare, 500 + 30); assert.equal(r.un.diff, -430);
  assert.equal(r.pt_self.paid, 0); assert.equal(r.pt_self.diff, -40);
  assert.equal(L.rows.reduce((a, x) => a + x.diff, 0), 0);
  assert.equal(L.settlements.reduce((a, x) => a + x.amount, 0), 470);
  assert.ok(L.settlements.every((x) => x.to === 'fa'));
  assert.equal(L.files, 2);
});

test('settle: greedy, exact; registry always has self', () => {
  const s = settle([{ id: 'a', name: 'a', amount: 100 }, { id: 'b', name: 'b', amount: -60 }, { id: 'c', name: 'c', amount: -40 }]);
  assert.deepEqual(s.map((x) => [x.from, x.to, x.amount]), [['b', 'a', 60], ['c', 'a', 40]]);
  assert.equal(registryOf({}).length, 1); assert.equal(registryOf({ officePartners: [{ id: 'x', name: 'پدر' }] })[0].self, true);
});
