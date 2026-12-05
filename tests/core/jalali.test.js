import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as J from '../../src/core/jalali.js';
import * as M from '../../src/core/money.js';

test('gregorian <-> jalali', () => {
  assert.deepEqual(J.isoToJalali('2026-12-04'), { jy: 1405, jm: 9, jd: 13 });
  assert.deepEqual(J.isoToJalali('2026-03-21'), { jy: 1405, jm: 1, jd: 1 });
  assert.equal(J.jalaliToIso(1403, 12, 30), '2025-03-20');
  assert.equal(J.isLeapJalaliYear(1403), true);
  assert.equal(J.isLeapJalaliYear(1404), false);
  for (let d = 0; d < 1500; d++) { const iso = J.addDays('2024-01-01', d); const j = J.isoToJalali(iso); assert.equal(J.jalaliToIso(j.jy, j.jm, j.jd), iso); }
});
test('month keys', () => {
  assert.equal(J.monthKeyOf('2026-12-04'), '1405-09');
  assert.equal(J.addMonths('1405-01', -1), '1404-12');
  assert.equal(J.addMonths('1405-12', 1), '1406-01');
  assert.deepEqual(J.monthRange('1405-09'), { start: '2026-11-22', end: '2026-12-21' });
});
test('money', () => {
  assert.equal(M.formatNumber(1234567), '۱٬۲۳۴٬۵۶۷');
  assert.equal(M.toUnits(12.5, 'USD'), 1250);
  assert.equal(M.unitsToToman(1250, 'USD', 100000), 1250000);
  assert.equal(M.unitsToToman(10000, 'GOLD18', 10000000), 100000000);
  assert.equal(M.parseAmount('۱۲٬۵۰۰'), 12500);
  assert.ok(Number.isNaN(M.parseAmount('')));
});
