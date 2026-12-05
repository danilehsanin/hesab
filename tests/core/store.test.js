import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore, ValidationError } from '../../src/core/store.js';
import { createMemoryBackend } from '../../src/core/db.js';
import { netWorth, accountBalance } from '../../src/core/ledger.js';

const PIN = '123456';
const mk = (backend = createMemoryBackend(), now = () => new Date('2026-12-04T10:00:00Z')) => createStore({ backend, iterations: 1000, now });

test('setup, seed, lock/unlock, wrong PIN, data persists encrypted', async () => {
  const be = createMemoryBackend();
  const s = mk(be);
  assert.equal(await s.isInitialized(), false);
  await assert.rejects(s.setupPin('12'), ValidationError);
  await s.setupPin('۱۲۳۴۵۶');                                  // Persian digits are normalized
  assert.ok(s.list('categories').length >= 10);
  const acc = await s.createAccount({ name: 'کیف پول', kind: 'cash', currency: 'IRT' }, 500_000, '2026-12-01');
  assert.equal(s.list('valuations').length, 1);
  s.lock();
  assert.throws(() => s.list('accounts'), /قفل/);

  const raw = JSON.stringify((await be.allRecords()).map((r) => [r.kind, r.id, Array.from(r.ct)]));
  assert.ok(!raw.includes('کیف'), 'plaintext must not be stored');

  const s2 = mk(be);                                            // fresh app start, same device
  assert.equal(await s2.isInitialized(), true);
  assert.equal(await s2.unlock('000000'), false);
  assert.equal(await s2.unlock(PIN), true);
  assert.equal(s2.get('accounts', acc.id).name, 'کیف پول');
  assert.equal(accountBalance(s2.snapshot(), acc.id, '2026-12-04'), 500_000);
});

test('lockout after 5 wrong PINs, doubling', async () => {
  let t = new Date('2026-12-04T10:00:00Z').getTime();
  const be = createMemoryBackend();
  const s = createStore({ backend: be, iterations: 1000, now: () => new Date(t) });
  await s.setupPin(PIN); s.lock();
  for (let i = 0; i < 5; i++) assert.equal(await s.unlock('999999'), false);
  assert.equal((await s.pinStatus()).waitMs, 30_000);
  assert.equal(await s.unlock(PIN), false, 'correct PIN refused during lockout');
  t += 30_000;
  assert.equal(await s.unlock('999999'), false);
  assert.equal((await s.pinStatus()).waitMs, 60_000);
  t += 60_000;
  assert.equal(await s.unlock(PIN), true);
  assert.equal((await s.pinStatus()).fails, 0);
});

test('changePin re-wraps the key; data intact', async () => {
  const be = createMemoryBackend();
  const s = mk(be);
  await s.setupPin(PIN);
  await s.put('people', { name: 'شخص الف' });
  assert.equal(await s.changePin('000000', '654321'), false);
  assert.equal(await s.changePin(PIN, '654321'), true);
  s.lock();
  const s2 = mk(be);
  assert.equal(await s2.unlock(PIN), false);
  assert.equal(await s2.unlock('654321'), true);
  assert.equal(s2.list('people')[0].name, 'شخص الف');
});

test('put validation, transfer default toAmount, remove semantics, settings + events', async () => {
  const s = mk();
  await s.setupPin(PIN);
  const events = [];
  s.subscribe((e) => events.push(e.op + ':' + e.kind));
  const bank = await s.createAccount({ name: 'بانک', kind: 'bank', currency: 'IRT' }, 10_000_000, '2026-12-01');
  const usd = await s.createAccount({ name: 'دلار', kind: 'fx', currency: 'USD' }, 0, '2026-12-01');
  const cash = await s.createAccount({ name: 'نقد', kind: 'cash', currency: 'IRT' }, 0, '2026-12-01');
  const cat = s.list('categories').find((c) => c.type === 'expense');

  await assert.rejects(s.put('transactions', { type: 'expense', date: '2026-12-02', accountId: bank.id, amount: 1000 }), (e) => e.field === 'categoryId');
  await assert.rejects(s.put('transactions', { type: 'expense', date: '2026-12-02', accountId: bank.id, amount: 12.5, categoryId: cat.id }), (e) => e.field === 'amount');
  await assert.rejects(s.put('transactions', { type: 'transfer', date: '2026-12-02', accountId: bank.id, amount: 1000, toAccountId: usd.id }), (e) => e.field === 'toAmount');
  await assert.rejects(s.put('accounts', { name: 'x', kind: 'cash', currency: 'XYZ' }), (e) => e.field === 'currency');

  const tr = await s.put('transactions', { type: 'transfer', date: '2026-12-02', accountId: bank.id, amount: 1_000_000, toAccountId: cash.id });
  assert.equal(tr.toAmount, 1_000_000);
  assert.equal(tr.status, 'posted');
  const ex = await s.put('transactions', { type: 'expense', date: '2026-12-03', accountId: cash.id, amount: 200_000, categoryId: cat.id });
  assert.equal(s.getSettings().lastAccountId, cash.id);
  assert.equal(s.getSettings().lastCategoryId, cat.id);

  const updated = await s.put('transactions', { id: ex.id, amount: 250_000 });
  assert.equal(updated.createdAt, ex.createdAt);
  assert.equal(accountBalance(s.snapshot(), cash.id, '2026-12-04'), 750_000);

  await s.remove('transactions', ex.id);
  assert.equal(s.get('transactions', ex.id), undefined);
  await s.remove('accounts', usd.id);
  assert.equal(s.get('accounts', usd.id).archived, true);
  assert.ok(!s.list('accounts').some((a) => a.id === usd.id));
  assert.ok(s.list('accounts', { includeArchived: true }).some((a) => a.id === usd.id));
  assert.ok(events.includes('put:transactions') && events.includes('remove:accounts'));
  assert.equal(netWorth(s.snapshot(), '2026-12-04').toman, 10_000_000);
});

test('recurring auto-generates on unlock; wipeAll requires backup', async () => {
  const be = createMemoryBackend();
  const s = mk(be);
  await s.setupPin(PIN);
  const bank = await s.createAccount({ name: 'بانک', kind: 'bank', currency: 'IRT' }, 0, '2026-08-01');
  const cat = s.list('categories').find((c) => c.type === 'expense');
  await s.put('recurring', { dayOfMonth: 1, startMonth: '1405-08', mode: 'auto', template: { type: 'expense', accountId: bank.id, amount: 100, categoryId: cat.id } });
  s.lock();
  const s2 = mk(be);
  await s2.unlock(PIN);
  assert.deepEqual(s2.list('transactions').map((t) => t.date), ['2026-11-22', '2026-10-23']); // 1 Azar, 1 Aban
  assert.equal(s2.list('recurring')[0].lastMonth, '1405-09');
  await assert.rejects(s2.wipeAll(), /بکاپ/);
});
