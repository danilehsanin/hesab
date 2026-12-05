// Loads core modules (thread A). Falls back to dev mocks when core is not present yet, or when URL has ?demo.
import { todayIso } from '../core/jalali.js';

async function tryImport(path) { try { return await import(path); } catch (e) { if (!/Failed to fetch|Cannot find|404|Importing a module script failed|error loading dynamically/i.test(String(e?.message))) console.warn(path, e); return null; } }
const pick = (m) => (m && (m.store || m.default || m)) || null;

/** Can this page store encrypted data? (secure context + Web Crypto + a working IndexedDB). */
export async function envCheck() {
  if (!window.isSecureContext || !globalThis.crypto?.subtle) return 'crypto';
  try {
    if (!globalThis.indexedDB) return 'idb';
    await new Promise((res, rej) => { const r = indexedDB.open('hesab-probe', 1); r.onsuccess = () => { r.result.close(); res(); }; r.onerror = () => rej(r.error); r.onblocked = res; setTimeout(() => rej(new Error('timeout')), 4000); });
  } catch { return 'idb'; }
  return null;
}
export async function loadCore() {
  const envProblem = await envCheck();
  const forceDemo = /[?&]demo\b/.test(location.search) || !!envProblem;
  let storeMod = forceDemo ? null : await tryImport('../core/store.js');
  let ledgerMod = forceDemo ? null : await tryImport('../core/ledger.js');
  let mode = 'real';
  if (!storeMod || !ledgerMod) {
    storeMod = await import('./dev/mock-store.js'); ledgerMod = await import('./dev/ledger-shim.js'); mode = 'demo';
  }
  const backup = mode === 'real' ? await tryImport('../core/backup.js') : null;
  const recurring = mode === 'real' ? await tryImport('../core/recurring.js') : null;
  const rates = mode === 'real' ? await tryImport('../core/rates.js') : null;
  const ledger = pick(ledgerMod);
  return { store: pick(storeMod), ledger, rateAt: rates?.rateAt || ledger.rateAt, backup, recurring, mode, envProblem };
}

/** Shared app context passed to every screen. Snapshot is cached until the store reports a change. */
export function makeCtx(core) {
  let snap = null, nwCache = new Map();
  const ctx = {
    ...core,
    today: () => todayIso(),
    snap: () => (snap ||= core.store.snapshot()),
    invalidate: () => { snap = null; nwCache.clear(); },
    netWorth: (date = todayIso()) => { if (!nwCache.has(date)) nwCache.set(date, core.ledger.netWorth(ctx.snap(), date)); return nwCache.get(date); },
    settings: () => core.store.getSettings() || {},
    account: (id) => core.store.get('accounts', id),
    accountName: (id) => core.store.get('accounts', id)?.name || '—',
    categoryName: (id) => core.store.get('categories', id)?.name || '',
    sourceName: (id) => core.store.get('sources', id)?.name || '',
    personName: (id) => core.store.get('people', id)?.name || '',
    customCurrencies: () => core.store.list('currencies', { includeArchived: true }),
  };
  return ctx;
}
