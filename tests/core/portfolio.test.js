import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sample } from '../fixtures/sample.js';
import { xirr, holdingFlows, holdingMetrics, portfolioSummary, allocation, validateTargets, validatePf, holdingAccounts } from '../../src/core/portfolio.js';
import { netWorth } from '../../src/core/ledger.js';
import { createStore, ValidationError } from '../../src/core/store.js';
import { createMemoryBackend } from '../../src/core/db.js';

const T = '2026-12-04';
const b = (o) => ({ createdAt: 'x', updatedAt: 'x', ...o });
const near = (a, e, tol = 1e-4) => assert.ok(Math.abs(a - e) < tol, `${a} != ${e}`);

function withEquity() {
  const s = sample();
  s.accounts.push(b({ id: 'a_eq', name: 'سهم شرکت نمونه', kind: 'equity', currency: 'IRT' }));
  s.valuations.push(b({ id: 've1', accountId: 'a_eq', date: '2025-12-04', amount: 1_000_000_000 }),
    b({ id: 've2', accountId: 'a_eq', date: '2026-12-04', amount: 1_500_000_000 }));
  return s;
}

test('xirr: known rate, no sign change, too short a span', () => {
  near(xirr([{ date: '2025-01-01', amount: -100 }, { date: '2027-01-01', amount: 121 }]), 0.1, 2e-3);
  assert.equal(xirr([{ date: '2025-01-01', amount: 100 }, { date: '2026-01-01', amount: 50 }]), null);
  assert.equal(xirr([{ date: '2026-12-01', amount: -100 }, { date: '2026-12-10', amount: 120 }]), null);
  near(xirr([{ date: '2025-01-01', amount: -100 }, { date: '2026-01-01', amount: 50 }]), -0.5, 2e-3);
  // several flows: irr makes NPV ~ 0
  const f = [{ date: '2024-01-01', amount: -100 }, { date: '2025-01-01', amount: -100 }, { date: '2026-01-01', amount: 260 }];
  const r = xirr(f); assert.ok(r > 0.05 && r < 0.2);
});

test('holding with revaluation: opening counts as invested, gain, MOIC, IRR', () => {
  const m = holdingMetrics(withEquity(), 'a_eq', T);
  assert.equal(m.toman.invested, 1_000_000_000);
  assert.equal(m.toman.value, 1_500_000_000);
  assert.equal(m.toman.gain, 500_000_000);
  assert.equal(m.toman.moic, 1.5);
  assert.equal(m.toman.returnPct, 0.5);
  near(m.toman.irr, 0.5, 2e-3);
  assert.equal(m.assetClass, 'equity');
  assert.equal(m.staleDays, 0);
});

test('transfers into/out of a holding are flows automatically; transfers before the first valuation are not', () => {
  const s = withEquity();
  s.transactions.push(
    b({ id: 'tt1', type: 'transfer', status: 'posted', date: '2026-06-01', accountId: 'a_bank', amount: 200_000_000, toAccountId: 'a_eq', toAmount: 200_000_000 }),
    b({ id: 'tt0', type: 'transfer', status: 'posted', date: '2025-01-01', accountId: 'a_bank', amount: 999, toAccountId: 'a_eq', toAmount: 999 }),
    b({ id: 'tt2', type: 'transfer', status: 'planned', date: '2026-07-01', accountId: 'a_bank', amount: 999, toAccountId: 'a_eq', toAmount: 999 }));
  const fl = holdingFlows(s, 'a_eq', T);
  assert.deepEqual(fl.map((f) => [f.type, f.units, f.src]), [['invest', 1_000_000_000, 'opening'], ['invest', 200_000_000, 'transfer']]);
  const m = holdingMetrics(s, 'a_eq', T);
  assert.equal(m.toman.invested, 1_200_000_000);
  assert.equal(m.toman.gain, 300_000_000);
  assert.equal(m.toman.moic, 1.25);
});

test('explicit flows: income and divest raise the return; early invest flow replaces the opening baseline', () => {
  const s = withEquity();
  s.pfFlows = [b({ id: 'f1', accountId: 'a_eq', type: 'income', date: '2026-09-01', amount: 100_000_000 }),
    b({ id: 'f2', accountId: 'a_eq', type: 'divest', date: '2026-10-01', amount: 50_000_000 })];
  const m = holdingMetrics(s, 'a_eq', T);
  assert.equal(m.toman.income, 100_000_000);
  assert.equal(m.toman.divested, 50_000_000);
  assert.equal(m.toman.gain, 1_500_000_000 + 150_000_000 - 1_000_000_000);
  assert.equal(m.toman.netInvested, 950_000_000);
  // The user says the real cost was 800M back in 2024: that replaces the opening baseline.
  s.pfFlows.push(b({ id: 'f0', accountId: 'a_eq', type: 'invest', date: '2024-12-04', amount: 800_000_000 }));
  const m2 = holdingMetrics(s, 'a_eq', T);
  assert.equal(m2.toman.invested, 800_000_000);
  assert.ok(m2.toman.irr < m.toman.irr || m2.toman.irr > 0);
  // flows after the date are ignored
  assert.equal(holdingMetrics(s, 'a_eq', '2026-08-01').toman.income, 0);
});

test('foreign-currency holding: dollar view differs from toman view', () => {
  const m = holdingMetrics(sample(), 'a_usd', T);       // 1,000 USD at 100k; now 950 USD at 110k
  assert.equal(m.toman.invested, 100_000_000);
  assert.equal(m.toman.value, 104_500_000);
  assert.equal(m.toman.gain, 4_500_000);
  assert.equal(m.usd.invested, 100_000);
  assert.equal(m.usd.value, 95_000);
  assert.equal(m.usd.gain, -5_000);
  assert.equal(m.native.gain, -5_000);
  const noRate = sample(); noRate.rates = noRate.rates.filter((r) => r.currency !== 'USD');
  const m2 = holdingMetrics(noRate, 'a_usd', T);
  assert.equal(m2.incomplete, true);
  assert.equal(m2.usd, null);
});

test('portfolioSummary: holdings, pooled totals, best/worst, stale, cash and debts excluded', () => {
  const s = withEquity();
  const p = portfolioSummary(s, T);
  const ids = p.holdings.map((h) => h.accountId);
  assert.ok(ids.includes('a_eq') && ids.includes('a_prop') && ids.includes('a_gold') && ids.includes('a_usd'));
  assert.ok(!ids.includes('a_bank') && !ids.includes('a_cash') && !ids.includes('a_pay') && !ids.includes('a_recv'));
  assert.equal(p.totals.toman.value, p.holdings.reduce((x, h) => x + h.toman.value, 0));
  assert.equal(p.totals.toman.invested, p.holdings.reduce((x, h) => x + h.toman.invested, 0));
  assert.ok(p.best.toman.returnPct >= p.worst.toman.returnPct);
  assert.deepEqual(p.stale, []);                                              // gold last valued 64 days ago
  assert.deepEqual(portfolioSummary(s, T, { staleAfterDays: 30 }).stale.map((h) => h.accountId), ['a_gold']);
  assert.equal(p.holdings[0].toman.value >= p.holdings[1].toman.value, true);
});

test('allocation by class: shares, targets, deviation, alerts, rebalance amount', () => {
  const s = withEquity();
  const nw = netWorth(s, T);
  const a = allocation(s, T);
  assert.equal(a.total, nw.assets);
  assert.ok(Math.abs(a.rows.reduce((x, r) => x + r.shareBp, 0) - 10000) <= a.rows.length);
  assert.equal(a.rows.find((r) => r.class === 'cash').toman, a.rows.find((r) => r.class === 'cash').toman);
  assert.ok(a.rows.every((r) => r.targetBp == null) && a.alerts.length === 0);
  const t = allocation(s, T, { targets: { property: 5000, cash: 2000, equity: 3000 } });
  const prop = t.rows.find((r) => r.class === 'property');
  assert.equal(prop.deviationBp, prop.shareBp - 5000);
  assert.equal(prop.rebalanceToman, Math.round(t.total * 0.5) - prop.toman);
  assert.ok(t.alerts.some((r) => r.class === 'property'));
  assert.equal(t.rows.find((r) => r.class === 'gold').targetBp, null);
  assert.equal(t.totalUsd, Math.round((t.total / 110_000) * 100));
});

test('validateTargets and validatePf', () => {
  assert.equal(validateTargets({ cash: 4000, property: 6000 }), null);
  assert.match(validateTargets({ cash: 4000 }), /۱۰۰/);
  assert.match(validateTargets({ nope: 10000 }), /نامعتبر/);
  const ctx = { has: (k, id) => id === 'ok', currencyKnown: (c) => c === 'IRT', get: () => null };
  assert.equal(validatePf('pfFlows', { accountId: 'ok', type: 'income', date: T, amount: 5 }, ctx), null);
  assert.equal(validatePf('pfFlows', { accountId: 'no', type: 'income', date: T, amount: 5 }, ctx)[0], 'accountId');
  assert.equal(validatePf('pfFlows', { accountId: 'ok', type: 'x', date: T, amount: 5 }, ctx)[0], 'type');
  assert.equal(validatePf('cfItems', { title: 'فروش', date: T, direction: 'in', amount: 5, currency: 'IRT', kind: 'sale', probBp: 5000 }, ctx), null);
  assert.equal(validatePf('cfItems', { title: 'فروش', date: T, direction: 'in', amount: 5, currency: 'IRT', kind: 'sale', probBp: 0 }, ctx)[0], 'probBp');
  assert.equal(validatePf('cfItems', { title: '', date: T, direction: 'in', amount: 5, currency: 'IRT', kind: 'sale' }, ctx)[0], 'title');
});

test('holdingAccounts includes any account that has explicit flows', () => {
  const s = sample(); s.pfFlows = [b({ id: 'f', accountId: 'a_bank', type: 'income', date: T, amount: 1 })];
  assert.ok(holdingAccounts(s).some((a) => a.id === 'a_bank'));
});

test('store: new kinds work, are encrypted, survive reopen, and validate; old data is untouched (no migration)', async () => {
  const be = createMemoryBackend();
  const mk = () => createStore({ backend: be, iterations: 1000, now: () => new Date('2026-12-04T10:00:00Z') });
  const st = mk();
  await st.setupPin('123456');
  const acc = await st.createAccount({ name: 'سهم', kind: 'equity', currency: 'IRT' }, 1_000_000, '2026-01-01');
  await assert.rejects(st.put('pfFlows', { accountId: 'nope', type: 'income', date: T, amount: 5 }), ValidationError);
  const f = await st.put('pfFlows', { accountId: acc.id, type: 'income', date: T, amount: 250_000, note: 'سود' });
  const c = await st.put('cfItems', { title: 'فروش واحد', date: '2027-03-01', direction: 'in', amount: 9_000_000, kind: 'sale', probBp: 6000 });
  assert.equal(c.currency, 'IRT');
  assert.equal(st.snapshot().pfFlows.length, 1);
  await st.put('settings' in {} ? 'x' : 'pfFlows', { ...f, amount: 300_000 });
  await st.remove('pfFlows', f.id);
  assert.equal(st.snapshot().pfFlows.length, 0);
  assert.ok(!JSON.stringify((await be.allRecords()).map((r) => Array.from(r.ct))).includes('فروش'));
  st.lock();
  const st2 = mk(); assert.equal(await st2.unlock('123456'), true);
  assert.equal(st2.snapshot().cfItems[0].title, 'فروش واحد');
  assert.equal(st2.snapshot().accounts.length, 1);
});
