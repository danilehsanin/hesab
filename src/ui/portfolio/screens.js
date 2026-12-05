// v3 screens: #/portfolio (holdings, return, allocation), #/holding/<accountId>, #/cashflow (12-month projection).
// Math lives in core/portfolio.js and core/cashflow.js (pure, tested). CSS scoped with .pf-.
import { h } from '../dom.js';
import { icon } from '../icons.js';
import { compact, usd as fmtUsd, money, date as fdate, fa, pct, curScale, curShort, toman as fmtToman } from '../fmt.js';
import { openSheet, toast, confirmSheet } from '../components/sheet.js';
import { seg, chips, field, textInput, amountInput, jalaliDate } from '../components/forms.js';
import { formatNumber, currencyOf } from '../../core/money.js';
import { ACCOUNT_KINDS } from '../../core/contracts.js';
import { formatMonthKey, JALALI_MONTHS, addDays } from '../../core/jalali.js';
import { portfolioSummary, holdingMetrics, allocation, validateTargets, ASSET_CLASSES, FLOW_TYPES, CF_KINDS } from '../../core/portfolio.js';
import { projectCashflow, cashFloor } from '../../core/cashflow.js';
import { projectSummary } from '../../core/realestate.js';
import { deleteAccount } from '../screens/account.js';
import { lineChart, ensureChartStyles, compactFa } from '../../report/chart.js';
import { accIcon } from '../components/rows.js';

const CLASS_COLOR = { cash: '#5B7C99', fund: '#4E9A86', fx: '#8C7BB5', gold: '#D9B878', crypto: '#C98A5E', property: '#8A6A36', equity: '#3F6FB5', investment: '#B0668F', receivable: '#7E8A97', other: '#98A0A8' };

const CSS = `
.pf-hero{background:var(--hero-bg);color:var(--hero-ink);border-radius:var(--r-xl);padding:18px;margin:0 0 14px;box-shadow:var(--shadow-lg)}
.pf-hero .label{color:var(--hero-ink-2);font-size:13px}
.pf-hero .big{font-size:28px;font-weight:800;margin:4px 0 2px;line-height:1.3}
.pf-hero .big small{font-size:14px;font-weight:600;margin-inline-start:6px;color:var(--hero-ink-2)}
.pf-hero .row2{display:flex;gap:6px 18px;flex-wrap:wrap;margin-top:10px;font-size:13px;color:var(--hero-ink-2)}
.pf-hero .row2 b{color:var(--hero-ink);font-weight:700;margin-inline-start:4px}
.pf-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:0 0 14px}
.pf-stat{background:var(--surface);border-radius:var(--r-md);padding:10px 8px;box-shadow:var(--shadow);text-align:center;min-width:0}
.pf-stat .label{font-size:11.5px;color:var(--ink-3)}
.pf-stat b{display:block;font-size:16px;font-weight:800;margin-top:3px;white-space:nowrap}
.pf-stat b.pos{color:var(--pos)} .pf-stat b.neg{color:var(--neg)}
.pf-alloc{display:flex;height:14px;border-radius:7px;overflow:hidden;margin:6px 0 12px;background:var(--surface-3);direction:rtl}
.pf-alloc i{display:block;height:100%}
.pf-arow{display:flex;align-items:center;gap:10px;padding:9px 2px;border-top:1px solid var(--line,rgba(127,127,127,.15));font-size:14px}
.pf-arow:first-of-type{border-top:0}
.pf-dot{width:11px;height:11px;border-radius:4px;flex:none}
.pf-arow .nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pf-arow .sh{font-weight:700;min-width:44px;text-align:end}
.pf-arow .am{color:var(--ink-3);font-size:12.5px;min-width:64px;text-align:end;white-space:nowrap}
.pf-note{font-size:12.5px;color:var(--ink-3);margin:2px 4px 12px}
.pf-btns{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0 0 14px}
.pf-btns .btn{width:100%}
.pf-m{display:flex;justify-content:space-between;gap:10px;padding:9px 2px;border-top:1px solid var(--line,rgba(127,127,127,.15));font-size:14px}
.pf-m:first-child{border-top:0} .pf-m span:first-child{color:var(--ink-3)} .pf-m b{white-space:nowrap}
.pf-mo{display:grid;grid-template-columns:1fr auto;gap:2px 10px;padding:11px 14px;background:var(--surface);border-radius:var(--r-md);box-shadow:var(--shadow);margin-bottom:8px}
.pf-mo .t{font-weight:700} .pf-mo .v{font-weight:700;text-align:end;white-space:nowrap}
.pf-mo .s{font-size:12.5px;color:var(--ink-3)} .pf-mo .s.e{text-align:end;white-space:nowrap}
.pf-mo.low{outline:1.5px solid var(--neg)}
.pf-warn{display:flex;gap:10px;align-items:flex-start;background:var(--neg-soft);color:var(--neg);border-radius:var(--r-md);padding:12px 14px;margin:0 0 14px;font-size:13.5px}
.pf-warn svg{width:20px;height:20px;flex:none;margin-top:1px}
.pf-warn.soft{background:var(--warn-soft);color:var(--warn)}
.pf-hint{font-size:12.5px;color:var(--ink-3);margin:-2px 4px 12px}
.pf-tiles{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0 0 14px}
.pf-chart{min-height:150px;margin:6px 0 4px}
.pf-tgt{display:grid;grid-template-columns:1fr 92px;gap:8px;align-items:center;margin-bottom:8px}
`;
function injectCss() {
  ensureChartStyles();
  if (document.getElementById('pf-css')) return;
  document.head.append(h('style', { id: 'pf-css' }, CSS));
}
const back = (ctx, to = 'home') => h('button', { class: 'icon-btn back-btn', 'aria-label': 'بازگشت', onclick: () => ctx.back(to) }, icon('back'));
const topbar = (ctx, title, { backTo = 'home', onAdd, addLabel } = {}) => h('div', { class: 'topbar' }, back(ctx, backTo), h('h1', null, title),
  onAdd ? h('button', { class: 'icon-btn', 'aria-label': addLabel || 'افزودن', onclick: onAdd }, icon('plus')) : h('span', { style: { width: '44px' } }));
const signed = (n) => (n < 0 ? '−' : n > 0 ? '+' : '') + compact(Math.abs(n));
const sgnCls = (n) => (n > 0 ? 'pos' : n < 0 ? 'neg' : '');
const pctInt = (r) => (r == null || !isFinite(r) ? '—' : formatNumber(Math.round(r * 100)) + '٪');
const mult = (m) => (m == null ? '—' : formatNumber(Math.round(m * 100) / 100, 2) + '×');
const usdSigned = (c) => (c == null ? '—' : (c < 0 ? '−' : c > 0 ? '+' : '') + fmtUsd(Math.abs(c)));
async function save(ctx, kind, obj) { try { return await ctx.store.put(kind, obj); } catch (e) { toast(e?.message || 'ذخیره نشد'); return null; } }
function errorBox(c, e) { console.error(e); c.append(h('div', { class: 'card empty' }, 'خطا در نمایش این صفحه.')); }
const stat = (label, value, cls = '') => h('div', { class: 'pf-stat' }, h('div', { class: 'label' }, label), h('b', { class: 'num sens ' + cls }, value));

function allocBar(rows) {
  return h('div', { class: 'pf-alloc', role: 'img', 'aria-label': rows.map((r) => `${r.label} ${pctInt(r.shareBp / 10000)}`).join('، ') },
    rows.filter((r) => r.shareBp > 0).map((r) => h('i', { style: { width: r.shareBp / 100 + '%', background: CLASS_COLOR[r.class] } })));
}

// =====================================================================================
// Portfolio
// =====================================================================================
export const portfolioScreen = {
  id: 'portfolio', title: 'دارایی‌ها',
  render(c, ctx) {
    injectCss();
    c.append(topbar(ctx, 'دارایی‌ها', { onAdd: () => ctx.navigate('accounts?new=1&kind=investment'), addLabel: 'دارایی تازه' }));
    try { renderPortfolio(c, ctx); } catch (e) { errorBox(c, e); }
  },
};

const estateRow = (ctx) => h('div', { class: 'list' }, h('button', { class: 'row', onclick: () => ctx.navigate('estate') }, h('div', { class: 'ico gold' }, icon('property')),
  h('div', { class: 'main' }, h('div', { class: 't' }, 'فایل‌های املاک (خرید و فروش و واسطه‌گری)'), h('div', { class: 's' }, 'سود هر فایل، سهم شرکا، کمیسیون')), icon('chevron')));

function renderPortfolio(c, ctx) {
  const today = ctx.today(), snap = ctx.snap();
  const p = portfolioSummary(snap, today);
  const targets = ctx.settings().allocTargets || {};
  const al = allocation(snap, today, { targets });
  const T = p.totals.toman, U = p.totals.usd;
  if (!p.holdings.length) {
    c.append(estateRow(ctx), h('div', { class: 'card empty' },
      h('p', null, 'هر دارایی سرمایه‌گذاری (سهم شرکت، طلا، ارز دیجیتال، ملک، صندوق) را اینجا بساز تا با بازده و ترکیب دارایی دیده شود.'),
      h('button', { class: 'btn primary', onclick: () => ctx.navigate('accounts?new=1&kind=investment') }, 'ساخت اولین دارایی')));
    return;
  }
  c.append(estateRow(ctx));
  c.append(h('section', { class: 'pf-hero' },
    h('div', { class: 'label' }, 'ارزش پرتفوی امروز'),
    h('div', { class: 'big num sens' }, formatNumber(T.value), h('small', null, 'تومان')),
    h('div', { class: 'row2' },
      U && h('span', null, 'به دلار', h('b', { class: 'num sens' }, fmtUsd(U.value))),
      h('span', null, 'سرمایه‌ی واردشده', h('b', { class: 'num sens' }, compact(T.invested))),
      h('span', null, 'سود/زیان', h('b', { class: 'num sens' }, signed(T.gain))))));
  c.append(h('div', { class: 'pf-stats' },
    stat('بازده تومانی', pctInt(T.returnPct), sgnCls(T.gain)),
    stat('IRR سالانه', T.irr == null ? '—' : pctInt(T.irr), T.irr == null ? '' : sgnCls(T.irr)),
    stat('MOIC', mult(T.moic))));
  if (U) c.append(h('div', { class: 'pf-stats' },
    stat('بازده دلاری', pctInt(U.returnPct), sgnCls(U.gain)),
    stat('IRR دلاری', U.irr == null ? '—' : pctInt(U.irr), U.irr == null ? '' : sgnCls(U.irr)),
    stat('سود دلاری', usdSigned(U.gain), sgnCls(U.gain))));
  if (T.irr == null && T.invested > 0) c.append(h('p', { class: 'pf-hint' }, 'IRR وقتی نشان داده می‌شود که حداقل ۳۰ روز از اولین سرمایه‌گذاری گذشته باشد.'));
  if (p.incomplete) c.append(h('div', { class: 'pf-warn soft' }, icon('warn'), h('div', null, 'برای بعضی ارزها نرخ ثبت نشده؛ محاسبه‌ی آن‌ها ناقص است.')));
  if (p.stale.length) c.append(h('div', { class: 'pf-warn soft' }, icon('warn'),
    h('div', null, h('b', null, 'ارزش‌گذاری کهنه: '), p.stale.map((x) => x.name).join('، '), ' — بیش از ۳ ماه ارزش جدید ثبت نشده.')));

  // Allocation
  const hasT = Object.keys(targets).length > 0;
  c.append(h('div', { class: 'section-title' }, h('span', null, 'ترکیب دارایی‌ها'),
    h('button', { class: 'btn sm', onclick: () => targetsSheet(ctx, al) }, hasT ? 'ویرایش هدف' : 'تعیین هدف')));
  const card = h('div', { class: 'card' }, allocBar(al.rows));
  for (const r of al.rows) card.append(h('div', { class: 'pf-arow' }, h('span', { class: 'pf-dot', style: { background: CLASS_COLOR[r.class] } }),
    h('span', { class: 'nm' }, r.label), r.targetBp != null && (Math.abs(r.deviationBp) >= 500
      ? h('span', { class: 'badge ' + (r.deviationBp > 0 ? 'warn' : 'neg') }, (r.deviationBp > 0 ? 'بیش از هدف ' : 'کمتر از هدف ') + pctInt(Math.abs(r.deviationBp) / 10000))
      : h('span', { class: 'faint', style: { fontSize: '12px' } }, 'هدف ' + pctInt(r.targetBp / 10000))),
    h('span', { class: 'sh num' }, pctInt(r.shareBp / 10000)), h('span', { class: 'am num sens' }, compact(r.toman))));
  card.append(h('div', { class: 'pf-m' }, h('span', null, 'جمع دارایی‌ها'), h('b', { class: 'num sens' }, formatNumber(al.total) + ' تومان' + (al.totalUsd != null ? ' ≈ ' + fmtUsd(al.totalUsd) : ''))));
  c.append(card);
  const off = al.rows.filter((r) => r.rebalanceToman != null && Math.abs(r.deviationBp) >= 500);
  if (off.length) c.append(h('p', { class: 'pf-note' }, 'برای رسیدن به هدف: ' + off.map((r) => `${r.label} ${r.rebalanceToman > 0 ? 'افزودن' : 'کاهش'} ${compact(Math.abs(r.rebalanceToman))}`).join('، ') + ' تومان.'));

  // Holdings
  c.append(h('div', { class: 'section-title' }, h('span', null, 'دارایی‌ها'), h('span', { class: 'faint', style: { fontSize: '12px', fontWeight: 500 } }, 'سود هر کدام از ابتدا')));
  c.append(h('div', { class: 'list' }, p.holdings.map((x) => {
    const a = ctx.account(x.accountId);
    return h('button', { class: 'row', onclick: () => ctx.navigate('holding/' + x.accountId) }, accIcon(a),
      h('div', { class: 'main' }, h('div', { class: 't' }, x.name),
        h('div', { class: 's' }, [ACCOUNT_KINDS[x.kind]?.label, x.toman.irr != null ? 'IRR ' + pctInt(x.toman.irr) : null, x.staleDays > 90 ? 'ارزش کهنه' : null].filter(Boolean).join(' · '))),
      h('div', { class: 'end' }, h('div', { class: 'amt num sens' }, compact(x.toman.value)),
        x.toman.invested > 0 && h('div', { class: 'amt2 num sens ' + sgnCls(x.toman.gain) }, signed(x.toman.gain) + ' (' + pctInt(x.toman.returnPct) + ')')));
  })));
  c.append(h('p', { class: 'pf-hint' }, 'سرمایه‌ی واردشده = ارزش اولیه + پول‌هایی که از حساب‌هایت به این دارایی منتقل کرده‌ای. برای سهم شرکت‌ها، ارزش را هر چند ماه یک بار در صفحه‌ی همان دارایی به‌روز کن.'));
}

function targetsSheet(ctx, al) {
  const cur = ctx.settings().allocTargets || {};
  const present = new Set([...al.rows.map((r) => r.class), ...Object.keys(cur)]);
  const classes = Object.keys(ASSET_CLASSES).filter((k) => present.has(k));
  openSheet('هدف ترکیب دارایی‌ها', (b, close) => {
    b.append(h('p', { class: 'muted', style: { margin: '0 4px 12px' } }, 'برای هر دسته چند درصد از کل دارایی‌ها را می‌خواهی؟ جمع باید ۱۰۰ باشد. اگر ترکیب واقعی ۵ درصد یا بیشتر فاصله بگیرد هشدار می‌بینی.'));
    const inputs = {};
    for (const k of classes) {
      inputs[k] = amountInput(cur[k] != null ? cur[k] / 100 : '', '٪');
      b.append(h('div', { class: 'pf-tgt' }, h('span', null, ASSET_CLASSES[k].label), inputs[k]));
    }
    b.append(h('div', { class: 'btn-row', style: { marginTop: '14px' } },
      Object.keys(cur).length > 0 && h('button', { class: 'btn danger', onclick: async () => { await ctx.store.setSettings({ allocTargets: {} }); close(); toast('هدف حذف شد'); } }, 'حذف هدف'),
      h('button', { class: 'btn primary', style: { flex: 2 }, onclick: async () => {
        const t = {};
        for (const k of classes) { const v = inputs[k].major(); if (v > 0) t[k] = Math.round(v * 100); }
        const err = validateTargets(t);
        if (err) { toast(err); return; }
        await ctx.store.setSettings({ allocTargets: t }); close(); toast('ذخیره شد');
      } }, 'ذخیره')));
  });
}

// =====================================================================================
// One holding
// =====================================================================================
export const holdingScreen = {
  id: 'holding', title: 'دارایی',
  render(c, ctx) {
    injectCss();
    const a = ctx.account(ctx.param);
    if (!a) { c.append(topbar(ctx, 'دارایی', { backTo: 'portfolio' }), h('div', { class: 'card empty' }, 'این دارایی پیدا نشد.')); return; }
    c.append(topbar(ctx, a.name, { backTo: 'portfolio' }));
    try { renderHolding(c, ctx, a); } catch (e) { errorBox(c, e); }
    c.append(h('button', { class: 'btn danger block', style: { margin: '18px 0' }, onclick: () => deleteAccount(ctx, a, () => ctx.navigate('portfolio', { replace: true })) }, 'حذف این دارایی'));
  },
};

function renderHolding(c, ctx, a) {
  const today = ctx.today(), snap = ctx.snap();
  const m = holdingMetrics(snap, a.id, today);
  const T = m.toman, U = m.usd;
  const foreign = a.currency !== 'IRT';
  c.append(h('section', { class: 'pf-hero' },
    h('div', { class: 'label' }, ACCOUNT_KINDS[a.kind]?.label + ' · ارزش امروز'),
    h('div', { class: 'big num sens' }, formatNumber(T.value), h('small', null, 'تومان')),
    h('div', { class: 'row2' },
      foreign && h('span', null, 'مقدار', h('b', { class: 'num sens' }, money(m.native.value, a.currency, ctx.customCurrencies()))),
      U && h('span', null, 'به دلار', h('b', { class: 'num sens' }, fmtUsd(U.value))),
      h('span', null, 'آخرین ارزش‌گذاری', h('b', null, m.lastValuationDate ? fdate(m.lastValuationDate) : '—')))));
  c.append(h('div', { class: 'pf-stats' },
    stat('بازده تومانی', pctInt(T.returnPct), sgnCls(T.gain)), stat('IRR سالانه', T.irr == null ? '—' : pctInt(T.irr), T.irr == null ? '' : sgnCls(T.irr)), stat('MOIC', mult(T.moic))));
  if (m.staleDays > 90) c.append(h('div', { class: 'pf-warn soft' }, icon('warn'), h('div', null, `${fa(m.staleDays)} روز از آخرین ارزش‌گذاری گذشته؛ ارزش امروز را ثبت کن.`)));
  if (m.incomplete) c.append(h('div', { class: 'pf-warn soft' }, icon('warn'), h('div', null, 'نرخ ' + a.currency + ' در بعضی تاریخ‌ها ثبت نشده؛ عددها ناقص‌اند.')));

  c.append(h('div', { class: 'pf-btns' },
    h('button', { class: 'btn primary', onclick: () => valuationSheet(ctx, a) }, 'ثبت ارزش جدید'),
    h('button', { class: 'btn', onclick: () => flowSheet(ctx, a, 'invest') }, 'پول بیشتر گذاشتم'),
    h('button', { class: 'btn', onclick: () => flowSheet(ctx, a, 'divest') }, 'برداشت یا فروش بخشی'),
    h('button', { class: 'btn', onclick: () => flowSheet(ctx, a, 'income') }, 'سود دریافتی')));

  const row = (l, v, cls = '') => h('div', { class: 'pf-m' }, h('span', null, l), h('b', { class: 'num sens ' + cls }, v));
  c.append(h('div', { class: 'section-title' }, 'خلاصه (تومان)'));
  c.append(h('div', { class: 'card' },
    row('سرمایه‌ی واردشده', formatNumber(T.invested)), row('برداشت و فروش', formatNumber(T.divested)), row('سود دریافتی', formatNumber(T.income)),
    row('سود/زیان کل', (T.gain < 0 ? '−' : T.gain > 0 ? '+' : '') + formatNumber(Math.abs(T.gain)), sgnCls(T.gain)),
    U && row('سود/زیان به دلار', usdSigned(U.gain), sgnCls(U.gain)), U && U.irr != null && row('IRR دلاری', pctInt(U.irr), sgnCls(U.irr)),
    foreign && row('سود/زیان به ' + curShort(a.currency, ctx.customCurrencies()), (m.native.gain < 0 ? '−' : '+') + money(Math.abs(m.native.gain), a.currency, ctx.customCurrencies()), sgnCls(m.native.gain))));

  // Flows
  const fl = [...m.flows].sort((x, y) => (x.date < y.date ? 1 : -1));
  c.append(h('div', { class: 'section-title' }, 'ورود و خروج پول'));
  if (!fl.length) c.append(h('div', { class: 'card empty' }, 'هنوز ورود یا خروجی ثبت نشده. ارزش اولیه به‌عنوان سرمایه‌ی شروع حساب می‌شود.'));
  else c.append(h('div', { class: 'list' }, fl.map((f) => {
    const label = f.src === 'opening' ? 'ارزش اولیه' : f.type === 'invest' ? 'سرمایه‌گذاری' : f.type === 'divest' ? 'برداشت/فروش' : 'سود دریافتی';
    return h('button', { class: 'row', disabled: f.src !== 'flow', onclick: () => f.src === 'flow' && delFlow(ctx, f.id) },
      h('div', { class: 'ico' }, icon(f.type === 'invest' ? 'arrowIn' : 'arrowOut')),
      h('div', { class: 'main' }, h('div', { class: 't' }, label), h('div', { class: 's' }, fdate(f.date) + (f.src === 'transfer' ? ' · انتقال از حساب‌ها' : ''))),
      h('div', { class: 'end' }, h('div', { class: 'amt num sens ' + (f.type === 'invest' ? '' : 'pos') }, (f.type === 'invest' ? '' : '+') + money(f.units, a.currency, ctx.customCurrencies()))));
  })));
  const vals = snap.valuations.filter((v) => v.accountId === a.id).sort((x, y) => (x.date < y.date ? 1 : -1)).slice(0, 6);
  if (vals.length) c.append(h('div', { class: 'section-title' }, 'ارزش‌گذاری‌ها'),
    h('div', { class: 'card flat' }, vals.map((v) => h('div', { class: 'pf-m' }, h('span', null, fdate(v.date)), h('b', { class: 'num sens' }, money(v.amount, a.currency, ctx.customCurrencies()))))));
  c.append(h('p', { class: 'pf-hint' }, 'سابقه‌ی ورودی‌ها از انتقال‌های واقعی بین حساب‌هایت خوانده می‌شود؛ لازم نیست دوباره وارد کنی.'));
}

async function delFlow(ctx, id) {
  const f = ctx.store.get('pfFlows', id); if (!f) return;
  if (!(await confirmSheet('حذف ردیف', 'این ردیف حذف شود؟' + (f.txId ? ' تراکنش پیوندشده‌اش هم حذف می‌شود.' : ' ارزش‌گذاری‌های ثبت‌شده دست نمی‌خورند.'), 'حذف', true))) return;
  await ctx.store.remove('pfFlows', id);
  if (f.txId) await ctx.store.remove('transactions', f.txId);
  toast('حذف شد');
}

function valuationSheet(ctx, a) {
  const scale = curScale(a.currency, ctx.customCurrencies());
  const bal = ctx.ledger.accountBalance(ctx.snap(), a.id, ctx.today());
  openSheet('ارزش جدید ' + a.name, (b, close) => {
    const amt = amountInput(bal / 10 ** scale || '', 'ارزش امروز'); const dt = jalaliDate(ctx.today());
    b.append(field('ارزش امروز (' + curShort(a.currency, ctx.customCurrencies()) + ')', amt), field('تاریخ', dt),
      h('p', { class: 'pf-hint' }, 'کل ارزش فعلی این دارایی را بنویس، نه تغییرش را. مثلاً ارزش سهم شرکت بعد از آخرین ارزش‌گذاری.'),
      h('div', { class: 'btn-row', style: { marginTop: '14px' } }, h('button', { class: 'btn primary', onclick: async () => {
        const amount = amt.units(scale); if (!(amount >= 0)) { toast('ارزش را وارد کن'); return; }
        if (await save(ctx, 'valuations', { accountId: a.id, date: dt.value(), amount })) { close(); toast('ارزش ثبت شد'); }
      } }, 'ثبت')));
  });
}

function flowSheet(ctx, a, type) {
  const scale = curScale(a.currency, ctx.customCurrencies());
  const cash = ctx.store.list('accounts').filter((x) => x.id !== a.id && x.currency === a.currency && ['cash', 'bank', 'fund'].includes(x.kind));
  let from = type === 'income' ? (cash[0]?.id || '') : (cash[0]?.id || '');
  openSheet(FLOW_TYPES[type], (b, close) => {
    const amt = amountInput('', 'مبلغ'); const dt = jalaliDate(ctx.today()); const note = textInput('', 'یادداشت (اختیاری)');
    b.append(field('مبلغ (' + curShort(a.currency, ctx.customCurrencies()) + ')', amt), field('تاریخ', dt));
    const label = type === 'invest' ? 'از کدام حساب؟' : type === 'divest' ? 'به کدام حساب؟' : 'به کدام حساب واریز شد؟';
    if (cash.length || true) b.append(field(label, chips([...cash.map((x) => ({ id: x.id, label: x.name })), { id: '', label: 'بدون حساب' }], from, (v) => { from = v; }, { wrap: true })));
    b.append(field('یادداشت', note));
    b.append(h('div', { class: 'btn-row', style: { marginTop: '14px' } }, h('button', { class: 'btn primary', onclick: async () => {
      const amount = amt.units(scale); if (!(amount > 0)) { toast('مبلغ را وارد کن'); return; }
      const date = dt.value(); const n = note.value.trim() || undefined;
      try {
        if (type !== 'income' && from) {
          // real money moved between my accounts: a transfer is the whole record (return math reads it from there)
          await ctx.store.put('transactions', type === 'invest'
            ? { type: 'transfer', status: 'posted', date, accountId: from, amount, toAccountId: a.id, toAmount: amount, note: n }
            : { type: 'transfer', status: 'posted', date, accountId: a.id, amount, toAccountId: from, toAmount: amount, note: n });
        } else if (type !== 'income') {
          const bal = ctx.ledger.accountBalance(ctx.snap(), a.id, date);
          await ctx.store.put('pfFlows', { accountId: a.id, type, date, amount, note: n });
          await ctx.store.put('valuations', { accountId: a.id, date, amount: Math.max(0, type === 'invest' ? bal + amount : bal - amount), note: 'تعدیل بعد از ' + FLOW_TYPES[type] });
        } else {
          let txId;
          if (from) txId = (await ctx.store.put('transactions', { type: 'income', status: 'posted', date, accountId: from, amount, note: n || 'سود ' + a.name })).id;
          await ctx.store.put('pfFlows', { accountId: a.id, type, date, amount, note: n, ...(txId ? { txId } : {}) });
        }
        close(); toast('ثبت شد');
      } catch (e) { toast(e?.message || 'ذخیره نشد'); }
    } }, 'ثبت')));
  });
}

// =====================================================================================
// Cash flow
// =====================================================================================
export const cashflowScreen = {
  id: 'cashflow', title: 'جریان نقدی',
  render(c, ctx) {
    injectCss();
    const cleanups = [];
    c.append(topbar(ctx, 'جریان نقدی آینده', { onAdd: () => cfSheet(ctx), addLabel: 'مورد تازه' }));
    try { renderCashflow(c, ctx, cleanups); } catch (e) { errorBox(c, e); }
    return () => cleanups.forEach((f) => f());
  },
};

const monthLabel = (mk) => JALALI_MONTHS[Number(mk.split('-')[1]) - 1];

function renderCashflow(c, ctx, cleanups) {
  const today = ctx.today(), snap = ctx.snap();
  const floor = cashFloor(snap, ctx.settings());
  const p = projectCashflow(snap, today, { months: 12, floor });
  c.append(h('section', { class: 'pf-hero' },
    h('div', { class: 'label' }, 'نقد در دسترس الان'),
    h('div', { class: 'big num sens' }, formatNumber(p.startLiquid), h('small', null, 'تومان')),
    h('div', { class: 'row2' },
      h('span', null, 'پایان ۱۲ ماه', h('b', { class: 'num sens' }, compact(p.endExpected))),
      h('span', null, 'محتاطانه', h('b', { class: 'num sens' }, compact(p.endConservative))),
      h('span', null, 'پایین‌ترین نقطه', h('b', { class: 'num sens' }, compact(p.minExpected.amount) + ' (' + fdate(p.minExpected.date) + ')')))));
  const sf = p.firstShortfall;
  if (sf) c.append(h('div', { class: 'pf-warn' + (sf.scenario === 'conservative' ? ' soft' : '') }, icon('warn'),
    h('div', null, h('b', null, `نقد در ${fdate(sf.date)} ${floor > 0 && p.minExpected.amount >= 0 ? 'از کف' : 'از صفر'} پایین می‌رود`),
      h('div', null, `${compact(sf.amount)} تومان کمبود${sf.scenario === 'conservative' ? ' (فقط در حالت محتاطانه؛ اگر دریافتی‌های احتمالی نیاید)' : ''}. `
        + 'پیش از آن تاریخ منبع نقد بساز یا پرداختی را عقب بینداز.'))));
  else c.append(h('div', { class: 'pf-warn soft', style: { background: 'var(--pos-soft)', color: 'var(--pos)' } }, icon('shield'),
    h('div', null, floor > 0 ? 'در ۱۲ ماه آینده نقد از کفِ ' + compact(floor) + ' تومان پایین نمی‌رود.' : 'در ۱۲ ماه آینده نقد منفی نمی‌شود.')));

  let scen = 'e';
  const chartBox = h('div', { class: 'pf-chart' });
  const drawChart = () => {
    chartBox.replaceChildren();
    const pts = p.months.map((m) => ({ label: monthLabel(m.monthKey), value: scen === 'e' ? m.close : m.closeCons }));
    cleanups.push(lineChart(chartBox, pts, { height: 160, format: compactFa, ariaLabel: 'نقد در پایان هر ماه' }));
  };
  c.append(h('div', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', null, 'نقد در پایان هر ماه'),
    seg([['e', 'مورد انتظار'], ['c', 'محتاطانه']], scen, (v) => { scen = v; drawChart(); })), chartBox));
  drawChart();
  c.append(h('p', { class: 'pf-hint' }, 'مورد انتظار: دریافتی‌های احتمالی به نسبت احتمالشان حساب می‌شوند. محتاطانه: فقط دریافتی‌های قطعی، و همه‌ی پرداختی‌ها.'));

  c.append(h('div', { class: 'section-title' }, h('span', null, 'ماه به ماه'),
    h('button', { class: 'btn sm', onclick: () => floorSheet(ctx, floor) }, 'کف نقد: ' + (floor > 0 ? compact(floor) : 'تعیین نشده'))));
  c.append(h('div', null, p.months.map((m) => {
    const parts = [];
    if (m.by.recurring.out + m.by.recurring.in) parts.push('تکراری');
    if (m.by.due.out + m.by.due.in) parts.push('سررسید');
    if (m.by.planned.out + m.by.planned.in) parts.push('برنامه‌ریزی‌شده');
    if (m.by.expected.out + m.by.expected.in) parts.push('مورد انتظار');
    return h('div', { class: 'pf-mo' + (m.below ? ' low' : '') },
      h('span', { class: 't' }, formatMonthKey(m.monthKey), ' ', m.below && h('span', { class: 'badge neg' }, floor > 0 && m.min >= 0 ? 'زیر کف' : 'منفی')),
      h('span', { class: 'v num sens ' + (m.close < 0 ? 'neg' : '') }, compact(m.close)),
      h('span', { class: 's num sens' }, h('span', { class: 'pos' }, '+' + compact(m.inflow)), ' ', h('span', { class: 'neg' }, '−' + compact(m.outflow))),
      h('span', { class: 's e' }, parts.join('، ') || 'بدون رویداد'));
  })));

  // Expected items
  const items = ctx.store.list('cfItems').filter((x) => !x.doneAt).sort((x, y) => (x.date < y.date ? -1 : 1));
  c.append(h('div', { class: 'section-title' }, h('span', null, 'پیش‌بینی‌های دستی (فروش ملک، هزینه‌ی پروژه…)'), h('button', { class: 'btn sm', onclick: () => cfSheet(ctx) }, '+ مورد')));
  if (!items.length) c.append(h('div', { class: 'card empty' }, 'مواردی که می‌دانی می‌آید یا باید بپردازی (مثل فروش یک واحد، قسط ساخت، مالیات) را اینجا با احتمالشان بنویس.'));
  else c.append(h('div', { class: 'list' }, items.map((x) => h('button', { class: 'row', onclick: () => cfSheet(ctx, x) },
    h('div', { class: 'ico' }, icon(x.direction === 'in' ? 'arrowIn' : 'arrowOut')),
    h('div', { class: 'main' }, h('div', { class: 't' }, x.title), h('div', { class: 's' }, [fdate(x.date), CF_KINDS[x.kind], (x.probBp ?? 10000) < 10000 ? 'احتمال ' + pctInt((x.probBp) / 10000) : 'قطعی'].join(' · '))),
    h('div', { class: 'end' }, h('div', { class: 'amt num sens ' + (x.direction === 'in' ? 'pos' : 'neg') }, (x.direction === 'in' ? '+' : '−') + money(x.amount, x.currency, ctx.customCurrencies())))))));

  // Real-estate hints: buyers still owe money
  const hints = [];
  for (const pr of snap.reProjects || []) {
    if (pr.archived) continue;
    try {
      const s = projectSummary(snap, pr.id);
      const brk = s.dealType === 'brokerage';
      const mine = brk ? s.outstanding : Math.round(s.buyerOwed * s.myShare);
      if (mine > 0 && !items.some((i) => i.projectId === pr.id && i.kind === 'sale')) hints.push({ pr, mine, cur: pr.currency, brk });
    } catch { /* ignore */ }
  }
  for (const hnt of hints) c.append(h('button', { class: 'pf-warn soft', style: { width: '100%', textAlign: 'start' }, onclick: () => cfSheet(ctx, null, { title: (hnt.brk ? 'دریافت کمیسیون ' : 'دریافت از خریداران ') + hnt.pr.name, kind: 'sale', direction: 'in', amount: hnt.mine, currency: hnt.cur, projectId: hnt.pr.id }) },
    icon('property'), h('div', null, h('b', null, hnt.pr.name + ': '), (hnt.brk ? 'کمیسیون ' + money(hnt.mine, hnt.cur, ctx.customCurrencies()) + ' (سهم تو) هنوز نیامده. زمان دریافتش را ثبت کن.' : 'خریداران هنوز ' + money(hnt.mine, hnt.cur, ctx.customCurrencies()) + ' (سهم تو) بدهکارند. زمان دریافتش را ثبت کن.'))));
}

function floorSheet(ctx, cur) {
  openSheet('کف نقد', (b, close) => {
    const amt = amountInput(cur > 0 ? cur : '', 'تومان');
    b.append(h('p', { class: 'muted', style: { margin: '0 4px 12px' } }, 'حداقل نقدی که همیشه می‌خواهی داشته باشی (مثلاً خرج چند ماه). اگر پیش‌بینی از آن پایین‌تر برود هشدار می‌بینی. اگر خالی بگذاری، هدف «کف نقد» در اهداف استفاده می‌شود.'),
      field('کف نقد (تومان)', amt),
      h('div', { class: 'btn-row', style: { marginTop: '14px' } }, h('button', { class: 'btn primary', onclick: async () => {
        const v = amt.units(0); await ctx.store.setSettings({ cashFloor: v > 0 ? v : null }); close(); toast('ذخیره شد');
      } }, 'ذخیره')));
  });
}

function cfSheet(ctx, existing, preset = {}) {
  const e = existing || { direction: 'out', kind: 'cost', probBp: 10000, currency: 'IRT', ...preset };
  let direction = e.direction, kind = e.kind, probBp = e.probBp ?? 10000, currency = e.currency, projectId = e.projectId || '';
  const cust = ctx.customCurrencies();
  const curs = [...new Set(['IRT', 'USD', currency])];
  const projects = ctx.store.list('reProjects');
  openSheet(existing ? 'ویرایش مورد' : 'پیش‌بینی تازه', (b, close) => {
    const title = textInput(e.title || '', 'مثلاً فروش واحد ۳');
    const amt = amountInput(e.amount != null ? e.amount / 10 ** curScale(currency, cust) : '', 'مبلغ');
    const dt = jalaliDate(e.date || addDays(ctx.today(), 30));
    b.append(field('عنوان', title),
      field('جهت', seg([['in', 'دریافتی'], ['out', 'پرداختی']], direction, (v) => { direction = v; })),
      field('نوع', chips(Object.entries(CF_KINDS).map(([id, label]) => ({ id, label })), kind, (v) => { kind = v; }, { wrap: true })),
      field('واحد', chips(curs.map((x) => ({ id: x, label: curShort(x, cust) })), currency, (v) => { currency = v; }, { wrap: true })),
      field('مبلغ', amt), field('تاریخ', dt),
      field('چقدر مطمئنی؟', seg([[10000, 'قطعی'], [7500, '۷۵٪'], [5000, '۵۰٪'], [2500, '۲۵٪']], probBp, (v) => { probBp = v; })));
    if (projects.length) b.append(field('پروژه‌ی ملکی (اختیاری)', chips([{ id: '', label: 'هیچ' }, ...projects.map((x) => ({ id: x.id, label: x.name }))], projectId, (v) => { projectId = v; }, { wrap: true })));
    b.append(h('div', { class: 'btn-row', style: { marginTop: '14px' } },
      existing && h('button', { class: 'btn danger', onclick: async () => {
        if (!(await confirmSheet('حذف', 'این مورد حذف شود؟', 'حذف', true))) return;
        await ctx.store.remove('cfItems', existing.id); close(); toast('حذف شد');
      } }, 'حذف'),
      existing && h('button', { class: 'btn', onclick: async () => { await ctx.store.put('cfItems', { id: existing.id, doneAt: new Date().toISOString() }); close(); toast('انجام‌شده علامت خورد'); } }, 'انجام شد'),
      h('button', { class: 'btn primary', style: { flex: 2 }, onclick: async () => {
        const amount = amt.units(curScale(currency, cust));
        if (!(amount > 0)) { toast('مبلغ را وارد کن'); return; }
        const obj = { ...(existing ? { id: existing.id } : {}), title: title.value.trim(), direction, kind, currency, amount, date: dt.value(), probBp };
        obj.projectId = projectId || undefined;
        if (await save(ctx, 'cfItems', obj)) { close(); toast('ذخیره شد'); }
      } }, 'ذخیره')));
  });
}

// =====================================================================================
// Home: alert + tiles
// =====================================================================================
export function pfAlerts(ctx) {
  injectCss();
  const out = [];
  try {
    const snap = ctx.snap(), today = ctx.today();
    if (!(snap.cfItems?.length || snap.recurring?.length || snap.dues?.length || snap.transactions?.some((t) => t.status === 'planned'))) return out;
    const p = projectCashflow(snap, today, { months: 12, floor: cashFloor(snap, ctx.settings()) });
    if (p.firstShortfall && p.firstShortfall.scenario === 'expected') out.push(h('button', { class: 'alert', onclick: () => ctx.navigate('cashflow') }, icon('warn'),
      h('div', { class: 'main' }, h('b', null, 'کمبود نقد در پیش‌بینی'), `${fdate(p.firstShortfall.date)}: ${compact(p.firstShortfall.amount)} تومان کمتر از حد لازم`), icon('chevron')));
  } catch (e) { console.warn('pf alerts', e); }
  return out;
}

export function pfTiles(ctx) {
  injectCss();
  let irr = null;
  try { const s = portfolioSummary(ctx.snap(), ctx.today()); irr = s.totals.toman?.returnPct; } catch (e) { console.warn('pf tiles', e); }
  const tile = (to, ic, label, sub) => h('button', { class: 'pl-tile', onclick: () => ctx.navigate(to) }, icon(ic), h('span', null, label), sub && h('span', { class: 'faint num', style: { fontSize: '11.5px', fontWeight: 500 } }, sub));
  return h('div', { class: 'pf-tiles' },
    tile('portfolio', 'investment', 'پرتفوی', irr != null && irr !== 0 ? 'بازده ' + pctInt(irr) : null),
    tile('cashflow', 'calendar', 'جریان نقدی ۱۲ ماه'));
}

export const PF_SCREENS = { portfolio: portfolioScreen, holding: holdingScreen, cashflow: cashflowScreen };
