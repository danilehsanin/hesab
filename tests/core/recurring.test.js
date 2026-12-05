import { test } from 'node:test';
import assert from 'node:assert/strict';
import { occurrenceDate, occurrences, dueRecurring } from '../../src/core/recurring.js';

const rule = { id: 'r', dayOfMonth: 31, startMonth: '1405-06', mode: 'auto', template: { type: 'expense', accountId: 'a', amount: 1, categoryId: 'c' } };

test('occurrenceDate clamps to month length', () => {
  assert.equal(occurrenceDate(rule, '1405-06'), '2026-09-22');   // 31 Shahrivar
  assert.equal(occurrenceDate(rule, '1405-07'), '2026-10-22');   // Mehr has 30 days -> 30 Mehr
});

test('occurrences in a window respect start/end months', () => {
  assert.deepEqual(occurrences({ ...rule, endMonth: '1405-07' }, '2026-09-01', '2026-12-31').map((o) => o.monthKey), ['1405-06', '1405-07']);
});

test('dueRecurring generates missed months up to today, then nothing', () => {
  const snap = { recurring: [rule] };
  const { transactions, ruleUpdates } = dueRecurring(snap, '2026-12-04');
  assert.deepEqual(transactions.map((t) => t.date), ['2026-09-22', '2026-10-22', '2026-11-21']);
  assert.ok(transactions.every((t) => t.status === 'posted' && t.recurringId === 'r'));
  assert.deepEqual(ruleUpdates, [{ id: 'r', lastMonth: '1405-08' }]);
  const again = dueRecurring({ recurring: [{ ...rule, lastMonth: '1405-08' }] }, '2026-12-04');
  assert.equal(again.transactions.length, 0);
  const planned = dueRecurring({ recurring: [{ ...rule, mode: 'planned', lastMonth: '1405-08' }] }, '2026-12-21');
  assert.equal(planned.transactions[0].status, 'planned');
});
