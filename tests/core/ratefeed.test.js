import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFeed, planRateWrites, syncRates, shouldCheck, fromArtifactDb } from '../../src/core/ratefeed.js';
import { createStore } from '../../src/core/store.js';
import { createMemoryBackend } from '../../src/core/db.js';
import { rateAt } from '../../src/core/rates.js';

// Synthetic numbers only (shape copied from the public feed).
const row = (symbol, price, ts = '2026-12-03T12:54:15+03:30', stale = false) => ({ symbol, price, timestamp_tehran: ts, stale });
const FEED = { meta: { unit: 'toman' }, data: [
  row('USD_IRR_FREE', 100_000), row('EUR_IRR_FREE', 110_000), row('GBP_IRR_FREE', 130_000),
  row('GOLD_18K_IRR', 9_000_000), row('COIN_EMAMI_IRR', 90_000_000), row('USDT_IRR', 101_000, '2026-12-04T09:00:00+03:30'),
] };

test('parseFeed: maps symbols, uses Tehran date, drops stale/old/future/unknown/non-toman', () => {
  const c = parseFeed(FEED, '2026-12-04');
  assert.deepEqual(c.map((x) => x.currency).sort(), ['COIN', 'EUR', 'GOLD18', 'USD', 'USDT']);
  assert.deepEqual(c.find((x) => x.currency === 'USD'), { currency: 'USD', date: '2026-12-03', tomanPerUnit: 100_000 });
  assert.equal(c.find((x) => x.currency === 'USDT').date, '2026-12-04');
  assert.equal(parseFeed({ ...FEED, meta: { unit: 'rial' } }, '2026-12-04').length, 0);
  assert.equal(parseFeed({ data: [row('USD_IRR_FREE', 1, '2026-12-03', true)] }, '2026-12-04').length, 0);
  assert.equal(parseFeed({ data: [row('USD_IRR_FREE', 5, '2026-11-01')] }, '2026-12-04').length, 0, 'too old');
  assert.equal(parseFeed({ data: [row('USD_IRR_FREE', 5, '2026-12-09')] }, '2026-12-04').length, 0, 'future');
  assert.equal(parseFeed({ data: [row('USD_IRR_FREE', -5)] }, '2026-12-04').length, 0);
  assert.equal(parseFeed(null).length, 0);
  assert.equal(parseFeed('<html>').length, 0);
});

test('planRateWrites: manual wins, same-day auto updates, jumps rejected', () => {
  const c = [{ currency: 'USD', date: '2026-12-03', tomanPerUnit: 100_000 }];
  // manual on same date -> skip
  assert.equal(planRateWrites([{ id: 'm', currency: 'USD', date: '2026-12-03', tomanPerUnit: 99_000 }], c).writes.length, 0);
  // manual on later date -> skip (would be shadowed anyway)
  assert.equal(planRateWrites([{ id: 'm', currency: 'USD', date: '2026-12-04', tomanPerUnit: 99_000, source: 'manual' }], c).writes.length, 0);
  // nothing yet -> create with source
  assert.deepEqual(planRateWrites([], c).writes, [{ currency: 'USD', date: '2026-12-03', tomanPerUnit: 100_000, source: 'auto:tgju' }]);
  // same-day auto, same value -> nothing; different -> update same id
  const auto = { id: 'a', currency: 'USD', date: '2026-12-03', tomanPerUnit: 98_000, source: 'auto:tgju' };
  assert.equal(planRateWrites([{ ...auto, tomanPerUnit: 100_000 }], c).writes.length, 0);
  assert.equal(planRateWrites([auto], c).writes[0].id, 'a');
  // x10 jump (rial mix-up) -> rejected
  const r = planRateWrites([{ id: 'o', currency: 'USD', date: '2026-12-01', tomanPerUnit: 10_000, source: 'auto:tgju' }], c);
  assert.equal(r.writes.length, 0); assert.equal(r.rejected[0].previous, 10_000);
});

test('shouldCheck once per day', () => {
  assert.equal(shouldCheck(undefined, '2026-12-04'), true);
  assert.equal(shouldCheck('2026-12-04', '2026-12-04'), false);
  assert.equal(shouldCheck('2026-12-03', '2026-12-04'), true);
});

const mkStore = async () => { const s = createStore({ backend: createMemoryBackend(), iterations: 1000, now: () => new Date('2026-12-04T10:00:00Z') }); await s.setupPin('123456'); return s; };

test('syncRates with real store: writes once per day, falls back across sources, manual kept', async () => {
  const s = await mkStore();
  await s.put('rates', { currency: 'GOLD18', date: '2026-12-03', tomanPerUnit: 8_888_000 }); // manual
  let calls = 0;
  const failing = async () => { calls++; throw new Error('blocked'); };
  const ok = async () => { calls++; return FEED; };
  const r1 = await syncRates(s, { sources: [failing, async () => null, ok], today: '2026-12-04' });
  assert.equal(r1.status, 'updated'); assert.equal(r1.written, 4); assert.equal(calls, 2);
  const snap = s.snapshot();
  assert.equal(rateAt(snap.rates, 'USD', '2026-12-04').rate, 100_000);
  assert.equal(rateAt(snap.rates, 'GOLD18', '2026-12-04').rate, 8_888_000, 'manual kept');
  assert.equal(snap.rates.find((x) => x.currency === 'USD').source, 'auto:tgju');
  assert.equal(s.getSettings().ratesCheckedOn, '2026-12-04');
  // same day again -> skipped without calling sources
  const r2 = await syncRates(s, { sources: [ok], today: '2026-12-04' });
  assert.equal(r2.status, 'skipped'); assert.equal(calls, 2);
  // forced, same data -> unchanged
  assert.equal((await syncRates(s, { sources: [ok], today: '2026-12-04', force: true })).status, 'unchanged');
  assert.equal(s.list('rates').length, 5);
});

test('syncRates: all sources down -> unavailable, nothing written, retried next open; off switch', async () => {
  const s = await mkStore();
  const r = await syncRates(s, { sources: [async () => { throw new Error('x'); }], today: '2026-12-04' });
  assert.equal(r.status, 'unavailable'); assert.equal(s.list('rates').length, 0);
  assert.equal(s.getSettings().ratesCheckedOn, undefined, 'not marked checked, so next open retries');
  await s.setSettings({ autoRates: false });
  assert.equal((await syncRates(s, { sources: [async () => FEED], today: '2026-12-04' })).status, 'off');
});

test('fromArtifactDb reads feed/latest; null outside artifact', async () => {
  assert.equal(await fromArtifactDb({}), null);
  const win = { claude: { use: async (n) => n === 'db' ? { doc: (p) => ({ get: async () => (p === 'feed/latest' ? { exists: true, data: () => FEED } : { exists: false, data: () => undefined }) }) } : null } };
  assert.equal(parseFeed(await fromArtifactDb(win), '2026-12-04').length, 5);
  assert.equal(await fromArtifactDb({ claude: { use: async () => null } }), null);
});
