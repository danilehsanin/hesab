// Persistence backends for the store. Owner: thread A.
// IndexedDB 'hesab' v1: store `meta` (key/value; only salt, kdfIterations, wrappedKey, schemaVersion, pin-lockout
// counters and the encrypted pre-migration copy) and store `records` (keyPath [kind, id], value {kind, id, iv, ct}).
// Records are already encrypted by store.js; this layer never sees plaintext entities.
//
// Backend interface (both implementations):
//   getMeta(key) -> any | undefined          setMeta(key, value)      delMeta(key)
//   allRecords() -> [{kind, id, iv, ct}]      putRecords(records[])    deleteRecord(kind, id)
//   replaceRecords(records[])  (clear + put in one transaction)       clearAll()  (meta + records)

export const DB_NAME = 'hesab';
const DB_VERSION = 1;

const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const done = (tx) => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('aborted')); });

export function createIdbBackend({ name = DB_NAME, idb = globalThis.indexedDB } = {}) {
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    if (!idb) return rej(new Error('IndexedDB در این مرورگر در دسترس نیست'));
    const r = idb.open(name, DB_VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      if (!db.objectStoreNames.contains('records')) db.createObjectStore('records', { keyPath: ['kind', 'id'] });
    };
    r.onsuccess = () => { const db = r.result; db.onversionchange = () => { db.close(); dbp = null; }; res(db); };
    r.onerror = () => { dbp = null; rej(r.error); };
    r.onblocked = () => rej(new Error('پایگاه داده در تب دیگری باز است'));
  }));
  const run = async (stores, mode, fn) => {
    const db = await open();
    const tx = db.transaction(stores, mode);
    fn(tx);
    await done(tx);
  };
  return {
    async getMeta(key) { const db = await open(); return req(db.transaction('meta').objectStore('meta').get(key)); },
    setMeta: (key, value) => run('meta', 'readwrite', (tx) => { tx.objectStore('meta').put(value, key); }),
    delMeta: (key) => run('meta', 'readwrite', (tx) => { tx.objectStore('meta').delete(key); }),
    async allRecords() { const db = await open(); return req(db.transaction('records').objectStore('records').getAll()); },
    putRecords: (records) => run('records', 'readwrite', (tx) => { const s = tx.objectStore('records'); for (const r of records) s.put(r); }),
    deleteRecord: (kind, id) => run('records', 'readwrite', (tx) => { tx.objectStore('records').delete([kind, id]); }),
    replaceRecords: (records) => run('records', 'readwrite', (tx) => { const s = tx.objectStore('records'); s.clear(); for (const r of records) s.put(r); }),
    clearAll: () => run(['meta', 'records'], 'readwrite', (tx) => { tx.objectStore('meta').clear(); tx.objectStore('records').clear(); }),
  };
}

/** In-memory backend with the same interface (tests, and fallback when IndexedDB is unavailable). */
export function createMemoryBackend() {
  const meta = new Map(), records = new Map();
  const k = (kind, id) => kind + '\u0000' + id;
  const clone = (v) => structuredClone(v);
  return {
    async getMeta(key) { return clone(meta.get(key)); },
    async setMeta(key, value) { meta.set(key, clone(value)); },
    async delMeta(key) { meta.delete(key); },
    async allRecords() { return [...records.values()].map(clone); },
    async putRecords(rs) { for (const r of rs) records.set(k(r.kind, r.id), clone(r)); },
    async deleteRecord(kind, id) { records.delete(k(kind, id)); },
    async replaceRecords(rs) { records.clear(); for (const r of rs) records.set(k(r.kind, r.id), clone(r)); },
    async clearAll() { meta.clear(); records.clear(); },
  };
}
