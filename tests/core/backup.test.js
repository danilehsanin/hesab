import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../../src/core/store.js';
import { createMemoryBackend } from '../../src/core/db.js';
import { exportEncrypted, prepareRestore, parseBackup, daysSinceBackup, backupOverdue } from '../../src/core/backup.js';

const mk = (be = createMemoryBackend()) => createStore({ backend: be, iterations: 1000, now: () => new Date('2026-12-04T10:00:00Z') });

async function filled() {
  const s = mk();
  await s.setupPin('111111');
  await s.createAccount({ name: 'حساب نمونه', kind: 'bank', currency: 'IRT' }, 7_000_000, '2026-12-01');
  return s;
}

test('export -> restore on a fresh device adopts the backup PIN', async () => {
  const s = await filled();
  const b = await exportEncrypted(s, { now: new Date('2026-12-04T10:00:00Z') });
  assert.match(b.filename, /^hesab-1405-09-13\.hesab$/);
  assert.ok(b.text.startsWith('HESAB1:'));
  assert.ok(!b.json.includes('حساب نمونه'));
  assert.equal(s.getSettings().lastBackupAt, '2026-12-04T10:00:00.000Z');

  const be2 = createMemoryBackend();
  const fresh = mk(be2);
  assert.equal((await prepareRestore(fresh, b.text, '222222')).ok, false);
  const p = await prepareRestore(fresh, b.text, '111111');
  assert.equal(p.ok, true);
  assert.equal(p.safetyBackup, null);
  await p.commit();
  assert.equal(fresh.list('accounts')[0].name, 'حساب نمونه');
  fresh.lock();
  const again = mk(be2);
  assert.equal(await again.unlock('111111'), true);
  assert.equal(again.list('valuations')[0].amount, 7_000_000);
});

test('restore over existing data: safety backup first, keeps current PIN', async () => {
  const src = await filled();
  const b = await exportEncrypted(src);
  const be = createMemoryBackend();
  const dst = mk(be);
  await dst.setupPin('333333');
  await dst.put('people', { name: 'داده‌ی فعلی' });
  const p = await prepareRestore(dst, b.json, '111111');      // raw JSON also accepted
  assert.ok(p.safetyBackup && p.safetyBackup.text.startsWith('HESAB1:'));
  await p.commit();
  assert.equal(dst.list('people').length, 0);
  assert.equal(dst.list('accounts')[0].name, 'حساب نمونه');
  dst.lock();
  assert.equal(await mk(be).unlock('333333'), true);

  // the safety backup really contains the replaced data
  const back = mk(createMemoryBackend());
  const p2 = await prepareRestore(back, p.safetyBackup.text, '333333');
  await p2.commit();
  assert.equal(back.list('people')[0].name, 'داده‌ی فعلی');
});

test('tampered or invalid backups are rejected', async () => {
  const s = await filled();
  const b = await exportEncrypted(s);
  const o = JSON.parse(b.json);
  o.ct = o.ct.slice(0, -8) + 'AAAAAAA=';
  const r = await prepareRestore(mk(), JSON.stringify(o), '111111');
  assert.equal(r.ok, false);
  await assert.rejects(parseBackup('hello'), /معتبر نیست/);
});

test('wipeAll allowed after backup; backup age helpers', async () => {
  const s = await filled();
  await exportEncrypted(s);
  await s.wipeAll();
  assert.equal(await s.isInitialized(), false);
  assert.equal(daysSinceBackup({}), Infinity);
  assert.equal(backupOverdue({ lastBackupAt: '2026-11-20T00:00:00Z' }, new Date('2026-12-04T00:00:00Z')), true);
  assert.equal(backupOverdue({ lastBackupAt: '2026-12-01T00:00:00Z' }, new Date('2026-12-04T00:00:00Z')), false);
});
