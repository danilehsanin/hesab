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
    chips(Object.entries(BROKERAGE_STATUS).map(([id, label]) => ({ id, label })), p.status, async (v) => {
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
    h('div', { class: 'label', style: { marginTop: '10px' } }, sold ? (s.buyerOwed ? 'مانده‌ی خریدار' : 'سود سهم من') : hasPartners ? `ارزش سهم من (${pctText(s.myShare)})` : 'ارزش فعلی سهم من'),
    h('div', { class: 'big num sens' }, short(sold ? (s.buyerOwed ? s.buyerOwed : s.myProfit) : s.myEquity, cur, ctx)),
    h('div', { class: 'row2' },
      h('span', null, 'سود پیش‌بینی' + (hasPartners ? ' سهم من' : ''), h('b', { class: 'num sens' }, signed(s.myProfit, cur, ctx))),
      s.roi != null && h('span', null, 'بازده', h('b', { class: 'num' }, (s.roi < 0 ? '−' : '') + pctText(Math.abs(s.roi)))),
      s.annualized != null && h('span', null, 'سالانه', h('b', { class: 'num' }, (s.annualized < 0 ? '−' : '') + pctText(Math.abs(s.annualized)))))));

  c.append(h('div', { class: 'btn-row', style: { marginBottom: '14px' } },
    h('button', { class: 'btn dark', onclick: () => entrySheet(ctx, p) }, icon('plus'), 'ثبت ردیف'),
    sold ? h('button', { class: 'btn', onclick: () => sellSheet(ctx, p) }, 'ویرایش فروش')
      : h('button', { class: 'btn', onclick: () => sellSheet(ctx, p) }, 'فروختم')));
  if (!sold) c.append(h('div', { class: 'field' }, h('span', { class: 'label' }, 'وضعیت فایل'),
    chips(Object.entries(CAPITAL_STATUS).filter(([k]) => k !== 'sold').map(([id, label]) => ({ id, label })), CAPITAL_STATUS[p.status] ? p.status : 'holding', async (v) => {
      try { await ctx.store.put('reProjects', { id: p.id, status: v }); toast('وضعیت: ' + CAPITAL_STATUS[v]); } catch (e) { toast(e.message); }
    }, { wrap: true })));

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

  if (hasPartners) {
    c.append(h('div', { class: 'section-title' }, 'شرکا: سهم و سود هر کدام'));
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
function partnersEditor(p, label, selfDefaultBp) {
  let partners = (p?.partners || []).length > 1 ? p.partners.map((x) => ({ ...x })) : [];
  let shared = partners.length > 1;
  const box = h('div');
  const paint = () => {
    box.replaceChildren();
    if (!shared) return;
    if (partners.length < 2) partners = [{ id: selfOf(p || {})?.id || newPartnerId(), name: 'خودم', self: true, shareBp: selfDefaultBp }, { id: newPartnerId(), name: '', shareBp: BP - selfDefaultBp }];
    for (const pt of partners) {
      const n = textInput(pt.name, 'نام'); n.addEventListener('input', () => { pt.name = n.value; });
      if (pt.self) n.disabled = true;
      const sh = amountInput(pt.shareBp / 100, '٪'); sh.addEventListener('input', () => { const v = sh.major(); pt.shareBp = isNaN(v) ? 0 : pctToBp(v); });
      const del = h('button', { class: 'icon-btn ghost', type: 'button', 'aria-label': 'حذف', disabled: !!pt.self, onclick: () => { partners = partners.filter((x) => x !== pt); paint(); } }, icon('del'));
      box.append(h('div', { class: 're-partner' }, n, sh, del));
    }
    box.append(h('button', { class: 'btn sm', type: 'button', onclick: () => { partners.push({ id: newPartnerId(), name: '', shareBp: 0 }); paint(); } }, '+ ' + label),
      h('div', { class: 'hint' }, 'درصد سهم هر نفر؛ جمع باید ۱۰۰ باشد. ردیف «خودم» سهم تو است.'));
  };
  const tog = toggle('با شریک است (' + label + ')', shared, (v) => { shared = v; paint(); });
  paint();
  return { tog, box, get: () => {
    if (!shared) return [{ id: selfOf(p || {})?.id || 'pt_self', name: 'خودم', self: true, shareBp: BP }];
    return partners.map((x) => ({ ...x, name: (x.name || '').trim() }));
  } };
}

function projectSheet(ctx, p) {
  const isNew = !p;
  openSheet(isNew ? 'فایل جدید' : 'ویرایش فایل', (b, close) => {
    const custom = ctx.customCurrencies();
    let dealType = p ? dealTypeOf(p) : 'capital';
    const name = textInput(p?.name || '', 'مثلاً: زمین فلان‌جا / آپارتمان فلان');
    const loc = textInput(p?.location || '', 'محله یا آدرس کوتاه (اختیاری)');
    const parties = textInput(p?.parties || '', 'خریدار / فروشنده (اختیاری)');
    const area = amountInput(p?.totalArea ?? '', 'متر مربع (اختیاری)');
    const curSel = select([...Object.values(CURRENCIES), ...custom].map((x) => [x.code, x.name]), p?.currency || 'IRT');
    if (!isNew) curSel.disabled = true;
    const scale = () => curScale(curSel.value, custom);
    const est = amountInput(p?.estValue != null ? p.estValue / 10 ** curScale(p.currency, custom) : '', 'ارزش امروز (تخمین)');
    const comm = amountInput(p?.commissionTotal != null ? p.commissionTotal / 10 ** curScale(p.currency, custom) : '', 'کل کمیسیون فایل');
    const deal = amountInput(p?.dealValue != null ? p.dealValue / 10 ** curScale(p.currency, custom) : '', 'قیمت معامله (اختیاری)');
    const note = textInput(p?.note || '', 'یادداشت (اختیاری)');
    let status = p?.status && PROJECT_STATUS[p.status] ? p.status : (dealType === 'brokerage' ? 'lead' : 'holding');
    const statusBox = h('div', { class: 'field' });
    const paintStatus = () => {
      const opts = dealType === 'brokerage' ? BROKERAGE_STATUS : Object.fromEntries(Object.entries(CAPITAL_STATUS).filter(([k]) => k !== 'sold' || status === 'sold'));
      if (!opts[status]) status = dealType === 'brokerage' ? 'lead' : 'holding';
      statusBox.replaceChildren(h('span', null, 'وضعیت'), chips(Object.entries(opts).map(([id, label]) => ({ id, label })), status, (v) => { status = v; }, { wrap: true }));
    };
    const capPart = partnersEditor(p && dealTypeOf(p) === 'capital' ? p : null, 'شریک', 5000);
    const brkPart = partnersEditor(p && dealTypeOf(p) === 'brokerage' ? p : null, 'دلال همکار', 5000);
    const capBox = h('div', null, field('محل', loc), field('ارزش تخمینی امروز', est, 'برای سود پیش‌بینی. بعداً هر وقت قیمت بازار عوض شد ویرایش کن.'), field('متراژ (اختیاری)', area), h('div', { class: 'field' }, capPart.tog), capPart.box);
    const brkBox = h('div', null, field('طرف‌های معامله', parties), field('کل کمیسیون فایل', comm, 'مجموع کمیسیون همه‌ی دلال‌ها (خریدار + فروشنده). سهم تو از تقسیم پایین حساب می‌شود.'), field('قیمت معامله', deal), h('div', { class: 'field' }, brkPart.tog), brkPart.box);
    const paintType = () => { capBox.hidden = dealType !== 'capital'; brkBox.hidden = dealType !== 'brokerage'; paintStatus(); };
    if (isNew) b.append(h('div', { class: 'field' }, h('span', null, 'نوع فایل'), seg(Object.entries(DEAL_TYPES), dealType, (v) => { dealType = v; paintType(); })));
    paintType();
    b.append(field('نام فایل', name), statusBox, capBox, brkBox, field('ارز', curSel), field('یادداشت', note),
      h('button', { class: 'btn primary block', onclick: async () => {
        try {
          const nm = name.value.trim(); if (!nm) { toast('نام فایل را وارد کن'); return; }
          const sc = scale();
          const ed = (inp) => { const v = inp.units(sc); return isNaN(v) ? undefined : v; };
          const brk = dealType === 'brokerage';
          const ps = (brk ? brkPart : capPart).get();
          if (ps.reduce((a, x) => a + x.shareBp, 0) !== BP) { toast('جمع سهم‌ها باید ۱۰۰٪ باشد'); return; }
          if (ps.some((x) => !x.name)) { toast('نام هر نفر را وارد کن'); return; }
          const ar = area.major();
          const obj = { ...(p ? { id: p.id } : {}), name: nm, dealType, status, currency: curSel.value, partners: ps, note: note.value.trim() || undefined,
            ...(brk ? { parties: parties.value.trim() || undefined, commissionTotal: ed(comm), dealValue: ed(deal) }
                    : { location: loc.value.trim() || undefined, totalArea: isNaN(ar) ? undefined : ar, estValue: ed(est) }) };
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
      if (!(await confirmSheet('بایگانی فایل', 'فایل و حساب آن از فهرست و خالص دارایی کنار می‌روند (داده پاک نمی‌شود). ادامه؟', 'بایگانی', true))) return;
      try {
        await ctx.store.remove('reProjects', p.id);
        if (p.accountId && ctx.store.get('accounts', p.accountId)) await ctx.store.remove('accounts', p.accountId);
        close(); ctx.navigate('estate'); toast('بایگانی شد');
      } catch (e) { toast(e.message); }
    } }, 'بایگانی فایل'));
  });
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
    let split = e ? !!existingPair || false : true;
    const splitT = toggle('همین الان بین شرکا تقسیم شود', split, (v) => { split = v; paint(); });
    let paidByMe = e ? !!existingPair : liq.length > 0;
    const paidT = toggle('این مبلغ را من از حساب خودم دادم', paidByMe, (v) => { paidByMe = v; paint(); });
    const multi = (p.partners || []).length > 1;
    const paint = () => {
      catF.hidden = type !== 'cost';
      unitF.hidden = type !== 'sale' || !units.length;
      partnerF.hidden = type !== 'contribution' && type !== 'distribution';
      splitT.hidden = type !== 'sale' || !(p.partners || []).length || (!isNew && !existingPair && !!e);
      paidT.hidden = brk || !me || !(type === 'purchase' || type === 'cost');
      const self = p.partners?.find((x) => x.id === partnerId)?.self;
      const needAcc = brk ? type === 'commission'
        : partnerF.hidden ? ((type === 'purchase' || type === 'cost') ? paidByMe : (type === 'sale' && split && !!me)) : !!self;
      accF.hidden = !needAcc || !p.accountId && !brk;
      accLbl.textContent = brk ? 'به کدام حساب من واریز شد؟' : (type === 'contribution' || type === 'purchase' || type === 'cost') ? 'از کدام حساب خودم پرداخت شد؟' : 'به کدام حساب خودم آمد؟';
      accHint.textContent = brk ? 'اگر حساب انتخاب کنی، درآمد در حساب و گزارش ماهانه (منبع «کمیسیون املاک») هم ثبت می‌شود.'
        : 'اگر حساب انتخاب کنی، پول از/به آن حساب هم جابه‌جا می‌شود و نقدینگی‌ات درست می‌ماند.' + (type === 'sale' && multi ? ' سهم هر شریک جدا ثبت می‌شود.' : '');
    };
    paint();
    b.append(h('div', { class: 'field' }, h('span', null, 'نوع'), typeChips), field('مبلغ (' + (CURRENCIES[cur]?.name || cur) + ')', amount), field('تاریخ', jd), catF, unitF, partnerF, paidT, splitT, accF, field('یادداشت', note),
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
            if (accId) {
              const src = await ensureCommissionSource(S);
              const saved = await S.put('transactions', { ...(e?.txId && S.get('transactions', e.txId) ? { id: e.txId } : {}), type: 'income', status: 'posted', date, accountId: accId, amount: val, sourceId: src.id, note: 'کمیسیون: ' + p.name });
              obj.txId = saved.id;
            } else if (e?.txId) { if (S.get('transactions', e.txId)) await S.remove('transactions', e.txId); obj.txId = undefined; }
          }
          const saved = await S.put('reEntries', obj);
          // 3) paired entries (my contribution for a cost / distributions of a sale)
          const oldPairs = pairsOf(S, saved);
          const wantContribution = !brk && me && (type === 'purchase' || type === 'cost') && paidByMe && accId && p.accountId;
          const wantSplit = !brk && type === 'sale' && split && (p.partners || []).length;
          if (!wantContribution && !wantSplit) for (const q of oldPairs) await removeEntryDeep(S, q);
          if (wantContribution) {
            const old = oldPairs[0]; for (const q of oldPairs.slice(1)) await removeEntryDeep(S, q);
            const txId = await mirrorTransfer(S, p, 'in', accId, val, date, old?.txId);
            await S.put('reEntries', { ...(old ? { id: old.id } : {}), projectId: p.id, type: 'contribution', partnerId: me.id, amount: val, date, txId, forEntryId: saved.id, note: 'پرداخت من برای: ' + (type === 'cost' ? COST_CATEGORIES[costCategory] : 'خرید') });
          }
          if (wantSplit) {
            for (const q of oldPairs) await removeEntryDeep(S, q);
            for (const { partner, amount: a } of splitByShare(val, p.partners)) {
              if (!(a > 0)) continue;
              const txId = partner.self && accId && p.accountId ? await mirrorTransfer(S, p, 'out', accId, a, date) : undefined;
              await S.put('reEntries', { projectId: p.id, type: 'distribution', partnerId: partner.id, amount: a, date, txId, forEntryId: saved.id, note: 'سهم از فروش' });
            }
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
    const recBox = h('div', null, field('سهم من به کدام حساب برود؟', accSel, 'مبلغ فروش بین شرکا طبق سهمشان تقسیم و ثبت می‌شود. اگر خریدار قسطی می‌دهد، «همه‌اش دریافت شد» را خاموش کن و بعداً هر دریافتی را ثبت کن.'));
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
            const accId = accSel.value;
            for (const { partner, amount: a } of splitByShare(pv, p.partners || [])) {
              if (!(a > 0)) continue;
              const txId = partner.self && accId && p.accountId ? await mirrorTransfer(S, p, 'out', accId, a, date) : undefined;
              await S.put('reEntries', { projectId: p.id, type: 'distribution', partnerId: partner.id, amount: a, date, txId, forEntryId: sale.id, note: 'سهم از فروش' });
            }
          }
          await sync(ctx, p.id); close(); toast('فروش ثبت شد');
        } catch (e) { toast(e.message || 'خطا'); }
      } }, 'ذخیره'));
    if (wasSold) b.append(h('button', { class: 'btn block', style: { marginTop: '10px' }, onclick: async () => {
      try { await S.put('reProjects', { id: p.id, status: 'listed' }); await sync(ctx, p.id); close(); toast('دوباره در بازار'); } catch (e) { toast(e.message); }
    } }, 'برگرداندن به «در بازار فروش»'));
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
