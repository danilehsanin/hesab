// Encrypted backup and restore. Owner: thread A.
// File format '.hesab' (JSON):
//   {format:'hesab-backup', v:1, schemaVersion, createdAt, kdf:{alg:'PBKDF2-SHA256', iterations, salt},
//    wrappedKey:{iv,ct}, iv, ct, counts}
// ct = AES-GCM(snapshot) under the data key; the data key is wrapped with the PIN that was active when the
// backup was made. So: restoring needs THAT PIN. No PIN prompt is needed to export (user is already unlocked).
// Text form for copy/paste (artifact sandbox blocks downloads): 'HESAB1:' + base64(JSON).
//
// UI flow (src/ui/components/save-file.js decides how to deliver):
//   const b = await exportEncrypted(store);         // {filename, json, text, blob}
//   ...deliver b (download / save-file capability / copy text)...
//   Restore:
//   const p = await prepareRestore(store, input, pin);   // input = File | Blob | string (JSON or HESAB1:...)
//   if (!p.ok) show p.error
//   else: show p.info (createdAt, counts); deliver p.safetyBackup (current data!) if not null; then await p.commit();
import * as C from './crypto.js';
import { migrate } from './migrations.js';
import { SCHEMA_VERSION } from './contracts.js';
import { todayIso, isoToJalali } from './jalali.js';
import { normalizePin } from './store.js';

const PREFIX = 'HESAB1:';
const b64utf8 = (s) => C.toB64(new TextEncoder().encode(s));
const utf8b64 = (b) => new TextDecoder().decode(C.fromB64(b));

/** Days since last backup (Infinity if never). UI warns when > 7. */
export function daysSinceBackup(settings, now = new Date()) {
  if (!settings?.lastBackupAt) return Infinity;
  return Math.floor((now.getTime() - new Date(settings.lastBackupAt).getTime()) / 86_400_000);
}
export const backupOverdue = (settings, now) => daysSinceBackup(settings, now) > 7;

/**
 * Encrypted backup of everything. Marks lastBackupAt (and allows wipeAll in this session) unless markDone=false;
 * if delivery fails, the UI can call markBackupDone later instead.
 */
export async function exportEncrypted(store, { markDone = true, now = new Date() } = {}) {
  const p = await store._backupPayload();
  const createdAt = now.toISOString();
  const obj = { format: 'hesab-backup', v: 1, createdAt, ...p };
  const json = JSON.stringify(obj);
  const { jy, jm, jd } = isoToJalali(todayIso(now));
  const filename = `hesab-${jy}-${String(jm).padStart(2, '0')}-${String(jd).padStart(2, '0')}.hesab`;
  const blob = typeof Blob !== 'undefined' ? new Blob([json], { type: 'application/json' }) : null;
  if (markDone) await markBackupDone(store, now);
  return { filename, json, text: PREFIX + b64utf8(json), blob, createdAt, counts: p.counts };
}

export async function markBackupDone(store, now = new Date()) {
  store._markBackedUp();
  await store.setSettings({ lastBackupAt: now.toISOString() });
}

/** Parse File/Blob/string into the backup object. Throws a Persian message on bad input. */
export async function parseBackup(input) {
  let s = typeof input === 'string' ? input : await input.text();
  s = s.trim().replace(/\s+/g, s.startsWith('{') ? ' ' : '');
  try {
    if (s.startsWith(PREFIX)) s = utf8b64(s.slice(PREFIX.length));
    const o = JSON.parse(s);
    if (o.format !== 'hesab-backup' || !o.ct || !o.wrappedKey || !o.kdf?.salt) throw 0;
    return o;
  } catch { throw new Error('فایل یا متن بکاپ معتبر نیست'); }
}

/**
 * Decrypt a backup with its PIN and prepare replacing current data.
 * @returns {Promise<{ok:false, error:string} | {ok:true, info:{createdAt, counts, schemaVersion},
 *   safetyBackup: object|null, commit: () => Promise<void>}>}
 */
export async function prepareRestore(store, input, pin) {
  let o;
  try { o = await parseBackup(input); } catch (e) { return { ok: false, error: e.message }; }
  const kek = await C.deriveKek(normalizePin(pin), C.fromB64(o.kdf.salt), o.kdf.iterations);
  const key = await C.unwrapDek(o.wrappedKey, kek);
  if (!key) return { ok: false, error: 'رمز این بکاپ درست نیست (رمزی که هنگام گرفتن بکاپ داشتید)' };
  let snap;
  try { snap = migrate(await C.decryptJson(key, o, 'hesab-backup'), o.schemaVersion ?? 1, SCHEMA_VERSION); }
  catch (e) { return { ok: false, error: e.message?.startsWith('داده') || e.message?.startsWith('مسیر') ? e.message : 'بکاپ خراب است یا دست‌کاری شده' }; }
  // Rule: never replace data without a backup of it first.
  const safetyBackup = store.isUnlocked() ? await exportEncrypted(store, { markDone: false }) : null;
  return {
    ok: true,
    info: { createdAt: o.createdAt, counts: o.counts || null, schemaVersion: o.schemaVersion },
    safetyBackup,
    commit: async () => {
      await store._restore(snap, { key, kdf: o.kdf, wrappedKey: o.wrappedKey });
      await store.setSettings({ lastBackupAt: o.createdAt });
    },
  };
}
