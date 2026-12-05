// Builds the static site into ./_site (no bundler): copies the app, stamps sw.js with a precache list + version hash,
// and (best-effort) downloads the public daily rates feed into _site/data/rates.json so the app reads it same-origin.
// Usage: node scripts/build-site.mjs   (run by .github/workflows/pages.yml)
import { cp, mkdir, readdir, readFile, writeFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';

const OUT = '_site';
const FEED = 'https://raw.githubusercontent.com/iran-market/iran-market.github.io/main/data/popular.json';
const SYMBOLS = ['USD_IRR_FREE', 'EUR_IRR_FREE', 'USDT_IRR', 'GOLD_18K_IRR', 'COIN_EMAMI_IRR'];

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
for (const p of ['index.html', 'manifest.webmanifest', 'sw.js', 'assets', 'src']) await cp(p, join(OUT, p), { recursive: true });
// tests/dev-only files are not shipped
await rm(join(OUT, 'src/ui/dev'), { recursive: true, force: true });

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...await walk(p)); else out.push(p);
  }
  return out;
}
const files = (await walk(OUT)).map((f) => './' + relative(OUT, f).split('\\').join('/')).filter((f) => f !== './sw.js' && f !== './src/core/version.js').sort();
const hash = createHash('sha256');
for (const f of files) hash.update(f).update(await readFile(join(OUT, f)));
const version = 'hesab-' + hash.digest('hex').slice(0, 12);
// Human-visible version (Settings screen): build date (Tehran) + short hash.
const stamp = new Date().toISOString();
await writeFile(join(OUT, 'src/core/version.js'), `export const APP_VERSION = '${version.slice(6)}';\nexport const BUILT_AT = '${stamp}';\n`);
files.push('./src/core/version.js');
let sw = await readFile(join(OUT, 'sw.js'), 'utf8');
sw = sw.replace(/const VERSION = '[^']*';/, `const VERSION = '${version}';`)
       .replace(/const PRECACHE = \[[^\]]*\];/, `const PRECACHE = ${JSON.stringify(['./', ...files])};`);
await writeFile(join(OUT, 'sw.js'), sw);
console.log(`site: ${files.length} files, ${version}`);

// Rates feed (public numbers only). Failure is not fatal: the app falls back to other sources.
try {
  const res = await fetch(FEED, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const j = await res.json();
  const data = (j.data || []).filter((r) => SYMBOLS.includes(r.symbol))
    .map(({ symbol, price, timestamp, timestamp_tehran, stale }) => ({ symbol, price, timestamp, timestamp_tehran, stale }));
  if (data.length < 3) throw new Error('feed too small');
  await mkdir(join(OUT, 'data'), { recursive: true });
  await writeFile(join(OUT, 'data/rates.json'), JSON.stringify({ meta: { unit: 'toman', fetchedAt: new Date().toISOString() }, data }));
  console.log('rates: ' + data.length + ' symbols');
} catch (e) { console.warn('rates feed skipped: ' + e.message); }
