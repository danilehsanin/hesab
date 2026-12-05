import { test } from 'node:test';
import assert from 'node:assert/strict';
import { migrate } from '../../src/core/migrations.js';
import { SCHEMA_VERSION } from '../../src/core/contracts.js';

test('migrate applies steps in order and does not mutate input', () => {
  const steps = { 1: (s) => ({ ...s, a: 2 }), 2: (s) => ({ ...s, b: s.a + 1 }) };
  const input = { a: 1 };
  assert.deepEqual(migrate(input, 1, 3, steps), { a: 2, b: 3 });
  assert.deepEqual(input, { a: 1 });
});
test('migrate: missing step / newer data throw; same version is identity', () => {
  assert.throws(() => migrate({}, 1, 2, {}), /مسیر مهاجرت/);
  assert.throws(() => migrate({}, SCHEMA_VERSION + 1), /جدیدتر/);
  assert.deepEqual(migrate({ x: 1 }, SCHEMA_VERSION), { x: 1 });
});
