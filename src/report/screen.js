// Monthly report screen (thread C). Mounted by B's router: render(container, {store, navigate}) -> cleanup.
// Reads data only through store.snapshot()/subscribe() (DECISIONS T6). No network, no storage of its own
// except remembering the last viewed month in sessionStorage (best effort).
import { monthlyReport, monthlyHistory } from './monthly.js';
import { barChart, ensureChartStyles, compactFa } from './chart.js';
import { toCsv, csvFileName } from './csv.js';
import { monthKeyOf, todayIso, addMonths, formatMonthKey, JALALI_MONTHS, toFaDigits } from '../core/jalali.js';
import { formatNumber } from '../core/money.js';

const h = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'style') n.style.cssText = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) n.append(c.nodeType ? c : String(c));
  return n;
};
const toman = (n) => formatNumber(n);
const pctText = (x, digits = 0) => (x === null || x === undefined || !isFinite(x) ? '—' : `${formatNumber(Math.abs(x) * 100, digits)}٪`);
const monthName = (key) => JALALI_MONTHS[Number(key.split('-')[1]) - 1];

/** Delta chip. goodWhenUp=false for expenses (spending more is shown as warning). */
function deltaChip(pct, absDelta, prevKey, goodWhenUp = true) {
  if (pct === null || pct === undefined) {
    return absDelta ? h('span', { class: 'rpt-chip rpt-chip-n' }, `ماه قبل: ۰`) : h('span', { class: 'rpt-chip rpt-chip-n' }, 'بدون تغییر');
  }
  if (Math.abs(pct) < 0.005) return h('span', { class: 'rpt-chip rpt-chip-n' }, `مثل ${monthName(prevKey)}`);
  const up = pct > 0, good = up === goodWhenUp;
  return h('span', { class: `rpt-chip ${good ? 'rpt-chip-g' : 'rpt-chip-b'}`, title: `نسبت به ${monthName(prevKey)}` },
    `${up ? '▲' : '▼'} ${pctText(pct)} `, h('span', { class: 'rpt-chip-sub' }, `نسبت به ${monthName(prevKey)}`));
}

function amount(n, cls = '') {
  return h('span', { class: 'rpt-amt ' + cls }, toman(n), h('span', { class: 'rpt-unit' }, ' تومان'));
}

function listRows(rows, { max, prevKey, goodWhenUp, showShare }) {
  return h('ul', { class: 'rpt-list' }, rows.map((r) => {
    const w = max > 0 ? Math.max(r.toman > 0 ? 2 : 0, (r.toman / max) * 100) : 0;
    const pw = max > 0 ? Math.min(100, (r.prevToman / max) * 100) : 0;
    let delta = null;
    if (r.prevToman > 0) {
      const p = (r.toman - r.prevToman) / r.prevToman;
      if (Math.abs(p) >= 0.005) delta = h('span', { class: `rpt-mini ${(p > 0) === goodWhenUp ? 'rpt-g' : 'rpt-b'}` }, `${p > 0 ? '▲' : '▼'} ${pctText(p)}`);
    } else if (r.toman > 0) delta = h('span', { class: 'rpt-mini rpt-n' }, 'جدید');
    return h('li', { class: 'rpt-row' },
      h('div', { class: 'rpt-row-top' },
        h('span', { class: 'rpt-row-name' }, r.name),
        h('span', { class: 'rpt-row-val' }, toman(r.toman))),
      h('div', { class: 'rpt-track', 'aria-hidden': 'true' },
        pw > 0 ? h('span', { class: 'rpt-prevmark', style: `inset-inline-start:${pw}%` }) : null,
        h('span', { class: 'rpt-fill', style: `width:${w}%` })),
      h('div', { class: 'rpt-row-sub' },
        showShare ? h('span', {}, `${pctText(r.share)} از کل خرج`) : h('span', {}, ''),
        h('span', { class: 'rpt-row-prev' }, `${monthName(prevKey)}: ${toman(r.prevToman)}`, delta ? ' ' : '', delta)));
  }));
}

async function copyText(text) {
  try { if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; } } catch { /* fall through */ }
  try {
    const ta = h('textarea', { style: 'position:fixed;opacity:0;inset:0', readonly: true }); ta.value = text;
    document.body.append(ta); ta.select(); ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy'); ta.remove(); return ok;
  } catch { return false; }
}

/** Share sheet (iOS: "Save to Files") -> <a download> -> caller shows copy fallback. */
async function saveCsv(text, filename) {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  try {
    const file = new File([blob], filename, { type: 'text/csv' });
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: filename }); return 'shared'; }
  } catch (e) { if (e?.name === 'AbortError') return 'cancelled'; }
  try {
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: filename, style: 'display:none' });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return 'download';
  } catch { return 'failed'; }
}

function exportCard(getSnap, monthKey) {
  const status = h('p', { class: 'rpt-note', 'aria-live': 'polite' });
  const copyBtn = h('button', { class: 'rpt-btn rpt-btn-ghost', type: 'button', hidden: true }, 'کپی متن CSV');
  let lastText = '';
  copyBtn.addEventListener('click', async () => {
    status.textContent = (await copyText(lastText)) ? 'کپی شد. در Notes یا اکسل بچسبانید.' : 'کپی ممکن نشد.';
  });
  const run = async (scope) => {
    const key = scope === 'month' ? monthKey : undefined;
    lastText = toCsv(getSnap(), { monthKey: key });
    status.textContent = '';
    // Prefer the app-wide file helper (B, T5): share sheet / download / copy sheet. Fallback keeps this screen standalone.
    let shared = null;
    try { shared = await import('../ui/components/save-file.js'); } catch { /* standalone */ }
    if (shared?.saveFile) {
      const res = await shared.saveFile(csvFileName(key), lastText, 'text/csv;charset=utf-8');
      if (res === 'downloaded') status.textContent = 'فایل ذخیره شد.';
      return;
    }
    const res = await saveCsv(lastText, csvFileName(key));
    copyBtn.hidden = false;
    status.textContent = res === 'shared' ? 'فایل آماده شد.' : res === 'cancelled' ? '' :
      'اگر فایل ذخیره نشد، متن را کپی کنید.';
  };
  return h('section', { class: 'rpt-card' },
    h('h3', { class: 'rpt-h' }, 'خروجی اکسل (CSV)'),
    h('div', { class: 'rpt-btns' },
      h('button', { class: 'rpt-btn', type: 'button', onclick: () => run('month') }, `${monthName(monthKey)}`),
      h('button', { class: 'rpt-btn', type: 'button', onclick: () => run('all') }, 'همه‌ی تراکنش‌ها'),
      copyBtn),
    status);
}

function renderReport(root, snap, monthKey, getSnap, setMonth, cleanups) {
  const r = monthlyReport(snap, monthKey);
  const thisMonth = monthKeyOf(todayIso());
  const prevKey = r.prev.monthKey;

  const nav = h('div', { class: 'rpt-nav' },
    h('button', { class: 'rpt-navbtn', type: 'button', 'aria-label': 'ماه قبل', onclick: () => setMonth(addMonths(monthKey, -1)) }, '›'),
    h('div', { class: 'rpt-month' }, formatMonthKey(monthKey), monthKey === thisMonth ? h('span', { class: 'rpt-now' }, 'این ماه') : null),
    h('button', { class: 'rpt-navbtn', type: 'button', 'aria-label': 'ماه بعد', disabled: monthKey >= thisMonth, onclick: () => setMonth(addMonths(monthKey, 1)) }, '‹'));

  const parts = [nav];
  if (r.missingCurrencies.length) {
    parts.push(h('div', { class: 'rpt-warn', role: 'status' },
      `برای ${r.missingCurrencies.join('، ')} نرخ ثبت نشده؛ تراکنش‌های این ارز در جمع‌ها نیامده‌اند.`));
  }

  if (r.txCount === 0 && r.prev.incomeToman === 0 && r.prev.expenseToman === 0) {
    parts.push(h('div', { class: 'rpt-empty' },
      h('div', { class: 'rpt-empty-t' }, `در ${formatMonthKey(monthKey)} تراکنشی ثبت نشده`),
      h('p', {}, 'بعد از ثبت درآمد یا خرج، گزارش این‌جا ساخته می‌شود.')));
    root.replaceChildren(...parts);
    return;
  }

  // Hero: savings this month
  const sr = r.savingsRate;
  parts.push(h('section', { class: 'rpt-hero' },
    h('div', { class: 'rpt-hero-l' }, r.net >= 0 ? 'پس‌انداز این ماه' : 'کسری این ماه'),
    h('div', { class: 'rpt-hero-v' + (r.net < 0 ? ' rpt-b' : '') }, (r.net < 0 ? '−' : ''), toman(Math.abs(r.net)), h('span', { class: 'rpt-unit' }, ' تومان')),
    h('div', { class: 'rpt-hero-meta' },
      h('span', { class: 'rpt-pill' + (sr !== null && sr < 0 ? ' rpt-pill-b' : '') },
        'نرخ پس‌انداز ', h('b', {}, sr === null ? '—' : (sr < 0 ? '−' : '') + pctText(sr))),
      h('span', { class: 'rpt-hero-prev' }, `${monthName(prevKey)}: ${r.prev.savingsRate === null ? '—' : (r.prev.savingsRate < 0 ? '−' : '') + pctText(r.prev.savingsRate)}`))));

  parts.push(h('div', { class: 'rpt-tiles' },
    h('section', { class: 'rpt-tile' },
      h('div', { class: 'rpt-tile-l' }, h('span', { class: 'rpt-dot rpt-dot-in' }), 'درآمد و برداشت'),
      amount(r.incomeToman),
      deltaChip(r.delta.incomePct, r.delta.income, prevKey, true)),
    h('section', { class: 'rpt-tile' },
      h('div', { class: 'rpt-tile-l' }, h('span', { class: 'rpt-dot rpt-dot-out' }), 'خرج'),
      amount(r.expenseToman),
      deltaChip(r.delta.expensePct, r.delta.expense, prevKey, false))));

  // Trend: last 6 months income vs expense
  const hist = monthlyHistory(snap, monthKey, 6);
  const chartBox = h('div', { class: 'rpt-chart' });
  parts.push(h('section', { class: 'rpt-card' },
    h('div', { class: 'rpt-h-row' },
      h('h3', { class: 'rpt-h' }, 'شش ماه اخیر'),
      h('div', { class: 'rpt-legend' },
        h('span', {}, h('span', { class: 'rpt-dot rpt-dot-in' }), 'درآمد'),
        h('span', {}, h('span', { class: 'rpt-dot rpt-dot-out' }), 'خرج'))),
    chartBox));

  if (r.bySource.length) {
    const max = Math.max(...r.bySource.map((x) => Math.max(x.toman, x.prevToman)));
    parts.push(h('section', { class: 'rpt-card rpt-src' },
      h('h3', { class: 'rpt-h' }, 'برداشت از هر شرکت و منبع'),
      listRows(r.bySource, { max, prevKey, goodWhenUp: true, showShare: false })));
  }
  if (r.byCategory.length) {
    const max = Math.max(...r.byCategory.map((x) => Math.max(x.toman, x.prevToman)));
    parts.push(h('section', { class: 'rpt-card rpt-cat' },
      h('h3', { class: 'rpt-h' }, 'خرج بر اساس دسته'),
      listRows(r.byCategory, { max, prevKey, goodWhenUp: false, showShare: true }),
      h('p', { class: 'rpt-note' }, 'خط کوچک روی هر نوار = مقدار ماه قبل.')));
  }
  if (r.estimatedCount) {
    parts.push(h('p', { class: 'rpt-note' }, `${toFaDigits(r.estimatedCount)} تراکنش با نرخ تخمینی (نزدیک‌ترین نرخ بعد از تاریخ) تبدیل شد.`));
  }
  parts.push(exportCard(getSnap, monthKey));
  root.replaceChildren(...parts);

  const curIdx = hist.length - 1;
  cleanups.push(barChart(chartBox, hist.map((m) => ({ label: monthName(m.monthKey), values: [m.incomeToman, m.expenseToman] })), {
    series: [{ name: 'درآمد', color: 'var(--rpt-in)' }, { name: 'خرج', color: 'var(--rpt-out)' }],
    height: 170, format: compactFa, highlight: curIdx,
    ariaLabel: hist.map((m) => `${monthName(m.monthKey)}: درآمد ${compactFa(m.incomeToman)}، خرج ${compactFa(m.expenseToman)}`).join('؛ '),
  }));
}

const SS_KEY = 'hesab.report.month';
export const reportScreen = {
  id: 'report',
  title: 'گزارش',
  render(container, { store } = {}) {
    ensureChartStyles();
    ensureStyles();
    const root = h('div', { class: 'rpt', dir: 'rtl' });
    container.replaceChildren(root);
    let monthKey = monthKeyOf(todayIso());
    try { const s = sessionStorage.getItem(SS_KEY); if (s && /^\d{4}-\d{2}$/.test(s) && s <= monthKey) monthKey = s; } catch { /* ignore */ }
    let cleanups = [];
    const getSnap = () => store.snapshot();
    const draw = () => {
      cleanups.forEach((f) => f()); cleanups = [];
      try { renderReport(root, getSnap(), monthKey, getSnap, setMonth, cleanups); } catch (e) {
        console.error(e);
        root.replaceChildren(h('div', { class: 'rpt-warn' }, 'ساخت گزارش با خطا روبه‌رو شد.'));
      }
    };
    function setMonth(k) { monthKey = k; try { sessionStorage.setItem(SS_KEY, k); } catch { /* ignore */ } draw(); }
    draw();
    let pending = 0;
    const unsub = store.subscribe?.((c) => {
      if (c?.op === 'lock' || (store.isUnlocked && !store.isUnlocked())) return; // B's router handles the lock screen
      cancelAnimationFrame(pending); pending = requestAnimationFrame(draw);
    });
    return () => { cancelAnimationFrame(pending); unsub?.(); cleanups.forEach((f) => f()); };
  },
};
export default reportScreen;

// ---- styles (scoped under .rpt; consume B's tokens when present, fall back otherwise) ----
const CSS = `
.rpt{--rpt-bg:var(--surface,#fff);--rpt-bg2:var(--surface-2,#f4f5f7);--rpt-text:var(--ink,#14161a);--rpt-muted:var(--ink-2,#6b7280);
  --rpt-border:var(--line,rgba(20,22,26,.08));--rpt-in:var(--pos,#0f9d6b);--rpt-out:var(--neg,#e0533d);--rpt-accent:var(--accent,#3a5bd9);
  --rpt-warn-bg:var(--warn-soft,#fff4e0);--rpt-warn:var(--warn,#8a5a00);--rpt-on-accent:var(--on-accent,#fff);
  --rc-muted:var(--ink-3,var(--rpt-muted));--rc-text:var(--rpt-text);--rc-bg:var(--rpt-bg);
  color:var(--rpt-text);display:flex;flex-direction:column;gap:12px;padding:4px 0 24px;font-variant-numeric:tabular-nums}
@media (prefers-color-scheme:dark){.rpt{--rpt-bg:var(--surface,#17191d);--rpt-bg2:var(--surface-2,#202329);--rpt-text:var(--ink,#eef0f3);
  --rpt-muted:var(--ink-2,#9aa1ab);--rpt-border:var(--line,rgba(255,255,255,.08));--rpt-in:var(--pos,#34c48b);--rpt-out:var(--neg,#ff7a63);
  --rpt-accent:var(--accent,#7d97ff);--rpt-warn-bg:var(--warn-soft,#3a2c10);--rpt-warn:var(--warn,#ffcf7a);--rpt-on-accent:var(--on-accent,#0d0e10)}}
.rpt *{box-sizing:border-box}
.rpt-nav{display:flex;align-items:center;justify-content:space-between;gap:8px}
.rpt-navbtn{min-width:44px;height:44px;border-radius:14px;border:1px solid var(--rpt-border);background:var(--rpt-bg);color:var(--rpt-text);
  font:inherit;font-size:24px;line-height:1;cursor:pointer}
.rpt-navbtn:disabled{opacity:.3;cursor:default}
.rpt-month{font-size:18px;font-weight:700;display:flex;align-items:center;gap:8px}
.rpt-now{font-size:11px;font-weight:600;color:var(--rpt-accent);background:color-mix(in srgb,var(--rpt-accent) 12%,transparent);padding:3px 8px;border-radius:99px}
.rpt-hero{background:var(--rpt-bg);border:1px solid var(--rpt-border);border-radius:20px;padding:18px 18px 16px}
.rpt-hero-l{font-size:13px;color:var(--rpt-muted)}
.rpt-hero-v{font-size:32px;font-weight:800;letter-spacing:-.5px;margin:4px 0 10px;line-height:1.25}
.rpt-hero-v .rpt-unit{font-size:14px;font-weight:500;color:var(--rpt-muted)}
.rpt-hero-meta{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.rpt-pill{font-size:13px;background:color-mix(in srgb,var(--rpt-in) 13%,transparent);color:var(--rpt-in);padding:5px 10px;border-radius:99px}
.rpt-pill b{font-weight:800}
.rpt-pill-b{background:color-mix(in srgb,var(--rpt-out) 13%,transparent);color:var(--rpt-out)}
.rpt-hero-prev{font-size:12px;color:var(--rpt-muted)}
.rpt-tiles{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.rpt-tile{background:var(--rpt-bg);border:1px solid var(--rpt-border);border-radius:18px;padding:14px;display:flex;flex-direction:column;gap:6px;min-width:0}
.rpt-tile-l{font-size:12.5px;color:var(--rpt-muted);display:flex;align-items:center;gap:6px}
.rpt-amt{font-size:17px;font-weight:700;overflow-wrap:anywhere}
.rpt-unit{font-size:11px;font-weight:500;color:var(--rpt-muted)}
.rpt-dot{display:inline-block;width:8px;height:8px;border-radius:3px;margin-inline-end:5px;vertical-align:middle}
.rpt-dot-in{background:var(--rpt-in)} .rpt-dot-out{background:var(--rpt-out)}
.rpt-chip{align-self:flex-start;font-size:11.5px;font-weight:600;padding:3px 8px;border-radius:99px;background:var(--rpt-bg2);color:var(--rpt-muted)}
.rpt-chip-sub{font-weight:400;opacity:.8}
.rpt-chip-g{color:var(--rpt-in);background:color-mix(in srgb,var(--rpt-in) 12%,transparent)}
.rpt-chip-b{color:var(--rpt-out);background:color-mix(in srgb,var(--rpt-out) 12%,transparent)}
.rpt-card{background:var(--rpt-bg);border:1px solid var(--rpt-border);border-radius:20px;padding:16px}
.rpt-h{margin:0 0 12px;font-size:15px;font-weight:700}
.rpt-h-row{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
.rpt-legend{display:flex;gap:12px;font-size:12px;color:var(--rpt-muted)}
.rpt-chart{width:100%;min-height:170px}
.rpt-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:14px}
.rpt-row-top{display:flex;justify-content:space-between;gap:10px;font-size:14px}
.rpt-row-name{font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rpt-row-val{font-weight:700;white-space:nowrap}
.rpt-track{position:relative;height:8px;border-radius:99px;background:var(--rpt-bg2);margin:7px 0 5px;overflow:visible}
.rpt-fill{position:absolute;inset-block:0;inset-inline-start:0;border-radius:99px}
.rpt-src .rpt-fill{background:var(--rpt-in)} .rpt-cat .rpt-fill{background:var(--rpt-out)}
.rpt-prevmark{position:absolute;top:-3px;bottom:-3px;width:2px;margin-inline-start:-1px;border-radius:2px;background:var(--rpt-text);opacity:.55;z-index:1}
.rpt-row-sub{display:flex;justify-content:space-between;gap:8px;font-size:11.5px;color:var(--rpt-muted)}
.rpt-mini{font-weight:700}
.rpt-g{color:var(--rpt-in)} .rpt-b{color:var(--rpt-out)} .rpt-n{color:var(--rpt-accent)}
.rpt-btns{display:flex;flex-wrap:wrap;gap:8px}
.rpt-btn{min-height:44px;padding:0 16px;border-radius:14px;border:0;background:var(--rpt-accent);color:var(--rpt-on-accent);font:inherit;font-size:14px;font-weight:600;cursor:pointer;flex:1 1 auto}
.rpt-btn-ghost{background:var(--rpt-bg2);color:var(--rpt-text)}
.rpt-btn[hidden]{display:none}
.rpt-note{margin:8px 2px 0;font-size:12px;color:var(--rpt-muted)}
.rpt-note:empty{display:none}
.rpt-warn{background:var(--rpt-warn-bg);color:var(--rpt-warn);border-radius:14px;padding:10px 12px;font-size:13px}
.rpt-empty{text-align:center;padding:48px 16px;color:var(--rpt-muted)}
.rpt-empty-t{font-size:16px;font-weight:700;color:var(--rpt-text);margin-bottom:6px}
`;
function ensureStyles() {
  if (document.getElementById('rpt-style')) return;
  const s = document.createElement('style'); s.id = 'rpt-style'; s.textContent = CSS; document.head.append(s);
}
