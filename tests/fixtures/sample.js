// FAKE sample data for tests and UI demos. Round, invented numbers and names. Never real data.
const t = '2026-01-01T00:00:00.000Z';
const b = (o) => ({ createdAt: t, updatedAt: t, ...o });
export const sample = () => ({
  currencies: [],
  sources: [b({ id: 'src_a', name: 'شرکت نمونه الف', kind: 'company' }), b({ id: 'src_b', name: 'ملک نمونه', kind: 'property' })],
  people: [b({ id: 'p1', name: 'شخص نمونه' })],
  categories: [
    b({ id: 'c_home', name: 'خانه و خانواده', type: 'expense' }), b({ id: 'c_car', name: 'خودرو', type: 'expense' }),
    b({ id: 'c_health', name: 'درمان', type: 'expense' }), b({ id: 'c_inc', name: 'برداشت از شرکت', type: 'income' }),
  ],
  accounts: [
    b({ id: 'a_cash', name: 'کیف پول', kind: 'cash', currency: 'IRT' }),
    b({ id: 'a_bank', name: 'بانک نمونه', kind: 'bank', currency: 'IRT' }),
    b({ id: 'a_usd', name: 'دلار نقد', kind: 'fx', currency: 'USD' }),
    b({ id: 'a_gold', name: 'طلا', kind: 'gold', currency: 'GOLD18' }),
    b({ id: 'a_prop', name: 'آپارتمان نمونه', kind: 'property', currency: 'IRT' }),
    b({ id: 'a_recv', name: 'طلب از شخص نمونه', kind: 'receivable', currency: 'IRT', personId: 'p1', dueDate: '2026-12-20' }),
    b({ id: 'a_pay', name: 'بدهی نمونه', kind: 'payable', currency: 'IRT', personId: 'p1', dueDate: '2027-01-10' }),
  ],
  valuations: [
    b({ id: 'v1', accountId: 'a_cash', date: '2026-10-01', amount: 1_000_000 }),
    b({ id: 'v2', accountId: 'a_bank', date: '2026-10-01', amount: 50_000_000 }),
    b({ id: 'v3', accountId: 'a_usd', date: '2026-10-01', amount: 100_000 }),     // 1,000.00 USD
    b({ id: 'v4', accountId: 'a_gold', date: '2026-10-01', amount: 10_000 }),     // 10.000 g
    b({ id: 'v5', accountId: 'a_prop', date: '2026-10-01', amount: 5_000_000_000 }),
    b({ id: 'v6', accountId: 'a_prop', date: '2026-11-15', amount: 5_500_000_000 }),
    b({ id: 'v7', accountId: 'a_recv', date: '2026-10-01', amount: 0 }),
    b({ id: 'v8', accountId: 'a_pay', date: '2026-10-01', amount: 0 }),
  ],
  rates: [
    b({ id: 'r1', currency: 'USD', date: '2026-10-01', tomanPerUnit: 100_000 }),
    b({ id: 'r2', currency: 'USD', date: '2026-11-20', tomanPerUnit: 110_000 }),
    b({ id: 'r3', currency: 'GOLD18', date: '2026-10-01', tomanPerUnit: 10_000_000 }),
  ],
  transactions: [
    b({ id: 't1', type: 'income', status: 'posted', date: '2026-11-25', accountId: 'a_bank', amount: 20_000_000, categoryId: 'c_inc', sourceId: 'src_a' }),
    b({ id: 't2', type: 'expense', status: 'posted', date: '2026-11-26', accountId: 'a_bank', amount: 3_000_000, categoryId: 'c_home' }),
    b({ id: 't3', type: 'expense', status: 'posted', date: '2026-12-01', accountId: 'a_cash', amount: 200_000, categoryId: 'c_car' }),
    b({ id: 't4', type: 'transfer', status: 'posted', date: '2026-12-02', accountId: 'a_bank', amount: 5_000_000, toAccountId: 'a_recv', toAmount: 5_000_000 }),
    b({ id: 't5', type: 'transfer', status: 'posted', date: '2026-12-02', accountId: 'a_pay', amount: 2_000_000, toAccountId: 'a_bank', toAmount: 2_000_000 }),
    b({ id: 't6', type: 'expense', status: 'posted', date: '2026-12-03', accountId: 'a_usd', amount: 5_000, categoryId: 'c_health' }), // 50.00 USD
    b({ id: 't7', type: 'expense', status: 'planned', date: '2026-12-15', accountId: 'a_bank', amount: 4_000_000, categoryId: 'c_home', note: 'اجاره' }),
  ],
  recurring: [],
  settings: {},
});
