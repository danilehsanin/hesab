// DEV-ONLY in-memory store implementing the T6 store API, seeded with FAKE data from tests/fixtures/sample.js.
// Used when core/store.js (thread A) is missing, or with ?demo in the URL. Nothing is persisted.
import { sample } from '../../../tests/fixtures/sample.js';
import { newId } from '../../core/ids.js';
import { KINDS } from '../../core/contracts.js';

let snap = null, pin = null, unlocked = false;
const subs = new Set();
const emit = (c) => subs.forEach((f) => { try { f(c); } catch (e) { console.error(e); } });
const now = () => new Date().toISOString();

function seedDemo() {
  const s = sample();
  // Extra fake history so the 12-month chart and lists have shape. Invented round numbers only.
  const b = (o) => ({ id: newId(), createdAt: now(), updatedAt: now(), ...o });
  s.valuations.push(
    b({ accountId: 'a_prop', date: '2026-01-01', amount: 4_000_000_000 }),
    b({ accountId: 'a_prop', date: '2026-05-01', amount: 4_500_000_000 }),
    b({ accountId: 'a_bank', date: '2026-01-01', amount: 30_000_000 }),
    b({ accountId: 'a_usd', date: '2026-01-01', amount: 50_000 }),
    b({ accountId: 'a_gold', date: '2026-01-01', amount: 5_000 }),
  );
  s.rates.push(b({ currency: 'USD', date: '2026-01-01', tomanPerUnit: 80_000 }), b({ currency: 'GOLD18', date: '2026-01-01', tomanPerUnit: 7_000_000 }));
  s.categories.push(b({ name: 'شخصی', type: 'expense' }), b({ name: 'آموزش', type: 'expense' }), b({ name: 'اجاره ملک', type: 'income' }));
  s.transactions.push(
    b({ type: 'income', status: 'planned', date: '2026-12-10', accountId: 'a_bank', amount: 15_000_000, sourceId: 'src_b', note: 'اجاره‌ی ماهانه' }),
    b({ type: 'expense', status: 'posted', date: '2026-12-04', accountId: 'a_bank', amount: 850_000, categoryId: 'c_home', note: 'خرید خانه' }),
  );
  s.budgets = [b({ categoryId: 'c_home', amount: 4_000_000 }), b({ categoryId: 'c_car', amount: 250_000 })];
  s.goals = [b({ name: 'خالص دارایی دلاری', type: 'networth', currency: 'USD', target: 10_000_000, startDate: '2026-10-01', targetDate: '2029-03-20' })];
  s.dues = [b({ title: 'چک نمونه', kind: 'cheque', direction: 'out', amount: 2_000_000, currency: 'IRT', date: '2026-12-06' })];
  return s;
}
const ensure = () => { if (!snap) snap = seedDemo(); };

export async function isInitialized() { return pin !== null; }
export async function setupPin(p) { ensure(); pin = p; unlocked = true; }
export async function unlock(p) { ensure(); unlocked = p === pin; return unlocked; }
export function lock() { unlocked = false; }
export async function changePin(o, n) { if (o !== pin) return false; pin = n; return true; }
export function list(kind, { includeArchived = false } = {}) { ensure(); return (snap[kind] || []).filter((x) => includeArchived || !x.archived); }
export function get(kind, id) { ensure(); return (snap[kind] || []).find((x) => x.id === id); }
export async function put(kind, obj) {
  ensure(); if (!KINDS.includes(kind) && !['budgets', 'goals', 'dues', 'reProjects', 'reUnits', 'reEntries', 'pfFlows', 'cfItems'].includes(kind)) throw new Error('bad kind ' + kind);
  const arr = snap[kind] || (snap[kind] = []);
  const i = obj.id ? arr.findIndex((x) => x.id === obj.id) : -1;
  const saved = { ...(i >= 0 ? arr[i] : { id: obj.id || newId(), createdAt: now() }), ...obj, updatedAt: now() };
  if (i >= 0) arr[i] = saved; else arr.push(saved);
  emit({ kind, id: saved.id, op: i >= 0 ? 'update' : 'create' });
  return saved;
}
export async function remove(kind, id) {
  ensure();
  if (['transactions', 'valuations', 'rates', 'recurring', 'budgets', 'dues', 'reUnits', 'reEntries'].includes(kind)) snap[kind] = snap[kind].filter((x) => x.id !== id);
  else { const x = get(kind, id); if (x) x.archived = true; }
  emit({ kind, id, op: 'remove' });
}
export async function createAccount(account, openingUnits, date) {
  const a = await put('accounts', account);
  await put('valuations', { accountId: a.id, date, amount: openingUnits });
  return a;
}
export function snapshot() { ensure(); return { ...structuredClone(snap), settings: { ...snap.settings } }; }
export function getSettings() { ensure(); return { autoLockMinutes: 2, ...snap.settings }; }
export async function setSettings(patch) { ensure(); snap.settings = { ...snap.settings, ...patch }; emit({ kind: 'settings', id: 'settings', op: 'update' }); return getSettings(); }
export function subscribe(fn) { subs.add(fn); return () => subs.delete(fn); }
export async function wipeAll() { snap = null; pin = null; unlocked = false; }
export const isDemo = true;
