// Automatic daily rates (USD, EUR, USDT, 18k gold gram, Emami coin). Owner: rates thread.
// Only PUBLIC numbers come IN; nothing about the user ever goes out (GET without params/cookies).
// Sources, tried in order until one gives valid data:
//   1. claude.ai artifact db doc `feed/latest` (inside the artifact sandbox, where fetch to other hosts is blocked;
//      a daily scheduled job copies the public feed there)
//   2. direct GET of the public JSON feed (works when hosted anywhere else, e.g. GitHub Pages in v2)
// Manual rates always win: an auto rate never overwrites or shadows a manual rate of the same currency and date.
// Rate.source: undefined | 'manual' = typed by user;  'auto:<feed>' = written here.

export const FEED_URLS = [
  './data/rates.json', // same-origin copy refreshed daily by the GitHub Pages workflow (first choice; no third-party host)
  'https://raw.githubusercontent.com/iran-market/iran-market.github.io/main/data/popular.json',
  'https://cdn.jsdelivr.net/gh/iran-market/iran-market.github.io@main/data/popular.json',
];
export const FEED_DOC = { collection: 'feed', id: 'latest' };
/** app currency -> feed symbol (all priced in toman per 1 major unit, same as Rate.tomanPerUnit) */
export const SYMBOLS = { USD: 'USD_IRR_FREE', EUR: 'EUR_IRR_FREE', USDT: 'USDT_IRR', GOLD18: 'GOLD_18K_IRR', COIN: 'COIN_EMAMI_IRR' };
const MAX_JUMP = 3;          // reject a value >3x or <1/3 of the last known rate (rial/toman mix-up, bad scrape)
const MAX_AGE_DAYS = 10;     // ignore quotes older than this

const isAuto = (r) => typeof r.source === 'string' && r.source.startsWith('auto');
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/**
 * Parse the feed ({meta:{unit}, data:[{symbol, price, timestamp_tehran, stale}]}) into rate candidates.
 * @returns {{currency:string, date:string, tomanPerUnit:number}[]}  (invalid / stale / unknown items dropped)
 */
export function parseFeed(json, today) {
  if (!json || typeof json !== 'object') return [];
  const unit = json.meta?.unit;
  if (unit && unit !== 'toman') return [];
  const rows = Array.isArray(json.data) ? json.data : [];
  const out = [];
  for (const [currency, symbol] of Object.entries(SYMBOLS)) {
    const x = rows.find((r) => r && r.symbol === symbol);
    if (!x || x.stale === true) continue;
    const price = Number(x.price);
    if (!Number.isFinite(price) || price <= 0) continue;
    const date = String(x.timestamp_tehran || x.timestamp || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (today && (date > today || daysBetween(date, today) > MAX_AGE_DAYS)) continue;
    out.push({ currency, date, tomanPerUnit: Math.round(price) });
  }
  return out;
}

/**
 * Decide what to write. Pure.
 * - skip if a manual rate exists for that currency on the same date or later (user's number wins)
 * - skip if value jumps more than MAX_JUMP vs the latest known rate (returned in `rejected`)
 * - update the existing auto rate of that date if the value changed; else create
 * @returns {{writes: object[], rejected: object[]}}  writes are Rate-shaped objects for store.put('rates', …)
 */
export function planRateWrites(existing, candidates, feedName = 'tgju') {
  const writes = [], rejected = [];
  for (const c of candidates) {
    const same = (existing || []).filter((r) => r.currency === c.currency && !r.archived);
    if (same.some((r) => !isAuto(r) && r.date >= c.date)) continue;
    const last = same.filter((r) => r.date <= c.date).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))[0];
    if (last && last.tomanPerUnit > 0) {
      const ratio = c.tomanPerUnit / last.tomanPerUnit;
      if (ratio > MAX_JUMP || ratio < 1 / MAX_JUMP) { rejected.push({ ...c, previous: last.tomanPerUnit }); continue; }
    }
    const sameDay = same.find((r) => isAuto(r) && r.date === c.date);
    if (sameDay) { if (sameDay.tomanPerUnit !== c.tomanPerUnit) writes.push({ ...sameDay, tomanPerUnit: c.tomanPerUnit, source: 'auto:' + feedName }); }
    else writes.push({ currency: c.currency, date: c.date, tomanPerUnit: c.tomanPerUnit, source: 'auto:' + feedName });
  }
  return { writes, rejected };
}

const pad = (n) => String(n).padStart(2, '0');
export const localToday = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Once per local day. `lastOn` = settings.ratesCheckedOn ('YYYY-MM-DD'). */
export const shouldCheck = (lastOn, today) => !lastOn || lastOn < today;

/** Read the feed from the artifact db (null if not inside an artifact / not granted / no doc). */
export async function fromArtifactDb(win = globalThis) {
  const claude = win.claude;
  if (!claude?.use) return null;
  const db = await Promise.race([claude.use('db'), new Promise((r) => setTimeout(() => r(null), 10_000))]);
  if (!db) return null;
  const snap = await db.doc(FEED_DOC.collection + '/' + FEED_DOC.id).get();
  return snap.exists ? snap.data() : null;
}

/** Direct GET of the public feed (no credentials, no referrer, no params). */
export async function fromHttp(url, fetchFn = globalThis.fetch) {
  if (!fetchFn) return null;
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const t = ctl && setTimeout(() => ctl.abort(), 12_000);
  try {
    const res = await fetchFn(url, { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal: ctl?.signal });
    return res.ok ? await res.json() : null;
  } finally { if (t) clearTimeout(t); }
}

export function defaultSources() {
  return [() => fromArtifactDb(), ...FEED_URLS.map((u) => () => fromHttp(u))];
}

/**
 * Fetch once per day and store new rates. Never throws.
 * @param store  core store (list/put/getSettings/setSettings)
 * @returns {Promise<{status:'skipped'|'off'|'updated'|'unchanged'|'unavailable', written:number, rejected:object[]}>}
 */
export async function syncRates(store, { sources = defaultSources(), today = localToday(), force = false } = {}) {
  const res = { status: 'unavailable', written: 0, rejected: [] };
  try {
    const settings = (await store.getSettings?.()) || {};
    if (settings.autoRates === false && !force) return { ...res, status: 'off' };
    if (!force && !shouldCheck(settings.ratesCheckedOn, today)) return { ...res, status: 'skipped' };
    let cands = [];
    for (const src of sources) {
      try { cands = parseFeed(await src(), today); } catch { cands = []; }
      if (cands.length) break;
    }
    if (!cands.length) return res;
    const { writes, rejected } = planRateWrites(store.list('rates'), cands);
    for (const w of writes) await store.put('rates', w);
    await store.setSettings?.({ ratesCheckedOn: today, ratesLastAuto: cands.map((c) => c.date).sort().pop() });
    return { status: writes.length ? 'updated' : 'unchanged', written: writes.length, rejected };
  } catch { return res; }
}
