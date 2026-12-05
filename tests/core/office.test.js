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

test('office ledger: positions per partner; debts follow each file; self view', () => {
  const L = officeLedger(snap(), {}).IRT;
  const r = Object.fromEntries(L.rows.map((x) => [x.id, x]));
  assert.equal(r.fa.paid, 1000); assert.equal(r.fa.costShare, 500 + 30);
  assert.equal(r.fa.position, 1000 - 530);                     // 470: the others owe father
  assert.equal(r.un.position, 100 - 530);                      // −430
  assert.equal(r.pt_self.position, -40);
  assert.equal(L.rows.reduce((a, x) => a + x.position, 0), 0);
  assert.equal(L.files, 2);
  // pairwise: uncle owes father 470 (500 file A − 30 file B), I owe uncle 40
  const sum = (k) => k.reduce((a, x) => a + x.amount, 0);
  assert.equal(L.iOwe.length, 1); assert.equal(L.iOwe[0].to, 'un'); assert.equal(L.iOwe[0].amount, 40);
  assert.equal(L.oweMe.length, 0);
  assert.equal(sum(L.settlements.filter((x) => x.to === 'fa')), 470);
});

test('sale money received by one partner: he owes the others their share; settlement entries clear it', () => {
  const s = snap();
  s.reEntries.push({ id: '5', projectId: 'B', type: 'sale', date: '2026-03-01', amount: 1000, ...base },
    { id: '6', projectId: 'B', type: 'distribution', partnerId: 'pt_self', date: '2026-03-01', amount: 1000, ...base });   // all money came to me
  let L = officeLedger(s, {}).IRT;
  assert.equal(L.iOwe.reduce((a, x) => a + x.amount, 0) > 0, true);
  // file B: profit 900 -> me 360 (but I got 1000: I owe 640), father 270, uncle 100 paid + 270 = 370
  const owe = (L) => L.byFile.find((f) => f.projectId === 'B').debts.filter((d) => d.from === 'pt_self').reduce((a, d) => a + d.amount, 0);
  const before = owe(L);
  assert.equal(before, 640);
  // I pay father 270 through a settlement (my contribution + father's distribution)
  s.reEntries.push({ id: '7', projectId: 'B', type: 'contribution', partnerId: 'pt_self', date: '2026-03-02', amount: 270, ...base },
    { id: '8', projectId: 'B', type: 'distribution', partnerId: 'fa', date: '2026-03-02', amount: 270, forEntryId: '7', ...base });
  L = officeLedger(s, {}).IRT;
  assert.equal(owe(L), before - 270);
});

test('settle: greedy, exact; registry always has self', () => {
  const s = settle([{ id: 'a', name: 'a', amount: 100 }, { id: 'b', name: 'b', amount: -60 }, { id: 'c', name: 'c', amount: -40 }]);
  assert.deepEqual(s.map((x) => [x.from, x.to, x.amount]), [['b', 'a', 60], ['c', 'a', 40]]);
  assert.equal(registryOf({}).length, 1); assert.equal(registryOf({ officePartners: [{ id: 'x', name: 'پدر' }] })[0].self, true);
});
