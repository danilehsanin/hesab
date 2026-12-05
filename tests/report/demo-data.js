// FAKE demo data for the report screen preview (thread C). Invented round numbers only.
import { sample } from '../fixtures/sample.js';
import { monthRange, addMonths } from '../../src/core/jalali.js';

export function demoSnapshot(endMonthKey = '1405-09') {
  const s = sample();
  const b = (o) => ({ createdAt: 'x', updatedAt: 'x', ...o });
  s.categories.push(b({ id: 'c_pers', name: 'شخصی', type: 'expense' }), b({ id: 'c_edu', name: 'آموزش', type: 'expense' }));
  const plan = [ // [srcA, srcB, home, car, health, personal, edu] in million toman, months oldest -> newest (excluding current)
    [18, 6, 9, 2, 1, 3, 0], [18, 6, 10, 1, 0, 4, 2], [22, 6, 11, 3, 2, 3, 0], [18, 6, 9, 2, 0, 5, 2], [20, 6, 12, 4, 1, 3, 0],
  ];
  plan.forEach((m, i) => {
    const key = addMonths(endMonthKey, i - plan.length);
    const day = (n) => { const { start } = monthRange(key); const dt = new Date(start + 'T12:00:00'); dt.setDate(dt.getDate() + n); return dt.toISOString().slice(0, 10); };
    const M = 1_000_000, id = (x) => `d${i}_${x}`;
    const tx = (x, o) => s.transactions.push(b({ id: id(x), status: 'posted', accountId: 'a_bank', ...o }));
    tx('a', { type: 'income', date: day(2), amount: m[0] * M, sourceId: 'src_a', categoryId: 'c_inc' });
    tx('b', { type: 'income', date: day(4), amount: m[1] * M, sourceId: 'src_b' });
    [['c_home', 2], ['c_car', 3], ['c_health', 4], ['c_pers', 5], ['c_edu', 6]].forEach(([c, k], j) => {
      if (m[k]) tx('e' + j, { type: 'expense', date: day(6 + j * 3), amount: m[k] * M, categoryId: c });
    });
  });
  s.transactions.push(
    b({ id: 'cur_b', type: 'income', status: 'posted', date: '2026-12-01', accountId: 'a_bank', amount: 6_000_000, sourceId: 'src_b' }),
    b({ id: 'cur_p', type: 'expense', status: 'posted', date: '2026-12-02', accountId: 'a_cash', amount: 2_500_000, categoryId: 'c_pers' }),
    b({ id: 'cur_h', type: 'expense', status: 'posted', date: '2026-12-03', accountId: 'a_bank', amount: 7_000_000, categoryId: 'c_home', note: 'خرید ماهانه' }),
  );
  return s;
}

/** Minimal read-only store facade for previews (T6 subset used by the report screen). */
export function demoStore(snap = demoSnapshot()) {
  return { snapshot: () => snap, subscribe: () => () => {} };
}
