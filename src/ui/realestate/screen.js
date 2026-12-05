// Real-estate section (dealer model): #/estate (list of deals) and #/estate/<id> (one deal). Owner: thread A.
// A deal is either 'capital' (bought with own/partner money) or 'brokerage' (commission only). See core/realestate.js.
// Uses B's helpers and CSS classes; extra CSS is injected below (scoped with .re-).
import { h } from '../dom.js';
import { icon } from '../icons.js';
import { money, compact, date as fdate, fa, relDay, curScale } from '../fmt.js';
import { openSheet, toast, confirmSheet } from '../components/sheet.js';
import { seg, chips, field, textInput, amountInput, select, jalaliDate, toggle } from '../components/forms.js';
import { formatNumber, CURRENCIES } from '../../core/money.js';
import { ACCOUNT_KINDS } from '../../core/contracts.js';
import {
  projectSummary, portfolio, syncProjectValuation, PROJECT_STATUS, CAPITAL_STATUS, BROKERAGE_STATUS, DEAL_TYPES, UNIT_STATUS, ENTRY_TYPES, COST_CATEGORIES,
  DEAL_COST_CATEGORIES, BROKERAGE_COST_CATEGORIES, CAPITAL_ENTRY_TYPES, BROKERAGE_ENTRY_TYPES, dealTypeOf,
  pctToBp, newPartnerId, splitByShare, BP,
} from '../../core/realestate.js';
import { registryOf, SELF_ID, officeLedger } from '../../core/office.js';
import { restoreArchived } from '../../core/restore.js';

const CSS = `
.re-stats{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:0 0 14px}
.re-stat{background:var(--surface);border-radius:var(--r-md);padding:12px 14px;box-shadow:var(--shadow);min-width:0}
.re-stat .label{font-size:12px}
.re-stat b{display:block;font-size:17px;font-weight:800;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.re-stat small{display:block;color:var(--ink-3);font-size:12px;margin-top:2px}
.re-stat.wide{grid-column:1/-1}
.re-hero{background:var(--hero-bg);color:var(--hero-ink);border-radius:var(--r-xl);padding:18px;margin:0 0 14px;box-shadow:var(--shadow-lg)}
.re-hero .label{color:var(--hero-ink-2)}
.re-hero .big{font-size:28px;font-weight:800;margin:4px 0 2px}
.re-hero .row2{display:flex;gap:18px;flex-wrap:wrap;margin-top:10px;font-size:13px;color:var(--hero-ink-2)}
.re-hero .row2 b{color:var(--hero-ink);font-weight:700;margin-inline-start:4px}
.re-bar{height:6px;border-radius:3px;background:var(--surface-3);overflow:hidden;margin-top:6px}
.re-bar i{display:block;height:100%;background:var(--accent)}
.re-partner{display:grid;grid-template-columns:1fr 92px 36px;gap:8px;align-items:center;margin-bottom:8px}
.re-partner .input{min-width:0}
.neg{color:var(--neg)}
`;
function injectCss() {
  if (document.getElementById('re-css')) return;
  document.head.append(h('style', { id: 're-css' }, CSS));
}

const pctText = (share) => formatNumber(Math.round(share * 10000) / 100, 2) + '٪';
const amt = (units, cur, ctx) => money(units, cur, ctx.customCurrencies());
const short = (units, cur, ctx) => (units < 0 ? '−' : '') + (cur === 'IRT' ? compact(Math.abs(units)) : amt(Math.abs(units), cur, ctx));
const signed = short;
const isLiq = (a) => !a.archived && (a.liquid ?? ACCOUNT_KINDS[a.kind]?.liquid);
const stat = (label, value, sub, cls = '') => h('div', { class: 're-stat ' + cls }, h('div', { class: 'label' }, label), h('b', { class: 'num sens' }, value), sub && h('small', null, sub));
const selfOf = (p) => (p.partners || []).find((x) => x.self);
const daysText = (d) => (d == null ? '—' : d >= 60 ? fa(Math.round(d / 30)) + ' ماه' : fa(d) + ' روز');

async function sync(ctx, projectId) {
  try { await syncProjectValuation(ctx.store, projectId, ctx.today()); } catch (e) { console.warn('re sync', e); }
}
async function ensureCommissionSource(S) {
  const ex = S.list('sources').find((x) => !x.archived && x.name === 'کمیسیون املاک');
  return ex || S.put('sources', { name: 'کمیسیون املاک', kind: 'property' });
}
const pairsOf = (S, e) => S.list('reEntries').filter((x) => x.forEntryId === e.id);
async function removeEntryDeep(S, e) {
  for (const q of pairsOf(S, e)) await removeEntryDeep(S, q);
  if (e.txId && S.get('transactions', e.txId)) await S.remove('transactions', e.txId);
  await S.remove('reEntries', e.id);
}

export const realEstateScreen = {
  id: 'estate', title: 'املاک',
  render(c, ctx) {
    injectCss();
    if (ctx.param === 'office') return renderOffice(c, ctx);
    if (ctx.param) return renderProject(c, ctx, ctx.param);
    return renderList(c, ctx);
  },
};
export default realEstateScreen;

// ---------------- list ----------------
function renderList(c, ctx) {
  const snap = ctx.snap();
  const { items, totals } = portfolio(snap, ctx.today());
  c.append(h('div', { class: 'topbar' },
    h('button', { class: 'icon-btn back-btn', 'aria-label': 'بازگشت', onclick: () => ctx.back('portfolio') }, icon('back')),
    h('h1', null, 'فایل‌های املاک'),
    h('button', { class: 'icon-btn', 'aria-label': 'فایل جدید', onclick: () => projectSheet(ctx) }, icon('plus'))));

  if (!items.length) {
    c.append(h('div', { class: 'card empty' },
      h('p', null, 'هر فایل را این‌جا ثبت کن: یا خرید و فروش با پول خودت (و شرکا)، یا فقط واسطه‌گری و کمیسیون. سود هر فایل، سهم تو و سرمایه‌ی درگیر خودکار حساب می‌شود.'),
      h('button', { class: 'btn primary', onclick: () => projectSheet(ctx) }, 'ثبت اولین فایل')));
    return;
  }
  const irt = totals.IRT;
  if (irt) c.append(h('div', { class: 're-hero' },
    h('div', { class: 'label' }, 'سرمایه‌ی من که الان در فایل‌ها درگیر است'),
    h('div', { class: 'big num sens' }, compact(irt.capitalTied), h('small', { style: { fontSize: '14px', marginInlineStart: '6px' } }, 'تومان')),
    h('div', { class: 'row2' },
      h('span', null, 'ارزش سهم من', h('b', { class: 'num sens' }, short(irt.myEquity, 'IRT', ctx))),
      h('span', null, 'سود پیش‌بینی', h('b', { class: 'num sens' }, signed(irt.myProfit, 'IRT', ctx))),
      (irt.commissionReceived || irt.commissionOutstanding || irt.commissionForecast) && h('span', null, 'کمیسیون دریافتی', h('b', { class: 'num sens' }, short(irt.commissionReceived, 'IRT', ctx))),
      irt.commissionOutstanding > 0 && h('span', null, 'کمیسیون در راه', h('b', { class: 'num sens' }, short(irt.commissionOutstanding, 'IRT', ctx))),
      irt.commissionForecast > 0 && h('span', null, 'در مذاکره', h('b', { class: 'num sens' }, short(irt.commissionForecast, 'IRT', ctx))))));

  if (items.some((s) => s.partners.length > 1 || !s.me)) c.append(h('div', { class: 'list', style: { marginBottom: '14px' } }, h('button', { class: 'row', onclick: () => ctx.navigate('estate/office') }, h('div', { class: 'ico' }, icon('people')),
    h('div', { class: 'main' }, h('div', { class: 't' }, 'حساب دفتر و شرکا'), h('div', { class: 's' }, 'چه کسی چقدر پرداخت کرده، سهم سود، تسویه بین شرکا')), icon('chevron'))));
  const addBtn = h('button', { class: 'btn primary block', style: { margin: '0 0 14px' }, onclick: () => projectSheet(ctx) }, icon('plus'), 'ملک یا فایل جدید');
  c.append(addBtn);
  const groups = [['active', items.filter((s) => !s.done)], ['done', items.filter((s) => s.done)]];
  for (const [g, list] of groups) {
    if (!list.length) continue;
    c.append(h('div', { class: 'section-title' }, g === 'active' ? 'فایل‌های جاری' : 'بسته‌شده'));
    c.append(h('div', { class: 'list' }, list.map((s) => {
      const brk = s.dealType === 'brokerage';
      const sub = brk
        ? ['واسطه‌گری', PROJECT_STATUS[s.project.status], s.partners.length > 1 && `${fa(s.partners.length)} دلال`].filter(Boolean)
        : [PROJECT_STATUS[s.project.status], s.partners.length > 1 && `${fa(s.partners.length)} شریک`, s.unitCounts.total && `${fa(s.unitCounts.sold)} از ${fa(s.unitCounts.total)} واحد فروخته`].filter(Boolean);
      return h('button', { class: 'row', onclick: () => ctx.navigate('estate/' + s.project.id) },
        h('div', { class: 'ico gold' }, icon(brk ? 'people' : 'property')),
        h('div', { class: 'main' }, h('div', { class: 't' }, s.project.name), h('div', { class: 's' }, sub.join(' · '))),
        brk
          ? h('div', { class: 'end' }, h('div', { class: 'amt num sens' }, short(s.outstanding || s.forecast || s.received, s.currency, ctx)),
              h('div', { class: 'amt2' }, s.outstanding ? 'در راه' : s.forecast ? 'پیش‌بینی' : 'دریافتی'))
          : h('div', { class: 'end' }, h('div', { class: 'amt num sens' }, short(s.myEquity, s.currency, ctx)),
              h('div', { class: 'amt2 num sens ' + (s.myProfit < 0 ? 'neg' : 'pos') }, 'سود ' + signed(s.myProfit, s.currency, ctx))));
    })));
  }
}

// ---------------- one deal ----------------
function renderProject(c, ctx, id) {
  const p = ctx.store.get('reProjects', id);
  const back = h('button', { class: 'icon-btn back-btn', 'aria-label': 'بازگشت', onclick: () => ctx.navigate('estate') }, icon('back'));
  if (!p) { c.append(h('div', { class: 'topbar' }, back), h('div', { class: 'card empty' }, 'این فایل پیدا نشد.')); return; }
  c.append(h('div', { class: 'topbar' }, back, h('h1', null, p.name),
    h('button', { class: 'icon-btn', 'aria-label': 'ویرایش فایل', onclick: () => projectSheet(ctx, p) }, icon('note'))));
  if (dealTypeOf(p) === 'brokerage') renderBrokerage(c, ctx, p); else renderCapital(c, ctx, p);
}

function entriesBlock(c, ctx, p) {
  const entries = ctx.store.list('reEntries').filter((e) => e.projectId === p.id);
  c.append(h('div', { class: 'section-title' }, h('span', null, 'ردیف‌ها'), h('button', { class: 'link', onclick: () => entrySheet(ctx, p) }, '+ ردیف')));
  if (!entries.length) c.append(h('div', { class: 'card empty' }, dealTypeOf(p) === 'brokerage' ? 'کمیسیون‌های دریافتی و هزینه‌های این فایل را اینجا ثبت کن.' : 'خرید، هزینه‌های نگهداری، فروش و آورده‌ی شرکا را اینجا ثبت کن.'));
  else c.append(h('div', { class: 'list' }, entries.slice(0, 120).map((e) => entryRow(ctx, p, e))));
}

function renderBrokerage(c, ctx, p) {
  const s = projectSummary(ctx.snap(), p.id); const cur = p.currency;
  c.append(h('div', { class: 're-hero' },
    h('div', { class: 'label' }, ['واسطه‌گری', p.parties].filter(Boolean).join(' · ')),
    h('div', { class: 'label', style: { marginTop: '10px' } }, s.outstanding > 0 ? 'کمیسیون من که هنوز نیامده' : s.forecast > 0 ? 'کمیسیون پیش‌بینی (در مذاکره)' : 'کمیسیون دریافتی من'),
    h('div', { class: 'big num sens' }, short(s.outstanding || s.forecast || s.received, cur, ctx)),
    h('div', { class: 'row2' }, h('span', null, 'دریافت‌شده', h('b', { class: 'num sens' }, short(s.received, cur, ctx))),
      h('span', null, 'خالص (بعد از هزینه)', h('b', { class: 'num sens' }, signed(s.net, cur, ctx))))));
  c.append(h('div', { class: 'field' }, h('span', { class: 'label' }, 'وضعیت فایل'),
    chips(Object.entries(BROKERAGE_STATUS).map(([id, label]) => ({ id, label })), BROKERAGE_STATUS[p.status] ? p.status : (p.status === 'cancelled' ? 'closed' : 'contract'), async (v) => {
      try { await ctx.store.put('reProjects', { id: p.id, status: v }); toast('وضعیت: ' + BROKERAGE_STATUS[v]); } catch (e) { toast(e.message); }
    }, { wrap: true })));
  c.append(h('div', { class: 'btn-row', style: { marginBottom: '14px' } },
    h('button', { class: 'btn dark', onclick: () => entrySheet(ctx, p, null, 'commission') }, icon('plus'), 'دریافت کمیسیون'),
    h('button', { class: 'btn', onclick: () => entrySheet(ctx, p, null, 'cost') }, icon('plus'), 'هزینه')));
  c.append(h('div', { class: 're-stats' },
    stat('کل کمیسیون فایل', short(s.commissionTotal, cur, ctx), p.dealValue ? 'از معامله‌ی ' + short(p.dealValue, cur, ctx) : null),
    stat('سهم من', short(s.myExpected, cur, ctx), s.partners.length > 1 ? pctText(s.myShare) + ' · با ' + fa(s.partners.length - 1) + ' دلال دیگر' : 'بدون تقسیم'),
    stat('دریافت‌شده', short(s.received, cur, ctx), s.myExpected ? 'از ' + short(s.myExpected, cur, ctx) : null),
    stat('هزینه‌ی فایل', short(s.costs, cur, ctx))));
  if (s.partners.length > 1) {
    c.append(h('div', { class: 'section-title' }, 'تقسیم کمیسیون'));
    c.append(h('div', { class: 'list' }, s.partners.map((pt) => h('div', { class: 'row' },
      h('div', { class: 'ico' }, icon('people')), h('div', { class: 'main' }, h('div', { class: 't' }, pt.name + ' · ' + pctText(pt.share))),
      h('div', { class: 'end' }, h('div', { class: 'amt num sens' }, short(pt.expected, cur, ctx)))))));
  }
  entriesBlock(c, ctx, p);
  if (p.note) c.append(h('p', { class: 'hint', style: { margin: '14px 6px' } }, p.note));
}

function renderCapital(c, ctx, p) {
  const s = projectSummary(ctx.snap(), p.id); const cur = p.currency;
  const hasPartners = s.partners.length > 1;
  const sold = s.done;
  c.append(h('div', { class: 're-hero' },
    h('div', { class: 'label' }, [PROJECT_STATUS[p.status], p.location].filter(Boolean).join(' · ')),
    h('div', { class: 'label', style: { marginTop: '10px' } }, !s.me ? 'ارزش کل فایل (دفتر؛ من سهمی ندارم)' : sold ? (s.buyerOwed ? 'مانده‌ی خریدار' : 'سود سهم من') : hasPartners ? `ارزش سهم من (${pctText(s.myShare)})` : 'ارزش فعلی سهم من'),
    h('div', { class: 'big num sens' }, short(!s.me ? s.equity : sold ? (s.buyerOwed ? s.buyerOwed : s.myProfit) : s.myEquity, cur, ctx)),
    h('div', { class: 'row2' },
      h('span', null, 'سود پیش‌بینی' + (hasPartners ? ' سهم من' : ''), h('b', { class: 'num sens' }, signed(s.myProfit, cur, ctx))),
      s.roi != null && h('span', null, 'بازده', h('b', { class: 'num' }, (s.roi < 0 ? '−' : '') + pctText(Math.abs(s.roi)))),
      s.annualized != null && h('span', null, 'سالانه', h('b', { class: 'num' }, (s.annualized < 0 ? '−' : '') + pctText(Math.abs(s.annualized)))))));

  c.append(h('div', { class: 'btn-row', style: { marginBottom: '14px' } },
    h('button', { class: 'btn dark', onclick: () => entrySheet(ctx, p) }, icon('plus'), 'ثبت ردیف'),
    sold ? h('button', { class: 'btn', onclick: () => sellSheet(ctx, p) }, 'ویرایش فروش')
      : h('button', { class: 'btn', onclick: () => sellSheet(ctx, p) }, 'فروختم')));
  c.append(h('div', { class: 're-stats' },
    stat('سرمایه‌ی درگیر من', short(s.myCapitalTied, cur, ctx), 'آورده منهای برداشت'),
    stat('تمام‌شده‌ی کل', short(s.totalCost, cur, ctx), s.purchase ? 'خرید ' + short(s.purchase, cur, ctx) + ' + هزینه ' + short(s.costs, cur, ctx) : null),
    stat('مدت نگهداری', daysText(s.days), s.firstBuy ? 'از ' + fdate(s.firstBuy) : 'تاریخ خرید ثبت نشده'),
    stat(sold ? 'قیمت فروش' : 'ارزش تخمینی فعلی', short(sold ? s.soldPrice : s.remainingValue, cur, ctx), sold ? (s.buyerOwed ? 'مانده‌ی خریدار ' + short(s.buyerOwed, cur, ctx) : p.buyer || null) : 'برای سود پیش‌بینی'),
    s.commissionPaid > 0 && stat('کمیسیون مشاور املاک (پرداختی)', short(s.commissionPaid, cur, ctx), 'خرید + فروش؛ جزو تمام‌شده'),
    stat('سود محقق‌شده', signed(s.realizedProfit, cur, ctx), 'دریافتی منهای تمام‌شده'),
    stat('سود پیش‌بینی کل', signed(s.projectedProfit, cur, ctx), s.costPerM2 != null ? 'هر متر تمام‌شده ' + short(s.costPerM2, cur, ctx) : 'با ارزش فعلی / قیمت فروش'),
    stat('موجودی صندوق فایل', signed(s.cash, cur, ctx), 'آورده + فروش − هزینه − برداشت', 'wide')));

  const costRows = Object.entries(s.costByCategory).sort((a, b) => b[1] - a[1]);
  if (s.purchase || costRows.length) {
    c.append(h('div', { class: 'section-title' }, 'ریز تمام‌شده'));
    const rows = [['خرید ملک/زمین', s.purchase], ...costRows.map(([k, v]) => [COST_CATEGORIES[k] || k, v])].filter(([, v]) => v);
    c.append(h('div', { class: 'card flat' }, rows.map(([k, v]) => h('div', null,
      h('div', { class: 'kv' }, h('span', { class: 'muted' }, k), h('b', { class: 'num sens' }, short(v, cur, ctx))),
      h('div', { class: 're-bar' }, h('i', { style: { width: Math.round((v / (s.totalCost || 1)) * 100) + '%' } }))))));
  }

  if (!hasPartners) c.append(h('div', { class: 'section-title' }, h('span', null, 'شرکا'), h('button', { class: 'link', onclick: () => projectSheet(ctx, p) }, 'تغییر شرکا')),
    h('div', { class: 'card flat' }, h('div', { class: 'kv' }, h('span', null, s.me ? 'فقط خودم' : (s.partners[0]?.name || '—')), h('b', null, '۱۰۰٪'))));
  if (hasPartners) {
    c.append(h('div', { class: 'section-title' }, h('span', null, 'شرکا: سهم و سود هر کدام'), h('button', { class: 'link', onclick: () => projectSheet(ctx, p) }, 'تغییر')));
    c.append(h('div', { class: 'list' }, s.partners.map((pt) => h('div', { class: 'row', style: { alignItems: 'flex-start' } },
      h('div', { class: 'ico' }, icon('people')),
      h('div', { class: 'main' }, h('div', { class: 't' }, pt.name + (pt.self && pt.name !== 'خودم' ? ' (من)' : '') + ' · ' + pctText(pt.share)),
        h('div', { class: 's' }, 'آورده ' + short(pt.contributed, cur, ctx) + ' · برداشت ' + short(pt.received, cur, ctx)),
        pt.capitalBalance !== 0 && s.totalCost > 0 && h('div', { class: 's ' + (pt.capitalBalance < 0 ? 'neg' : 'pos') },
          pt.capitalBalance < 0 ? 'کمتر از سهمش آورده: ' + short(-pt.capitalBalance, cur, ctx) : 'بیشتر از سهمش آورده: ' + short(pt.capitalBalance, cur, ctx))),
      h('div', { class: 'end' }, h('div', { class: 'amt num sens' }, short(pt.equityShare, cur, ctx)),
        h('div', { class: 'amt2 num sens' }, 'سود ' + signed(pt.profitShare, cur, ctx)))))));
  }

  if (s.units.length) {
    c.append(h('div', { class: 'section-title' }, h('span', null, 'تکه‌ها / واحدها'), h('button', { class: 'link', onclick: () => unitSheet(ctx, p) }, '+ واحد')));
    c.append(h('div', { class: 'list' }, s.units.map((u) => h('button', { class: 'row', onclick: () => unitSheet(ctx, p, u) },
      h('div', { class: 'ico' + (u.status === 'sold' ? ' inc' : '') }, icon(u.status === 'sold' ? 'check' : 'property')),
      h('div', { class: 'main' }, h('div', { class: 't' }, u.name),
        h('div', { class: 's' }, [u.area && fa(formatNumber(u.area)) + ' متر', UNIT_STATUS[u.status], u.buyer].filter(Boolean).join(' · '))),
      h('div', { class: 'end' },
        h('div', { class: 'amt num sens' }, u.status === 'sold' ? short(u.salePrice ?? u.received, cur, ctx) : u.estValue ? short(u.estValue, cur, ctx) : '—'),
        u.owed > 0 && h('span', { class: 'badge warn' }, 'مانده ' + short(u.owed, cur, ctx)))))));
  } else if (!sold) c.append(h('button', { class: 'link', style: { margin: '4px 6px 10px' }, onclick: () => unitSheet(ctx, p) }, '+ فروش تکه‌تکه؟ واحد یا قطعه اضافه کن'));

  entriesBlock(c, ctx, p);
  if (p.accountId) c.append(h('p', { class: 'hint', style: { margin: '14px 6px' } }, 'ارزش سهم تو از این فایل خودکار در خالص دارایی (حساب «' + ctx.accountName(p.accountId) + '») به‌روز می‌شود.'));
}

function entryRow(ctx, p, e) {
  const inflow = e.type === 'sale' || e.type === 'income' || e.type === 'contribution' || e.type === 'commission';
  const partner = p.partners?.find((x) => x.id === e.partnerId);
  const unit = e.unitId && ctx.store.get('reUnits', e.unitId);
  const title = e.type === 'cost' ? (COST_CATEGORIES[e.costCategory] || 'هزینه') : ENTRY_TYPES[e.type];
  const sub = [relDay(e.date), partner?.name, unit?.name, e.note].filter(Boolean).join(' · ');
  return h('button', { class: 'row', onclick: () => entryActions(ctx, p, e) },
    h('div', { class: 'ico ' + (inflow ? 'inc' : 'exp') }, icon(inflow ? 'arrowIn' : 'arrowOut')),
    h('div', { class: 'main' }, h('div', { class: 't' }, title), h('div', { class: 's' }, sub)),
    h('div', { class: 'end' }, h('div', { class: 'amt num sens ' + (inflow ? 'pos' : '') }, (inflow ? '+' : '−') + amt(e.amount, p.currency, ctx))));
}

function entryActions(ctx, p, e) {
  openSheet(ENTRY_TYPES[e.type], (b, close) => {
    const kv = (k, v) => v && h('div', { class: 'kv' }, h('span', { class: 'muted' }, k), h('b', { class: 'num' }, v));
    const nPairs = pairsOf(ctx.store, e).length;
    b.append(h('div', { class: 'card flat' },
      kv('مبلغ', amt(e.amount, p.currency, ctx)), kv('تاریخ', fdate(e.date)),
      kv('دسته', e.type === 'cost' && COST_CATEGORIES[e.costCategory]),
      kv('شریک', p.partners?.find((x) => x.id === e.partnerId)?.name),
      kv('واحد', e.unitId && ctx.store.get('reUnits', e.unitId)?.name),
      kv('حساب', e.txId && 'در حساب‌های تو هم ثبت شده'),
      kv('همراه', nPairs && fa(nPairs) + ' ردیف وابسته (آورده/تقسیم)'),
      kv('یادداشت', e.note)),
    h('div', { class: 'btn-row' },
      !e.forEntryId && h('button', { class: 'btn', onclick: () => { close(); entrySheet(ctx, p, e); } }, 'ویرایش'),
      h('button', { class: 'btn danger', onclick: async () => {
        if (!(await confirmSheet('حذف ردیف', (e.txId || nPairs) ? 'این ردیف، ردیف‌های وابسته و انتقال‌های مربوط در حساب‌هایت حذف شوند؟' : 'این ردیف حذف شود؟', 'حذف', true))) return;
        try { await removeEntryDeep(ctx.store, e); await sync(ctx, p.id); close(); toast('حذف شد'); } catch (err) { toast(err.message); }
      } }, 'حذف')));
  });
}

// ---------------- sheets ----------------
/** Partners picker backed by the office registry (names only, in settings). Returns {box, get()}. */
function partnersPicker(ctx, p) {
  const reg = registryOf(ctx.settings()).map((x) => ({ ...x }));
  for (const x of p?.partners || []) if (!reg.some((r) => r.id === x.id)) reg.push({ id: x.id, name: x.name, self: !!x.self });
  const sel = new Map((p?.partners?.length ? p.partners : [{ id: SELF_ID, shareBp: BP }]).map((x) => [x.id, x.shareBp]));
  const box = h('div');
  const paint = () => {
    box.replaceChildren();
    for (const r of reg) {
      const on = sel.has(r.id);
      const chip = h('button', { type: 'button', class: 'chip', 'aria-pressed': String(on), onclick: () => { if (on) sel.delete(r.id); else sel.set(r.id, 0); paint(); } }, r.name + (r.self ? ' (من)' : ''));
      const row = [chip];
      if (on) { const sh = amountInput(sel.get(r.id) / 100, '٪'); sh.addEventListener('input', () => { const v = sh.major(); sel.set(r.id, isNaN(v) ? 0 : pctToBp(v)); }); row.push(sh); }
      box.append(h('div', { class: 're-partner', style: { gridTemplateColumns: '1fr 92px' } }, ...row));
    }
    const nm = textInput('', 'شریک جدید: فقط نام');
    box.append(h('div', { class: 're-partner', style: { gridTemplateColumns: '1fr 92px' } }, nm, h('button', { class: 'btn sm', type: 'button', onclick: async () => {
      const n = nm.value.trim(); if (!n) return;
      const id = newPartnerId(); reg.push({ id, name: n }); sel.set(id, 0);
      try { await ctx.store.setSettings({ officePartners: reg.map(({ id, name, self }) => ({ id, name, ...(self ? { self } : {}) })) }); } catch (e) { toast(e.message); }
      paint();
    } }, '+ افزودن')),
    h('button', { class: 'btn sm', type: 'button', style: { marginTop: '6px' }, onclick: () => { const n = sel.size; let left = BP; [...sel.keys()].forEach((k, i) => { const v = i === n - 1 ? left : Math.floor(BP / n); sel.set(k, v); left -= v; }); paint(); } }, 'تقسیم مساوی'),
    h('div', { class: 'hint' }, 'هر کس که در این فایل سهم دارد را روشن کن و درصدش را بنویس؛ جمع باید ۱۰۰ باشد. اگر خودت سهمی نداری، «خودم» را خاموش کن (فایل دفتر).'));
  };
  paint();
  return { box, get: () => [...sel.entries()].map(([id, shareBp]) => { const r = reg.find((x) => x.id === id); return { id, name: r.name, ...(r.self ? { self: true } : {}), shareBp }; }) };
}

function projectSheet(ctx, p) {
  const isNew = !p;
  openSheet(isNew ? 'فایل جدید' : 'ویرایش فایل', (b, close) => {
    const custom = ctx.customCurrencies();
    let dealType = p ? dealTypeOf(p) : 'capital';
    const name = textInput(p?.name || '', 'مثلاً: زمین فلان‌جا / آپارتمان فلان');
    const curSel = select([...Object.values(CURRENCIES), ...custom].map((x) => [x.code, x.name]), p?.currency || 'IRT');
    if (!isNew) curSel.disabled = true;
    const sc = () => curScale(curSel.value, custom);
    const scOf = (cur) => curScale(cur || 'IRT', custom);
    const est = amountInput(p?.estValue != null ? p.estValue / 10 ** scOf(p.currency) : '', 'ارزش فایل امروز');
    const comm = amountInput(p?.commissionTotal != null ? p.commissionTotal / 10 ** scOf(p.currency) : '', 'کل کمیسیون فایل');
    const loc = textInput(p?.location || '', 'محله یا آدرس کوتاه (اختیاری)');
    const parties = textInput(p?.parties || '', 'خریدار / فروشنده (اختیاری)');
    const area = amountInput(p?.totalArea ?? '', 'متر مربع (اختیاری)');
    const deal = amountInput(p?.dealValue != null ? p.dealValue / 10 ** scOf(p.currency) : '', 'قیمت معامله (اختیاری)');
    const note = textInput(p?.note || '', 'یادداشت (اختیاری)');
    let status = p?.status && PROJECT_STATUS[p.status] ? p.status : (dealType === 'brokerage' ? 'contract' : 'holding');
    const statusBox = h('div', { class: 'field' });
    const paintStatus = () => {
      const opts = dealType === 'brokerage' ? BROKERAGE_STATUS : Object.fromEntries(Object.entries(CAPITAL_STATUS).filter(([k]) => k !== 'sold' || status === 'sold'));
      if (!opts[status]) status = dealType === 'brokerage' ? 'contract' : 'holding';
      statusBox.replaceChildren(h('span', null, 'وضعیت'), chips(Object.entries(opts).map(([id, label]) => ({ id, label })), status, (v) => { status = v; }, { wrap: true }));
    };
    const picker = partnersPicker(ctx, p);
    const capBox = h('div', null, field('ارزش فایل امروز', est, 'فقط همین را بنویس؛ هزینه‌ها و شرکا را بعداً داخل فایل ثبت می‌کنی.'));
    const brkBox = h('div', null, field('کل کمیسیون فایل', comm, 'مجموع کمیسیون همه‌ی دلال‌ها.'));
    const moreBox = h('div', null, statusBox, field('محل', loc), field('طرف‌های معامله', parties), field('متراژ', area), field('قیمت معامله', deal), field('ارز', curSel),
      h('div', { class: 'section-title' }, 'شرکا و سهم‌ها'), picker.box, field('یادداشت', note));
    const paintType = () => { capBox.hidden = dealType !== 'capital'; brkBox.hidden = dealType !== 'brokerage'; paintStatus(); };
    if (isNew) b.append(h('div', { class: 'field' }, h('span', null, 'نوع فایل'), seg(Object.entries(DEAL_TYPES), dealType, (v) => { dealType = v; paintType(); })));
    paintType();
    if (isNew) moreBox.hidden = true;
    b.append(field('نام فایل', name), capBox, brkBox);
    if (isNew) b.append(h('div', { class: 'hint', style: { margin: '-4px 4px 10px' } }, 'وضعیت، شرکا، محل و بقیه را بعد از ساخت، داخل فایل (دکمه‌ی ویرایش) تنظیم می‌کنی.'));
    b.append(moreBox,
      h('button', { class: 'btn primary block', onclick: async () => {
        try {
          const nm = name.value.trim(); if (!nm) { toast('نام فایل را وارد کن'); return; }
          const k = isNew ? 0 : sc();
          const scale = isNew ? scOf('IRT') : sc();
          const ed = (inp) => { const v = inp.units(scale); return isNaN(v) ? undefined : v; };
          const brk = dealType === 'brokerage';
          const ps = isNew ? [{ id: SELF_ID, name: 'خودم', self: true, shareBp: BP }] : picker.get();
          if (!ps.length) { toast('حداقل یک شریک را روشن کن'); return; }
          if (ps.reduce((a, x) => a + x.shareBp, 0) !== BP) { toast('جمع سهم‌ها باید ۱۰۰٪ باشد'); return; }
          const ar = area.major();
          const obj = isNew
            ? { name: nm, dealType, status, currency: curSel.value, partners: ps, ...(brk ? { commissionTotal: ed(comm) } : { estValue: ed(est) }) }
            : { id: p.id, name: nm, dealType, status, currency: curSel.value, partners: ps, note: note.value.trim() || undefined,
                ...(brk ? { parties: parties.value.trim() || undefined, commissionTotal: ed(comm) || p.commissionTotal, dealValue: ed(deal) }
                        : { location: loc.value.trim() || undefined, totalArea: isNaN(ar) ? undefined : ar, estValue: ed(est) ?? p.estValue }) };
          let saved;
          if (isNew) {
            if (brk) saved = await ctx.store.put('reProjects', { ...obj, startDate: ctx.today() });
            else {
              const acc = await ctx.store.createAccount({ name: nm, kind: 'property', currency: curSel.value, note: 'فایل املاک' }, 0, ctx.today());
              try { saved = await ctx.store.put('reProjects', { ...obj, accountId: acc.id, startDate: ctx.today() }); }
              catch (e) { await ctx.store.remove('accounts', acc.id); throw e; }
            }
          } else {
            saved = await ctx.store.put('reProjects', obj);
            const acc = p.accountId && ctx.store.get('accounts', p.accountId);
            if (acc && acc.name !== nm) await ctx.store.put('accounts', { id: acc.id, name: nm });
          }
          await sync(ctx, saved.id);
          close(); toast(isNew ? 'فایل ساخته شد' : 'ذخیره شد');
          if (isNew) ctx.navigate('estate/' + saved.id);
        } catch (e) { toast(e.message || 'خطا'); }
      } }, isNew ? 'ساخت فایل' : 'ذخیره'));
    if (!isNew) b.append(h('button', { class: 'btn danger block', style: { marginTop: '10px' }, onclick: async () => {
      if (!(await confirmSheet('حذف فایل', 'فایل و ردیف‌هایش از فهرست و خالص دارایی کنار می‌روند. بلافاصله بعدش می‌توانی «بازگردانی» بزنی و بعداً هم از تنظیمات › حذف‌شده‌ها. ادامه؟', 'حذف', true))) return;
      try {
        await ctx.store.remove('reProjects', p.id);
        if (p.accountId && ctx.store.get('accounts', p.accountId)) await ctx.store.remove('accounts', p.accountId);
        close(); ctx.navigate('estate');
        toast('فایل حذف شد', { label: 'بازگردانی', fn: async () => { await restoreArchived(ctx.store, 'reProjects', p.id); if (p.accountId) await restoreArchived(ctx.store, 'accounts', p.accountId); await sync(ctx, p.id); } });
      } catch (e) { toast(e.message); }
    } }, 'حذف فایل'));
  });
}

/** Money received for a deal (sale proceeds or commission): record WHO got it. receiver: 'split' (everyone gets their share now),
 * a partner id (that partner got all of it: he owes the others), or '' (stays in the file's fund). */
async function recordReceipt(S, p, parentId, receiver, amount, date, accId, { mirrorSelf = true, note = 'دریافت از فروش' } = {}) {
  if (!receiver) return;
  const rows = receiver === 'split' ? splitByShare(amount, p.partners || []).map((x) => ({ partner: x.partner, amount: x.amount }))
    : [{ partner: (p.partners || []).find((x) => x.id === receiver), amount }];
  for (const { partner, amount: a } of rows) {
    if (!partner || !(a > 0)) continue;
    const txId = mirrorSelf && partner.self && accId && p.accountId ? await mirrorTransfer(S, p, 'out', accId, a, date) : undefined;
    await S.put('reEntries', { projectId: p.id, type: 'distribution', partnerId: partner.id, amount: a, date, txId, forEntryId: parentId, note: receiver === 'split' ? 'سهم از فروش' : note });
  }
}

/** Mirror my own money as a transfer between my liquid account and the deal account; returns the tx id. */
async function mirrorTransfer(S, p, kind, accId, amount, date, existingTxId) {
  const tx = kind === 'in'
    ? { type: 'transfer', status: 'posted', date, accountId: accId, amount, toAccountId: p.accountId, toAmount: amount, note: 'آورده به ' + p.name }
    : { type: 'transfer', status: 'posted', date, accountId: p.accountId, amount, toAccountId: accId, toAmount: amount, note: 'برداشت از ' + p.name };
  const saved = await S.put('transactions', { ...(existingTxId && S.get('transactions', existingTxId) ? { id: existingTxId } : {}), ...tx });
  return saved.id;
}

function entrySheet(ctx, p, e, presetType) {
  const isNew = !e;
  const brk = dealTypeOf(p) === 'brokerage';
  openSheet(isNew ? 'ردیف جدید' : 'ویرایش ردیف', (b, close) => {
    const S = ctx.store; const cur = p.currency; const scale = curScale(cur, ctx.customCurrencies());
    const me = selfOf(p);
    let type = e?.type || presetType || (brk ? 'commission' : 'cost');
    let costCategory = e?.costCategory || (brk ? 'ad' : 'tax');
    let partnerId = e?.partnerId || me?.id || p.partners?.[0]?.id;
    const allowed = brk ? BROKERAGE_ENTRY_TYPES : CAPITAL_ENTRY_TYPES;
    const typeChips = chips(allowed.map((id) => ({ id, label: ENTRY_TYPES[id] })), type, (v) => { type = v; paint(); }, { wrap: true });
    const amount = amountInput(e ? e.amount / 10 ** scale : '', '۰');
    const jd = jalaliDate(e?.date || ctx.today());
    const note = textInput(e?.note || '', 'یادداشت (اختیاری)');
    const catKeys = brk ? BROKERAGE_COST_CATEGORIES : [...DEAL_COST_CATEGORIES, ...(e?.costCategory && !DEAL_COST_CATEGORIES.includes(e.costCategory) ? [e.costCategory] : [])];
    const catChips = chips(catKeys.map((id) => ({ id, label: COST_CATEGORIES[id] })), costCategory, (v) => { costCategory = v; }, { wrap: true });
    const units = S.list('reUnits').filter((u) => u.projectId === p.id);
    const unitSel = select([['', '— کل ملک —'], ...units.map((u) => [u.id, u.name + (u.status === 'sold' ? ' (فروخته)' : '')])], e?.unitId || '');
    const partnerChips = chips((p.partners || []).map((x) => ({ id: x.id, label: x.name + (x.self ? ' (من)' : '') })), partnerId, (v) => { partnerId = v; paint(); }, { wrap: true });
    const liq = S.list('accounts').filter((a) => isLiq(a) && a.currency === cur);
    const lastAcc = S.getSettings().lastAccountId;
    const existingPair = e ? pairsOf(S, e)[0] : null;
    const existingTx = e?.txId ? S.get('transactions', e.txId) : (existingPair?.txId ? S.get('transactions', existingPair.txId) : null);
    const defAcc = existingTx ? (existingTx.accountId === p.accountId ? existingTx.toAccountId : existingTx.accountId) || '' : (liq.some((a) => a.id === lastAcc) ? lastAcc : liq[0]?.id || '');
    const accSel = select([['', 'در حساب‌هایم ثبت نشود'], ...liq.map((a) => [a.id, a.name])], isNew || existingTx ? defAcc : '');
    const accLbl = h('span');
    const accHint = h('div', { class: 'hint' });
    const catF = h('div', { class: 'field' }, h('span', null, 'دسته‌ی هزینه'), catChips);
    const unitF = field('کدام واحد', unitSel);
    const partnerF = h('div', { class: 'field' }, h('span', null, 'کدام شریک'), partnerChips);
    const accF = h('label', { class: 'field' }, accLbl, accSel, accHint);
    const pairsNow = e ? pairsOf(S, e).filter((x) => x.type === 'distribution') : [];
    let receiver = e ? (pairsNow.length > 1 ? 'split' : pairsNow[0]?.partnerId || (brk ? me?.id || '' : '')) : ((p.partners || []).length > 1 && !brk ? 'split' : (me?.id || p.partners?.[0]?.id || ''));
    const recvChips = chips([...(p.partners || []).map((x) => ({ id: x.id, label: x.name + (x.self ? ' (من)' : '') })), ...(brk ? [] : [{ id: 'split', label: 'تقسیم بین همه طبق سهم' }, { id: '', label: 'صندوق فایل' }])], receiver, (v) => { receiver = v; paint(); }, { wrap: true });
    const splitT = h('div', { class: 'field' }, h('span', null, brk ? 'کمیسیون به حساب کدام شریک رفت؟' : 'پول به حساب کدام شریک رفت؟'), recvChips);
    const recvSelf = () => (receiver === 'split' && !!me) || (!!receiver && receiver !== 'split' && !!p.partners?.find((x) => x.id === receiver)?.self);
    let payerId = e ? (existingPair?.partnerId || '') : (me?.id || p.partners?.[0]?.id || '');
    const payerChips = chips([...(p.partners || []).map((x) => ({ id: x.id, label: x.name + (x.self ? ' (من)' : '') })), { id: '', label: 'از صندوق فایل' }], payerId, (v) => { payerId = v; paint(); }, { wrap: true });
    const payerF = h('div', { class: 'field' }, h('span', null, 'چه کسی پرداخت کرد؟'), payerChips);
    const payerIsSelf = () => !!payerId && !!p.partners?.find((x) => x.id === payerId)?.self;
    const multi = (p.partners || []).length > 1;
    const paint = () => {
      catF.hidden = type !== 'cost';
      unitF.hidden = type !== 'sale' || !units.length;
      partnerF.hidden = type !== 'contribution' && type !== 'distribution';
      splitT.hidden = !((type === 'sale' && !brk) || (type === 'commission' && brk)) || (p.partners || []).length < 2;
      payerF.hidden = brk || !(p.partners || []).length || !(type === 'purchase' || type === 'cost');
      const self = p.partners?.find((x) => x.id === partnerId)?.self;
      const needAcc = brk ? (type === 'commission' && (!splitT.hidden ? recvSelf() : true))
        : partnerF.hidden ? ((type === 'purchase' || type === 'cost') ? payerIsSelf() : (type === 'sale' && recvSelf())) : !!self;
      accF.hidden = !needAcc || !p.accountId && !brk;
      accLbl.textContent = brk ? 'به کدام حساب من واریز شد؟' : (type === 'contribution' || type === 'purchase' || type === 'cost') ? 'از کدام حساب بانکی یا نقد خودم پرداخت شد؟' : 'به کدام حساب خودم آمد؟';
      accHint.textContent = brk ? 'اگر حساب انتخاب کنی، درآمد در حساب و گزارش ماهانه (منبع «کمیسیون املاک») هم ثبت می‌شود.'
        : 'اگر حساب انتخاب کنی، پول از/به آن حساب هم جابه‌جا می‌شود و نقدینگی‌ات درست می‌ماند.' + (type === 'sale' && multi ? ' سهم هر شریک جدا ثبت می‌شود.' : '');
    };
    paint();
    b.append(h('div', { class: 'field' }, h('span', null, 'نوع'), typeChips), field('مبلغ (' + (CURRENCIES[cur]?.name || cur) + ')', amount), field('تاریخ', jd), catF, unitF, partnerF, payerF, splitT, accF, field('یادداشت', note),
      h('button', { class: 'btn primary block', onclick: async () => {
        try {
          const val = amount.units(scale); if (!(val > 0)) { toast('مبلغ را وارد کن'); return; }
          const date = jd.value();
          const isPartnerType = type === 'contribution' || type === 'distribution';
          const accId = !accF.hidden ? accSel.value : '';
          const obj = { ...(e ? { id: e.id, txId: e.txId } : {}), projectId: p.id, type, amount: val, date, note: note.value.trim() || undefined,
            costCategory: type === 'cost' ? costCategory : undefined, unitId: type === 'sale' ? unitSel.value || undefined : undefined,
            partnerId: isPartnerType ? partnerId : undefined };
          const selfPartner = isPartnerType && p.partners?.find((x) => x.id === partnerId)?.self;
          // 1) my own contribution/distribution entered directly
          if (isPartnerType) {
            if (selfPartner && accId && p.accountId) obj.txId = await mirrorTransfer(S, p, type === 'contribution' ? 'in' : 'out', accId, val, date, e?.txId);
            else if (e?.txId) { if (S.get('transactions', e.txId)) await S.remove('transactions', e.txId); obj.txId = undefined; }
          }
          // 2) brokerage commission -> income transaction
          if (brk && type === 'commission') {
            if (accId && (splitT.hidden || recvSelf())) {
              const src = await ensureCommissionSource(S);
              const saved = await S.put('transactions', { ...(e?.txId && S.get('transactions', e.txId) ? { id: e.txId } : {}), type: 'income', status: 'posted', date, accountId: accId, amount: val, sourceId: src.id, note: 'کمیسیون: ' + p.name });
              obj.txId = saved.id;
            } else if (e?.txId) { if (S.get('transactions', e.txId)) await S.remove('transactions', e.txId); obj.txId = undefined; }
          }
          const saved = await S.put('reEntries', obj);
          // 3) paired entries (my contribution for a cost / distributions of a sale)
          const oldPairs = pairsOf(S, saved);
          const wantContribution = !brk && !!payerId && (type === 'purchase' || type === 'cost');
          const wantSplit = (!brk && type === 'sale') || (brk && type === 'commission');
          if (!wantContribution && !wantSplit) for (const q of oldPairs) await removeEntryDeep(S, q);
          if (wantContribution) {
            const old = oldPairs[0]; for (const q of oldPairs.slice(1)) await removeEntryDeep(S, q);
            let txId;
            if (payerIsSelf() && accId && p.accountId) txId = await mirrorTransfer(S, p, 'in', accId, val, date, old?.txId);
            else if (old?.txId && S.get('transactions', old.txId)) await S.remove('transactions', old.txId);
            const who = p.partners.find((x) => x.id === payerId)?.name || '';
            await S.put('reEntries', { ...(old ? { id: old.id } : {}), projectId: p.id, type: 'contribution', partnerId: payerId, amount: val, date, txId, forEntryId: saved.id, note: 'پرداخت ' + who + ' برای: ' + (type === 'cost' ? COST_CATEGORIES[costCategory] : 'خرید') });
          }
          if (wantSplit) {
            for (const q of oldPairs) await removeEntryDeep(S, q);
            const rcv = splitT.hidden ? (p.partners || [])[0]?.id || '' : receiver;
            await recordReceipt(S, p, saved.id, rcv, val, date, accId, { mirrorSelf: !brk, note: brk ? 'کمیسیون دریافتی' : 'دریافت از فروش' });
          }
          if (type === 'sale' && obj.unitId) {
            const u = S.get('reUnits', obj.unitId);
            if (u && u.status !== 'sold') await S.put('reUnits', { id: u.id, status: 'sold', salePrice: u.salePrice ?? val, saleDate: date });
          }
          await sync(ctx, p.id);
          close(); toast('ثبت شد');
        } catch (err) { toast(err.message || 'خطا'); }
      } }, 'ثبت'));
  });
}

/** "فروختم": price, date, buyer; optionally the money received now (split between partners). */
function sellSheet(ctx, p) {
  openSheet(p.status === 'sold' || p.status === 'done' ? 'ویرایش فروش' : 'ثبت فروش', (b, close) => {
    const S = ctx.store; const cur = p.currency; const scale = curScale(cur, ctx.customCurrencies());
    const wasSold = p.status === 'sold' || p.status === 'done';
    const price = amountInput(p.salePrice != null ? p.salePrice / 10 ** scale : '', 'قیمت فروش (طبق قرارداد)');
    const sd = jalaliDate(p.saleDate || ctx.today());
    const buyer = textInput(p.buyer || '', 'نام خریدار (اختیاری)');
    const me = selfOf(p);
    const liq = S.list('accounts').filter((a) => isLiq(a) && a.currency === cur);
    const accSel = select([['', 'در حساب‌هایم ثبت نشود'], ...liq.map((a) => [a.id, a.name])], liq.some((a) => a.id === S.getSettings().lastAccountId) ? S.getSettings().lastAccountId : liq[0]?.id || '');
    let received = !wasSold;
    let receiver = (p.partners || []).length > 1 ? 'split' : (me?.id || p.partners?.[0]?.id || '');
    const recvChips = chips([...(p.partners || []).map((x) => ({ id: x.id, label: x.name + (x.self ? ' (من)' : '') })), { id: 'split', label: 'تقسیم بین همه طبق سهم' }, { id: '', label: 'صندوق فایل' }], receiver, (v) => { receiver = v; paintRecv(); }, { wrap: true });
    const accField = field('سهم من به کدام حساب خودم رفت؟', accSel, 'اگر پول به حساب خودت آمده، حسابش را انتخاب کن.');
    const isSelfRecv = () => (receiver === 'split' && !!me) || (!!receiver && receiver !== 'split' && !!p.partners?.find((x) => x.id === receiver)?.self);
    const paintRecv = () => { accField.hidden = !isSelfRecv(); };
    const recBox = h('div', null, h('div', { class: 'field' }, h('span', null, 'پول به حساب کدام شریک رفت؟'), recvChips), accField, h('div', { class: 'hint' }, 'اگر به حساب یک نفر آمده، همان نفر به بقیه سهمشان را بدهکار می‌شود و در «حساب دفتر» دیده می‌شود. اگر خریدار قسطی می‌دهد، «همه‌اش دریافت شد» را خاموش کن و بعداً هر دریافتی را ثبت کن.'));
    paintRecv();
    const recT = toggle('همه‌ی پول فروش را همین الان گرفتم', received, (v) => { received = v; recBox.hidden = !v; });
    recBox.hidden = !received;
    b.append(field('قیمت فروش', price), field('تاریخ فروش', sd), field('خریدار', buyer), ...(wasSold ? [] : [h('div', { class: 'field' }, recT), recBox]),
      h('button', { class: 'btn primary block', onclick: async () => {
        try {
          const pv = price.units(scale); if (!(pv > 0)) { toast('قیمت فروش را وارد کن'); return; }
          const date = sd.value();
          await S.put('reProjects', { id: p.id, status: 'sold', salePrice: pv, saleDate: date, buyer: buyer.value.trim() || undefined, estValue: undefined });
          if (!wasSold && received) {
            const sale = await S.put('reEntries', { projectId: p.id, type: 'sale', amount: pv, date, note: 'فروش' });
            await recordReceipt(S, p, sale.id, receiver, pv, date, isSelfRecv() ? accSel.value : '');
          }
          await sync(ctx, p.id); close(); toast('فروش ثبت شد');
        } catch (e) { toast(e.message || 'خطا'); }
      } }, 'ذخیره'));
    if (wasSold) b.append(h('button', { class: 'btn block', style: { marginTop: '10px' }, onclick: async () => {
      try { await S.put('reProjects', { id: p.id, status: 'holding' }); await sync(ctx, p.id); close(); toast('دوباره فعال شد'); } catch (e) { toast(e.message); }
    } }, 'برگرداندن به «فعال»'));
  });
}

function unitSheet(ctx, p, u) {
  const isNew = !u;
  openSheet(isNew ? 'واحد جدید' : u.name, (b, close) => {
    const S = ctx.store; const cur = p.currency; const scale = curScale(cur, ctx.customCurrencies());
    let status = u?.status || 'unsold';
    const count = S.list('reUnits').filter((x) => x.projectId === p.id).length;
    const name = textInput(u?.name || 'واحد ' + fa(count + 1), 'نام واحد');
    const area = amountInput(u?.area ?? '', 'متر مربع');
    const est = amountInput(u?.estValue != null ? u.estValue / 10 ** scale : '', 'ارزش تخمینی امروز');
    const price = amountInput(u?.salePrice != null ? u.salePrice / 10 ** scale : '', 'قیمت قرارداد فروش');
    const buyer = textInput(u?.buyer || '', 'نام خریدار (اختیاری)');
    const sd = jalaliDate(u?.saleDate || ctx.today());
    const estF = field('ارزش تخمینی امروز', est, 'برای محاسبه‌ی سود پیش‌بینی و ارزش سهم تو.');
    const soldBox = h('div', null, field('قیمت فروش (طبق قرارداد)', price, 'دریافتی‌ها را با «ثبت ردیف» با نوع «دریافت از فروش» ثبت کن تا مانده‌ی خریدار معلوم شود.'), field('خریدار', buyer), field('تاریخ فروش', sd));
    const paint = () => { estF.hidden = status === 'sold'; soldBox.hidden = status !== 'sold'; };
    const st = seg(Object.entries(UNIT_STATUS).map(([k, v]) => [k, k === 'kept' ? 'نگه‌داشته' : v]), status, (v) => { status = v; paint(); });
    paint();
    b.append(field('نام', name), field('متراژ', area), h('div', { class: 'field' }, h('span', null, 'وضعیت'), st), estF, soldBox,
      h('button', { class: 'btn primary block', onclick: async () => {
        try {
          const ar = area.major(); const ev = est.units(scale); const sp = price.units(scale);
          const obj = { ...(u ? { id: u.id } : {}), projectId: p.id, name: name.value.trim(), status, area: isNaN(ar) ? undefined : ar,
            estValue: status !== 'sold' && !isNaN(ev) ? ev : undefined,
            salePrice: status === 'sold' && !isNaN(sp) ? sp : undefined, buyer: status === 'sold' ? buyer.value.trim() || undefined : undefined,
            saleDate: status === 'sold' ? sd.value() : undefined };
          await S.put('reUnits', obj); await sync(ctx, p.id); close(); toast('ذخیره شد');
        } catch (e) { toast(e.message || 'خطا'); }
      } }, 'ذخیره'));
    if (!isNew) b.append(h('button', { class: 'btn danger block', style: { marginTop: '10px' }, onclick: async () => {
      if (!(await confirmSheet('حذف واحد', 'این واحد حذف شود؟ ردیف‌های فروش ثبت‌شده باقی می‌مانند.', 'حذف', true))) return;
      try { await S.remove('reUnits', u.id); await sync(ctx, p.id); close(); toast('حذف شد'); } catch (e) { toast(e.message); }
    } }, 'حذف واحد'));
  });
}

// ---------------- office ledger ----------------
function renderOffice(c, ctx) {
  c.append(h('div', { class: 'topbar' }, h('button', { class: 'icon-btn back-btn', 'aria-label': 'بازگشت', onclick: () => ctx.navigate('estate') }, icon('back')), h('h1', null, 'حساب دفتر و شرکا')));
  const L = officeLedger(ctx.snap(), ctx.settings(), ctx.today());
  const curs = Object.keys(L);
  if (!curs.length) { c.append(h('div', { class: 'card empty' }, 'هنوز فایلی ثبت نشده.')); return; }
  c.append(h('p', { class: 'hint', style: { margin: '0 6px 12px' } }, 'همه‌ی فایل‌ها با هم؛ جدا از دارایی شخصی تو (در دارایی شخصی فقط سهم خودت حساب می‌شود).'));
  for (const cur of curs) {
    const v = L[cur];
    if (curs.length > 1) c.append(h('div', { class: 'section-title' }, CURRENCIES[cur]?.name || cur));
    c.append(h('div', { class: 'list' }, v.rows.map((r) => h('div', { class: 'row', style: { alignItems: 'flex-start' } },
      h('div', { class: 'ico' }, icon('people')),
      h('div', { class: 'main' }, h('div', { class: 't' }, r.name + (r.self ? ' (من)' : '')),
        h('div', { class: 's' }, 'پرداخت‌کرده ' + short(r.paid, cur, ctx) + ' · سهم از هزینه ' + short(r.costShare, cur, ctx)),
        h('div', { class: 's' }, 'برداشت‌کرده ' + short(r.received, cur, ctx) + ' · سود محقق ' + signed(r.realizedProfit, cur, ctx)),
        r.commissionShare > 0 && h('div', { class: 's' }, 'سهم از کمیسیون دریافتی ' + short(r.commissionShare, cur, ctx))),
      h('div', { class: 'end' }, h('div', { class: 'amt num sens ' + (r.position < 0 ? 'neg' : r.position > 0 ? 'pos' : '') }, signed(r.position, cur, ctx)),
        h('div', { class: 'amt2' }, r.position > 0 ? 'طلبکار از شرکا' : r.position < 0 ? 'بدهکار به شرکا' : 'تسویه'))))));
    const line = (x, who) => h('div', { class: 'kv' }, h('span', null, who), h('b', { class: 'num sens' }, short(x.amount, cur, ctx)));
    c.append(h('div', { class: 'section-title' }, 'من با شرکا'));
    if (!v.iOwe.length && !v.oweMe.length) c.append(h('div', { class: 'card empty' }, 'نه تو به کسی بدهکاری، نه کسی به تو.'));
    else c.append(h('div', { class: 'card flat' },
      v.iOwe.map((x) => h('div', { class: 'kv' }, h('span', null, 'من به ' + x.toName + ' بدهکارم'), h('b', { class: 'num sens neg' }, short(x.amount, cur, ctx)))),
      v.oweMe.map((x) => h('div', { class: 'kv' }, h('span', null, x.fromName + ' به من بدهکار است'), h('b', { class: 'num sens pos' }, short(x.amount, cur, ctx))))));
    c.append(h('div', { class: 'section-title' }, 'بدهی‌ها به تفکیک فایل (برای ثبت تسویه لمس کن)'));
    if (!v.byFile.length) c.append(h('div', { class: 'card empty' }, 'همه به اندازه‌ی سهمشان هزینه کرده و پول گرفته‌اند؛ تسویه‌ای لازم نیست.'));
    else for (const f of v.byFile) c.append(h('div', { class: 'card flat' }, h('div', { class: 'label', style: { marginBottom: '6px' } }, f.name),
      f.debts.map((x) => h('button', { class: 'kv', style: { width: '100%', background: 'none', border: 0, padding: '6px 0', font: 'inherit', color: 'inherit', textAlign: 'start' }, onclick: () => settleSheet(ctx, f.projectId, x) },
        h('span', null, x.fromName + ' ← بدهکار به → ' + x.toName), h('b', { class: 'num sens' }, short(x.amount, cur, ctx))))));
    c.append(h('p', { class: 'hint', style: { margin: '8px 6px' } }, 'عدد کنار هر شریک: پرداخت‌کرده منهای پولی که گرفته، به‌اضافه‌ی سهمش از سود. مثبت یعنی بقیه به او بدهکارند.'));
  }
}

/** Record a payment between two partners for one file: payer's contribution + payee's distribution (linked). */
function settleSheet(ctx, projectId, debt) {
  const p = ctx.store.get('reProjects', projectId); if (!p) return;
  openSheet('ثبت تسویه', (b, close) => {
    const S = ctx.store; const cur = p.currency; const scale = curScale(cur, ctx.customCurrencies());
    const selfId = selfOf(p)?.id;
    const involvesMe = !!selfId && (debt.from === selfId || debt.to === selfId) && !!p.accountId;
    const amount = amountInput(debt.amount / 10 ** scale, '۰');
    const jd = jalaliDate(ctx.today());
    const liq = S.list('accounts').filter((a) => isLiq(a) && a.currency === cur);
    const accSel = select([['', 'در حساب‌هایم ثبت نشود'], ...liq.map((a) => [a.id, a.name])], liq.some((a) => a.id === S.getSettings().lastAccountId) ? S.getSettings().lastAccountId : liq[0]?.id || '');
    b.append(h('div', { class: 'card flat' }, h('div', { class: 'kv' }, h('span', null, 'فایل'), h('b', null, p.name)),
      h('div', { class: 'kv' }, h('span', null, 'پرداخت‌کننده'), h('b', null, debt.fromName)), h('div', { class: 'kv' }, h('span', null, 'دریافت‌کننده'), h('b', null, debt.toName))),
      field('مبلغ پرداخت‌شده', amount), field('تاریخ', jd),
      involvesMe && field(debt.from === selfId ? 'از کدام حساب من پرداخت شد؟' : 'به کدام حساب من آمد؟', accSel),
      h('button', { class: 'btn primary block', onclick: async () => {
        try {
          const val = amount.units(scale); if (!(val > 0)) { toast('مبلغ را وارد کن'); return; }
          const date = jd.value(); const accId = involvesMe ? accSel.value : '';
          const txOut = debt.from === selfId && accId ? await mirrorTransfer(S, p, 'in', accId, val, date) : undefined;
          const pay = await S.put('reEntries', { projectId: p.id, type: 'contribution', partnerId: debt.from, amount: val, date, txId: txOut, note: 'تسویه به ' + debt.toName });
          const txIn = debt.to === selfId && accId ? await mirrorTransfer(S, p, 'out', accId, val, date) : undefined;
          await S.put('reEntries', { projectId: p.id, type: 'distribution', partnerId: debt.to, amount: val, date, txId: txIn, forEntryId: pay.id, note: 'تسویه از ' + debt.fromName });
          await sync(ctx, p.id); close(); toast('تسویه ثبت شد');
        } catch (e) { toast(e.message || 'خطا'); }
      } }, 'ثبت تسویه'));
  });
}
