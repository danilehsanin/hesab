// The only gateway from UI/report to data. Encrypted at rest, plaintext only in memory while unlocked. Owner: thread A.
// Usage:  import { store } from './core/store.js';  (or named imports: import { unlock, list, put } from ...)
// Change events passed to subscribe(fn):
//   {kind, id, op: 'put'|'remove'}            single entity
//   {kind: 'settings', id: 'settings', op: 'put'}
//   {kind: '*', op: 'unlock'|'lock'|'reload'}  whole dataset (after unlock, auto-lock, restore)
import { KINDS, ACCOUNT_KINDS, TX_TYPES, TX_STATUS, SCHEMA_VERSION } from './contracts.js';
import { CURRENCIES } from './money.js';
import { newId } from './ids.js';
import * as C from './crypto.js';
import { createIdbBackend, createMemoryBackend } from './db.js';
import { defaultCategories } from './seed.js';
import { migrate } from './migrations.js';
import { BANKS } from './banks.js';
import { dueRecurring } from './recurring.js';
import { todayIso } from './jalali.js';
import { RE_KINDS, RE_HARD_DELETE, validateRe } from './realestate.js';
import { PLAN_KINDS, PLAN_HARD_DELETE, validatePlan } from './planning.js';
import { PF_KINDS, PF_HARD_DELETE, validatePf } from './portfolio.js';

// Contract kinds + additive real-estate kinds (DECISIONS log 2026-12-04).
const ALL_KINDS = [...KINDS, ...RE_KINDS, ...PLAN_KINDS, ...PF_KINDS];

export class ValidationError extends Error {
  constructor(field, message) { super(message); this.name = 'ValidationError'; this.field = field; }
}

const HARD_DELETE = new Set(['transactions', 'valuations', 'rates', ...RE_HARD_DELETE, ...PLAN_HARD_DELETE, ...PF_HARD_DELETE]);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_KEY = /^\d{4}-\d{2}$/;
const SOURCE_KINDS = ['company', 'property', 'job', 'other'];

/** Persian/Arabic digits -> ASCII, strip spaces. */
export function normalizePin(pin) {
  return String(pin ?? '').replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\s/g, '');
}

const sorters = {
  transactions: (a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : (b.createdAt > a.createdAt ? 1 : b.createdAt < a.createdAt ? -1 : 0)),
  valuations: (a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : 0),
  rates: (a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : 0),
};
sorters.reEntries = sorters.transactions;
sorters.dues = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.seq || 0) - (b.seq || 0));
const byOrder = (a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0);

/**
 * @param {object} [o]
 * @param {object} [o.backend]     db.js backend; default IndexedDB (memory if unavailable)
 * @param {number} [o.iterations]  PBKDF2 iterations (tests use fewer)
 * @param {() => Date} [o.now]
 */
export function createStore({ backend, iterations = C.KDF_ITERATIONS, now = () => new Date(), maxFails = 5, baseLockMs = 30_000 } = {}) {
  let be = backend;
  const db = () => be || (be = globalThis.indexedDB ? createIdbBackend() : createMemoryBackend());
  let dek = null;
  let data = new Map(ALL_KINDS.map((k) => [k, new Map()]));
  let settings = {};
  let backedUpThisSession = false;
  const listeners = new Set();

  const emit = (change) => { for (const fn of listeners) { try { fn(change); } catch (e) { console.error(e); } } };
  const requireUnlocked = () => { if (!dek) throw new Error('اپ قفل است'); };
  const nowIso = () => now().toISOString();
  const aad = (kind, id) => kind + '/' + id;
  const encRecord = async (kind, id, value) => ({ kind, id, ...(await C.encryptJson(dek, value, aad(kind, id))) });
  const resetMemory = () => { data = new Map(ALL_KINDS.map((k) => [k, new Map()])); settings = {}; };

  // ---------- validation ----------
  const exists = (kind, id) => !!id && data.get(kind).has(id);
  const currencyKnown = (code) => !!CURRENCIES[code] || [...data.get('currencies').values()].some((c) => c.code === code && !c.archived);
  const fail = (field, msg) => { throw new ValidationError(field, msg); };
  const needStr = (o, f, msg) => { if (typeof o[f] !== 'string' || !o[f].trim()) fail(f, msg); };
  const needInt = (o, f, msg, { positive = false } = {}) => { if (!Number.isInteger(o[f]) || (positive && o[f] <= 0)) fail(f, msg); };
  const needDate = (o, f) => { if (!ISO_DATE.test(o[f] || '')) fail(f, 'تاریخ نامعتبر است'); };

  function validateTx(t) {
    if (!TX_TYPES.includes(t.type)) fail('type', 'نوع تراکنش نامعتبر است');
    if (!TX_STATUS.includes(t.status)) fail('status', 'وضعیت تراکنش نامعتبر است');
    if (!exists('accounts', t.accountId)) fail('accountId', 'حساب را انتخاب کنید');
    needInt(t, 'amount', 'مبلغ باید بیشتر از صفر باشد', { positive: true });
    if (t.type === 'expense' && !exists('categories', t.categoryId)) fail('categoryId', 'دسته را انتخاب کنید');
    if (t.categoryId && !exists('categories', t.categoryId)) fail('categoryId', 'دسته پیدا نشد');
    if (t.sourceId && !exists('sources', t.sourceId)) fail('sourceId', 'منبع پیدا نشد');
    if (t.personId && !exists('people', t.personId)) fail('personId', 'شخص پیدا نشد');
    if (t.type === 'transfer') {
      if (!exists('accounts', t.toAccountId)) fail('toAccountId', 'حساب مقصد را انتخاب کنید');
      if (t.toAccountId === t.accountId) fail('toAccountId', 'حساب مبدأ و مقصد یکی است');
      needInt(t, 'toAmount', 'مبلغ دریافتی در حساب مقصد را وارد کنید', { positive: true });
    }
  }
  function normalizeTx(t) {
    t.status = t.status || 'posted';
    if (t.type === 'transfer' && t.toAmount == null && t.toAccountId) {
      const from = data.get('accounts').get(t.accountId), to = data.get('accounts').get(t.toAccountId);
      if (from && to && from.currency === to.currency) t.toAmount = t.amount;
    }
    if (t.type !== 'transfer') { delete t.toAccountId; delete t.toAmount; }
    return t;
  }
  const validators = {
    accounts(a) {
      needStr(a, 'name', 'نام حساب را وارد کنید');
      if (!ACCOUNT_KINDS[a.kind]) fail('kind', 'نوع حساب نامعتبر است');
      if (!currencyKnown(a.currency)) fail('currency', 'ارز نامعتبر است');
      if (a.personId && !exists('people', a.personId)) fail('personId', 'شخص پیدا نشد');
      if (a.dueDate) needDate(a, 'dueDate');
      if (a.sourceId && !exists('sources', a.sourceId)) fail('sourceId', 'منبع پیدا نشد');
      if (a.bank != null && !BANKS[a.bank]) fail('bank', 'بانک نامعتبر است');
    },
    transactions(t) { needDate(t, 'date'); validateTx(t); },
    valuations(v) {
      if (!exists('accounts', v.accountId)) fail('accountId', 'حساب پیدا نشد');
      needDate(v, 'date');
      needInt(v, 'amount', 'مبلغ نامعتبر است');
    },
    rates(r) {
      if (r.currency === 'IRT' || !currencyKnown(r.currency)) fail('currency', 'ارز نامعتبر است');
      needDate(r, 'date');
      if (!(Number.isFinite(r.tomanPerUnit) && r.tomanPerUnit > 0)) fail('tomanPerUnit', 'نرخ باید بیشتر از صفر باشد');
    },
    categories(c) {
      needStr(c, 'name', 'نام دسته را وارد کنید');
      if (c.type !== 'expense' && c.type !== 'income') fail('type', 'نوع دسته نامعتبر است');
      if (c.parentId && !exists('categories', c.parentId)) fail('parentId', 'دسته‌ی والد پیدا نشد');
    },
    sources(s) { needStr(s, 'name', 'نام منبع را وارد کنید'); if (!SOURCE_KINDS.includes(s.kind)) fail('kind', 'نوع منبع نامعتبر است'); },
    people(p) { needStr(p, 'name', 'نام شخص را وارد کنید'); },
    recurring(r) {
      if (!r.template || typeof r.template !== 'object') fail('template', 'الگوی تراکنش لازم است');
      validateTx({ ...normalizeTx({ ...r.template }), status: 'posted' });
      if (!(Number.isInteger(r.dayOfMonth) && r.dayOfMonth >= 1 && r.dayOfMonth <= 31)) fail('dayOfMonth', 'روز ماه باید بین ۱ تا ۳۱ باشد');
      if (!MONTH_KEY.test(r.startMonth || '')) fail('startMonth', 'ماه شروع نامعتبر است');
      if (r.endMonth && !MONTH_KEY.test(r.endMonth)) fail('endMonth', 'ماه پایان نامعتبر است');
      if (r.mode !== 'auto' && r.mode !== 'planned') fail('mode', 'حالت نامعتبر است');
    },
    currencies(c) {
      if (!/^[A-Z0-9]{2,10}$/.test(c.code || '')) fail('code', 'کد ارز باید حروف لاتین بزرگ باشد');
      if (CURRENCIES[c.code] || [...data.get('currencies').values()].some((x) => x.code === c.code && x.id !== c.id)) fail('code', 'این ارز وجود دارد');
      needStr(c, 'name', 'نام ارز را وارد کنید');
      needStr(c, 'short', 'نماد ارز را وارد کنید');
      if (!(Number.isInteger(c.scale) && c.scale >= 0 && c.scale <= 8)) fail('scale', 'تعداد رقم اعشار نامعتبر است');
    },
  };

  // ---------- persistence ----------
  async function writeEntities(items) { // items: [[kind, obj]]
    const recs = [];
    for (const [kind, obj] of items) recs.push(await encRecord(kind, obj.id, obj));
    await db().putRecords(recs);
    for (const [kind, obj] of items) data.get(kind).set(obj.id, obj);
  }
  async function saveSettings(next) {
    await db().putRecords([await encRecord('settings', 'settings', next)]);
    settings = next;
  }
  function prepare(kind, obj) {
    if (!ALL_KINDS.includes(kind)) throw new Error('Unknown kind ' + kind);
    const prev = obj.id ? data.get(kind).get(obj.id) : undefined;
    const t = nowIso();
    let full = { ...structuredClone(prev || {}), ...structuredClone(obj), id: obj.id || newId(), createdAt: prev?.createdAt || obj.createdAt || t, updatedAt: t };
    if (kind === 'transactions') full = normalizeTx(full);
    if (kind === 'sources') full.kind = full.kind || 'other';
    if (kind === 'recurring') full.mode = full.mode || 'auto';
    if (kind === 'reProjects') { full.partners = full.partners || []; full.currency = full.currency || 'IRT'; full.status = full.status || (full.dealType === 'brokerage' ? 'contract' : 'holding'); full.dealType = full.dealType || 'capital'; }
    if (kind === 'reUnits') full.status = full.status || 'unsold';
    if (kind === 'dues' || kind === 'cfItems') full.currency = full.currency || 'IRT';
    if (RE_KINDS.includes(kind)) {
      const err = validateRe(kind, full, { has: exists, currencyKnown, get: (k, id) => data.get(k).get(id) });
      if (err) fail(err[0], err[1]);
    } else if (PLAN_KINDS.includes(kind)) {
      const err = validatePlan(kind, full, { has: exists, currencyKnown, get: (k, id) => data.get(k).get(id), all: (k) => [...data.get(k).values()] });
      if (err) fail(err[0], err[1]);
    } else if (PF_KINDS.includes(kind)) {
      const err = validatePf(kind, full, { has: exists, currencyKnown, get: (k, id) => data.get(k).get(id) });
      if (err) fail(err[0], err[1]);
    } else validators[kind](full);
    return { full, isNew: !prev };
  }
  async function loadAll() {
    resetMemory();
    const recs = await db().allRecords();
    for (const r of recs) {
      const value = await C.decryptJson(dek, r, aad(r.kind, r.id));
      if (r.kind === 'settings') settings = value;
      else if (data.has(r.kind)) data.get(r.kind).set(r.id, value);
    }
    const ver = (await db().getMeta('schemaVersion')) ?? SCHEMA_VERSION;
    if (ver !== SCHEMA_VERSION) {
      const before = snapshot();
      const pre = await C.encryptJson(dek, before, 'preMigration');
      await db().setMeta('preMigration', { from: ver, at: nowIso(), iv: C.toB64(pre.iv), ct: C.toB64(pre.ct) });
      await replaceAllPlain(migrate(before, ver, SCHEMA_VERSION));
      await db().setMeta('schemaVersion', SCHEMA_VERSION);
    }
  }
  async function replaceAllPlain(snap) {
    const recs = [];
    for (const kind of ALL_KINDS) for (const obj of snap[kind] || []) recs.push(await encRecord(kind, obj.id, obj));
    recs.push(await encRecord('settings', 'settings', snap.settings || {}));
    await db().replaceRecords(recs);
    resetMemory();
    for (const kind of ALL_KINDS) for (const obj of snap[kind] || []) data.get(kind).set(obj.id, obj);
    settings = snap.settings || {};
  }
  function requestPersist() { try { globalThis.navigator?.storage?.persist?.().catch(() => {}); } catch { /* ignore */ } }

  // ---------- auto-lock ----------
  let hiddenAt = null, autoLockBound = false;
  function bindAutoLock() {
    if (autoLockBound || typeof document === 'undefined') return;
    autoLockBound = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
      const mins = settings.autoLockMinutes ?? 2;
      if (dek && hiddenAt && Date.now() - hiddenAt >= mins * 60_000) api.lock();
      hiddenAt = null;
    });
  }

  // ---------- PIN ----------
  async function pinStatus() {
    const fails = (await db().getMeta('pinFails')) || 0;
    const lockedUntil = (await db().getMeta('pinLockedUntil')) || 0;
    return { fails, lockedUntil, waitMs: Math.max(0, lockedUntil - now().getTime()) };
  }
  async function kekFromMeta(pin) {
    const salt = C.fromB64(await db().getMeta('salt'));
    const iters = (await db().getMeta('kdfIterations')) || C.KDF_ITERATIONS;
    return C.deriveKek(normalizePin(pin), salt, iters);
  }

  const api = {
    ValidationError,
    async isInitialized() { return !!(await db().getMeta('wrappedKey')); },
    isUnlocked() { return !!dek; },
    /** {fails, lockedUntil (epoch ms), waitMs} — UI shows a countdown when waitMs > 0. */
    pinStatus,

    async setupPin(pin) {
      pin = normalizePin(pin);
      if (!C.isValidPin(pin)) throw new ValidationError('pin', 'رمز باید ۶ رقم باشد');
      if (await api.isInitialized()) throw new Error('رمز قبلاً تنظیم شده است');
      const salt = C.randomBytes(16);
      const newDek = await C.generateDek();
      const wrapped = await C.wrapDek(newDek, await C.deriveKek(pin, salt, iterations));
      await db().setMeta('salt', C.toB64(salt));
      await db().setMeta('kdfIterations', iterations);
      await db().setMeta('schemaVersion', SCHEMA_VERSION);
      await db().setMeta('wrappedKey', wrapped);
      dek = newDek;
      resetMemory();
      await saveSettings({ autoLockMinutes: 2 });
      const t = nowIso();
      await writeEntities(defaultCategories().map((c) => ['categories', { ...c, id: newId(), createdAt: t, updatedAt: t }]));
      requestPersist();
      bindAutoLock();
      emit({ kind: '*', op: 'unlock' });
    },

    /** Returns false on wrong PIN or while locked out (check pinStatus().waitMs). */
    async unlock(pin) {
      const st = await pinStatus();
      if (st.waitMs > 0) return false;
      const key = await C.unwrapDek(await db().getMeta('wrappedKey'), await kekFromMeta(pin));
      if (!key) {
        const fails = st.fails + 1;
        await db().setMeta('pinFails', fails);
        if (fails >= maxFails) await db().setMeta('pinLockedUntil', now().getTime() + baseLockMs * 2 ** (fails - maxFails));
        return false;
      }
      if (st.fails) { await db().setMeta('pinFails', 0); await db().setMeta('pinLockedUntil', 0); }
      dek = key;
      try { await loadAll(); } catch (e) { dek = null; resetMemory(); throw e; }
      await api.runRecurring(todayIso(now()));
      requestPersist();
      bindAutoLock();
      emit({ kind: '*', op: 'unlock' });
      return true;
    },

    lock() {
      if (!dek) return;
      dek = null; resetMemory(); backedUpThisSession = false;
      emit({ kind: '*', op: 'lock' });
    },

    async changePin(oldPin, newPin) {
      requireUnlocked();
      newPin = normalizePin(newPin);
      if (!C.isValidPin(newPin)) throw new ValidationError('pin', 'رمز جدید باید ۶ رقم باشد');
      const key = await C.unwrapDek(await db().getMeta('wrappedKey'), await kekFromMeta(oldPin));
      if (!key) return false;
      const salt = C.randomBytes(16);
      const wrapped = await C.wrapDek(dek, await C.deriveKek(newPin, salt, iterations));
      await db().setMeta('salt', C.toB64(salt));
      await db().setMeta('kdfIterations', iterations);
      await db().setMeta('wrappedKey', wrapped);
      return true;
    },

    list(kind, { includeArchived = false } = {}) {
      requireUnlocked();
      if (!data.has(kind)) throw new Error('Unknown kind ' + kind);
      const out = [...data.get(kind).values()].filter((x) => includeArchived || !x.archived).map((x) => structuredClone(x));
      return out.sort(sorters[kind] || byOrder);
    },
    get(kind, id) { requireUnlocked(); const v = data.get(kind)?.get(id); return v && structuredClone(v); },

    /** Create or update (merge by id). Throws ValidationError {field, message} with a Persian message. */
    async put(kind, obj) {
      requireUnlocked();
      const { full, isNew } = prepare(kind, obj);
      await writeEntities([[kind, full]]);
      emit({ kind, id: full.id, op: 'put' });
      if (kind === 'transactions' && isNew && !full.recurringId) {
        const patch = { lastAccountId: full.accountId };
        if (full.categoryId) patch[full.type === 'income' ? 'lastIncomeCategoryId' : 'lastCategoryId'] = full.categoryId;
        if (full.type === 'income' && full.sourceId) patch.lastSourceId = full.sourceId;
        await api.setSettings(patch);
      }
      return structuredClone(full);
    },

    async remove(kind, id) {
      requireUnlocked();
      const prev = data.get(kind)?.get(id);
      if (!prev) return;
      if (HARD_DELETE.has(kind)) {
        await db().deleteRecord(kind, id);
        data.get(kind).delete(id);
      } else {
        await writeEntities([[kind, { ...prev, archived: true, updatedAt: nowIso() }]]);
      }
      emit({ kind, id, op: 'remove' });
    },

    /** New account + its opening Valuation (amount in account-currency units, may be 0). */
    async createAccount(account, openingAmountUnits = 0, date = todayIso(now())) {
      requireUnlocked();
      const { full } = prepare('accounts', account);
      const t = nowIso();
      const val = { id: newId(), accountId: full.id, date, amount: openingAmountUnits, note: 'موجودی اولیه', createdAt: t, updatedAt: t };
      needDate(val, 'date');
      needInt(val, 'amount', 'موجودی اولیه نامعتبر است');
      await writeEntities([['accounts', full], ['valuations', val]]);
      emit({ kind: 'accounts', id: full.id, op: 'put' });
      emit({ kind: 'valuations', id: val.id, op: 'put' });
      return structuredClone(full);
    },

    /** Plain arrays of every kind (archived included) + settings. Input for ledger/report functions. */
    snapshot,

    getSettings() { requireUnlocked(); return structuredClone(settings); },
    async setSettings(patch) {
      requireUnlocked();
      await saveSettings({ ...settings, ...structuredClone(patch) });
      emit({ kind: 'settings', id: 'settings', op: 'put' });
      return structuredClone(settings);
    },

    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },

    /** Generate due recurring transactions (called automatically on unlock). Returns number created. */
    async runRecurring(today = todayIso(now())) {
      requireUnlocked();
      const { transactions, ruleUpdates } = dueRecurring(snapshot(), today);
      if (!transactions.length) return 0;
      const t = nowIso();
      const items = [];
      for (const tx of transactions) {
        const full = normalizeTx({ ...tx, id: newId(), createdAt: t, updatedAt: t });
        try { validators.transactions(full); items.push(['transactions', full]); } catch { /* referenced account/category gone: skip */ }
      }
      for (const u of ruleUpdates) items.push(['recurring', { ...data.get('recurring').get(u.id), lastMonth: u.lastMonth, updatedAt: t }]);
      await writeEntities(items);
      emit({ kind: '*', op: 'reload' });
      return items.length - ruleUpdates.length;
    },

    /** Erase everything on this device. Allowed only after a backup was exported in this session. */
    async wipeAll() {
      requireUnlocked();
      if (!backedUpThisSession) throw new Error('اول بکاپ بگیرید؛ حذف بدون بکاپ مجاز نیست');
      await db().clearAll();
      api.lock();
    },

    // ----- used by backup.js only -----
    async _backupPayload() {
      requireUnlocked();
      const snap = snapshot();
      const { iv, ct } = await C.encryptJson(dek, snap, 'hesab-backup');
      return {
        schemaVersion: SCHEMA_VERSION,
        kdf: { alg: 'PBKDF2-SHA256', iterations: (await db().getMeta('kdfIterations')) || C.KDF_ITERATIONS, salt: await db().getMeta('salt') },
        wrappedKey: await db().getMeta('wrappedKey'),
        iv: C.toB64(iv), ct: C.toB64(ct),
        counts: Object.fromEntries(ALL_KINDS.map((k) => [k, snap[k].length])),
      };
    },
    _markBackedUp() { backedUpThisSession = true; },
    /** Replace all data with `snap`. If this device is not set up yet, adopt the backup's PIN (kdf + wrappedKey). */
    async _restore(snap, { key, kdf, wrappedKey }) {
      if (!dek) {
        if (await api.isInitialized()) throw new Error('اپ قفل است');
        await db().setMeta('salt', kdf.salt);
        await db().setMeta('kdfIterations', kdf.iterations);
        await db().setMeta('schemaVersion', SCHEMA_VERSION);
        await db().setMeta('wrappedKey', wrappedKey);
        dek = key;
        bindAutoLock();
        requestPersist();
      }
      await replaceAllPlain(snap);
      emit({ kind: '*', op: 'reload' });
    },
  };

  function snapshot() {
    requireUnlocked();
    const s = {};
    for (const k of ALL_KINDS) s[k] = [...data.get(k).values()].map((x) => structuredClone(x));
    s.settings = structuredClone(settings);
    return s;
  }

  return api;
}

/** App-wide singleton (IndexedDB 'hesab'). */
export const store = createStore();
export const {
  isInitialized, isUnlocked, pinStatus, setupPin, unlock, lock, changePin, list, get, put, remove,
  createAccount, snapshot, getSettings, setSettings, subscribe, runRecurring, wipeAll,
} = store;
