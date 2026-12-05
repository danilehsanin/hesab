// Web Crypto helpers: PIN -> KEK (PBKDF2-SHA-256), random DEK (AES-GCM 256), wrap/unwrap, record encryption.
// Works in browsers and Node >= 20 (globalThis.crypto.subtle). Owner: thread A.
const subtle = () => globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();

export const KDF_ITERATIONS = 310_000;

export function randomBytes(n) { return globalThis.crypto.getRandomValues(new Uint8Array(n)); }

export function toB64(bytes) {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromB64(b64) {
  const s = atob(b64);
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}

/** Derive the key-encryption key from the PIN. */
export async function deriveKek(pin, salt, iterations = KDF_ITERATIONS) {
  const base = await subtle().importKey('raw', enc.encode(String(pin)), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base,
    { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']);
}

/** New random data-encryption key (extractable only so it can be wrapped). */
export function generateDek() {
  return subtle().generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}

/** Wrap DEK with KEK -> {iv, ct} base64 strings (safe to store in meta / backup JSON). */
export async function wrapDek(dek, kek) {
  const iv = randomBytes(12);
  const ct = await subtle().wrapKey('raw', dek, kek, { name: 'AES-GCM', iv });
  return { iv: toB64(iv), ct: toB64(ct) };
}

/** Unwrap; returns null when the PIN (KEK) is wrong (GCM auth fails). */
export async function unwrapDek(wrapped, kek) {
  try {
    return await subtle().unwrapKey('raw', fromB64(wrapped.ct), kek, { name: 'AES-GCM', iv: fromB64(wrapped.iv) },
      { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  } catch { return null; }
}

/** Encrypt a JSON-able value. `aad` (string) binds the ciphertext to its record key. Returns {iv, ct} as Uint8Array. */
export async function encryptJson(key, value, aad) {
  const iv = randomBytes(12);
  const params = { name: 'AES-GCM', iv };
  if (aad) params.additionalData = enc.encode(aad);
  const ct = new Uint8Array(await subtle().encrypt(params, key, enc.encode(JSON.stringify(value))));
  return { iv, ct };
}

/** Decrypt {iv, ct} (Uint8Array or base64). Throws on tampering / wrong key. */
export async function decryptJson(key, { iv, ct }, aad) {
  const params = { name: 'AES-GCM', iv: typeof iv === 'string' ? fromB64(iv) : iv };
  if (aad) params.additionalData = enc.encode(aad);
  const pt = await subtle().decrypt(params, key, typeof ct === 'string' ? fromB64(ct) : ct);
  return JSON.parse(dec.decode(pt));
}

export const isValidPin = (pin) => /^\d{6}$/.test(String(pin));
