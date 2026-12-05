// Real-estate section: #/estate (projects list) and #/estate/<projectId> (one project). Owner: thread A.
// Uses B's helpers and CSS classes; extra CSS is injected below (scoped with .re-).
import { h } from '../dom.js';
import { icon } from '../icons.js';
import { money, compact, date as fdate, fa, relDay, curScale } from '../fmt.js';
import { openSheet, toast, confirmSheet } from '../components/sheet.js';
import { seg, chips, field, textInput, amountInput, select, jalaliDate, toggle } from '../components/forms.js';
import { formatNumber, CURRENCIES } from '../../core/money.js';
import { ACCOUNT_KINDS } from '../../core/contracts.js';
import {
  projectSummary, portfolio, syncProjectValuation, PROJECT_STATUS, UNIT_STATUS, ENTRY_TYPES, COST_CATEGORIES,
  pctToBp, newPartnerId, BP,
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

async function sync(ctx, projectId) {
  try { await syncProjectValuation(ctx.store, projectId, ctx.today()); } catch (e) { console.warn('re sync', e); }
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
    h('button', { class: 'icon-btn back-btn', 'aria-label': 'بازگشت', onclick: () => ctx.back('accounts') }, icon('back')),
    h('h1', null, 'املاک و پروژه‌ها'),
    h('button', { class: 'icon-btn', 'aria-label': 'پروژه‌ی جدید', onclick: () => projectSheet(ctx) }, icon('plus'))));

  if (!items.length) {
    c.append(h('div', { class: 'card empty' },
      h('p', null, 'هر ملک یا پروژه‌ی ساخت را این‌جا ثبت کن: قیمت خرید، هزینه‌ها، واحدها، فروش، شرکا و سهم هر کدام. سهم تو خودکار در خالص دارایی حساب می‌شود.'),
      h('button', { class: 'btn primary', onclick: () => projectSheet(ctx) }, 'ثبت اولین پروژه')));
    return;
  }
  const irt = totals.IRT;
  if (irt) c.append(h('div', { class: 're-hero' },
    h('div', { class: 'label' }, 'ارزش سهم من از همه‌ی پروژه‌ها'),
    h('div', { class: 'big num sens' }, compact(irt.myEquity), h('small', { style: { fontSize: '14px', marginInlineStart: '6px' } }, 'تومان')),
    h('div', { class: 'row2' }, h('span', null, 'سود پیش‌بینی سهم من', h('b', { class: 'num sens' }, signed(irt.myProfit, 'IRT', ctx))),
      h('span', null, 'تعداد پروژه', h('b', { class: 'num' }, fa(items.length))))));

  const groups = [['active', items.filter((s) => s.project.status !== 'done')], ['done', items.filter((s) => s.project.status === 'done')]];
  for (const [g, list] of groups) {
    if (!list.length) continue;
    c.append(h('div', { class: 'section-title' }, g === 'active' ? 'پروژه‌های جاری' : 'تمام‌شده'));
    c.append(h('div', { class: 'list' }, list.map((s) => h('button', { class: 'row', onclick: () => ctx.navigate('estate/' + s.project.id) },
      h('div', { class: 'ico gold' }, icon('property')),
      h('div', { class: 'main' }, h('div', { class: 't' }, s.project.name),
        h('div', { class: 's' }, [PROJECT_STATUS[s.project.status], s.unitCounts.total && `${fa(s.unitCounts.sold)} از ${fa(s.unitCounts.total)} واحد فروخته`, s.partners.length > 1 && `${fa(s.partners.length)} شریک`].filter(Boolean).join(' · '))),
      h('div', { class: 'end' }, h('div', { class: 'amt num sens' }, short(s.myEquity, s.currency, ctx)),
        h('div', { class: 'amt2 num sens ' + (s.myProfit < 0 ? 'neg' : 'pos') }, 'سود ' + signed(s.myProfit, s.currency, ctx)))))));
  }
}

// ---------------- one project ----------------
function renderProject(c, ctx, id) {
  const p = ctx.store.get('reProjects', id);
  const back = h('button', { class: 'icon-btn back-btn', 'aria-label': 'بازگشت', onclick: () => ctx.navigate('estate') }, icon('back'));
  if (!p) { c.append(h('div', { class: 'topbar' }, back), h('div', { class: 'card empty' }, 'این پروژه پیدا نشد.')); return; }
  const s = projectSummary(ctx.snap(), id);
  const cur = p.currency;
  c.append(h('div', { class: 'topbar' }, back, h('h1', null, p.name),
    h('button', { class: 'icon-btn', 'aria-label': 'ویرایش پروژه', onclick: () => projectSheet(ctx, p) }, icon('note'))));

  const hasPartners = s.partners.length > 0;
  c.append(h('div', { class: 're-hero' },
    h('div', { class: 'label' }, [PROJECT_STATUS[p.status], p.location].filter(Boolean).join(' · ')),
    h('div', { class: 'label', style: { marginTop: '10px' } }, hasPartners ? `ارزش سهم من (${pctText(s.myShare)})` : 'ارزش فعلی پروژه'),
    h('div', { class: 'big num sens' }, short(s.myEquity, cur, ctx)),
    h('div', { class: 'row2' },
      h('span', null, 'سود پیش‌بینی' + (hasPartners ? ' سهم من' : ''), h('b', { class: 'num sens' }, signed(s.myProfit, cur, ctx))),
      s.roi != null && h('span', null, 'بازده کل', h('b', { class: 'num' }, (s.roi < 0 ? '−' : '') + pctText(Math.abs(s.roi)))))));

  c.append(h('div', { class: 'btn-row', style: { marginBottom: '14px' } },
    h('button', { class: 'btn dark', onclick: () => entrySheet(ctx, p) }, icon('plus'), 'ثبت ردیف'),
    h('button', { class: 'btn', onclick: () => unitSheet(ctx, p) }, icon('plus'), 'واحد')));

  c.append(h('div', { class: 're-stats' },
    stat('تمام‌شده‌ی کل', short(s.totalCost, cur, ctx), s.purchase ? 'خرید ' + short(s.purchase, cur, ctx) + ' + هزینه ' + short(s.costs, cur, ctx) : null),
    stat('هر متر تمام‌شده', s.costPerM2 != null ? short(s.costPerM2, cur, ctx) : '—', s.area ? fa(formatNumber(s.area)) + ' متر' : 'متراژ ثبت نشده'),
    stat('دریافتی از فروش', short(s.sales + s.otherIncome, cur, ctx), s.buyerOwed ? 'مانده‌ی خریداران ' + short(s.buyerOwed, cur, ctx) : null),
    stat('ارزش واحدهای مانده', short(s.remainingValue, cur, ctx), `${fa(s.unitCounts.unsold + s.unitCounts.kept)} واحد`),
    stat('سود محقق‌شده', signed(s.realizedProfit, cur, ctx), 'فروش منهای تمام‌شده'),
    stat('سود پیش‌بینی کل', signed(s.projectedProfit, cur, ctx), 'با ارزش واحدهای مانده'),
    stat('موجودی صندوق پروژه', signed(s.cash, cur, ctx), 'آورده + فروش − هزینه − برداشت', 'wide')));

  // Costs by category
  const costRows = Object.entries(s.costByCategory).sort((a, b) => b[1] - a[1]);
  if (s.purchase || costRows.length) {
    c.append(h('div', { class: 'section-title' }, 'ریز تمام‌شده'));
    const rows = [['خرید ملک/زمین', s.purchase], ...costRows.map(([k, v]) => [COST_CATEGORIES[k] || k, v])].filter(([, v]) => v);
    c.append(h('div', { class: 'card flat' }, rows.map(([k, v]) => h('div', null,
      h('div', { class: 'kv' }, h('span', { class: 'muted' }, k), h('b', { class: 'num sens' }, short(v, cur, ctx))),
      h('div', { class: 're-bar' }, h('i', { style: { width: Math.round((v / (s.totalCost || 1)) * 100) + '%' } }))))));
  }

  // Partners
  if (hasPartners) {
    c.append(h('div', { class: 'section-title' }, 'شرکا و سهم هر کدام'));
    c.append(h('div', { class: 'list' }, s.partners.map((pt) => h('div', { class: 'row', style: { alignItems: 'flex-start' } },
      h('div', { class: 'ico' }, icon('people')),
      h('div', { class: 'main' }, h('div', { class: 't' }, pt.name + (pt.self && pt.name !== 'خودم' ? ' (من)' : '') + ' · ' + pctText(pt.share)),
        h('div', { class: 's' }, 'آورده ' + short(pt.contributed, cur, ctx) + ' · برداشت ' + short(pt.received, cur, ctx)),
        pt.capitalBalance !== 0 && s.totalCost > 0 && h('div', { class: 's ' + (pt.capitalBalance < 0 ? 'neg' : 'pos') },
          pt.capitalBalance < 0 ? 'کمتر از سهمش آورده: ' + short(-pt.capitalBalance, cur, ctx) : 'بیشتر از سهمش آورده: ' + short(pt.capitalBalance, cur, ctx))),
      h('div', { class: 'end' }, h('div', { class: 'amt num sens' }, short(pt.equityShare, cur, ctx)),
        h('div', { class: 'amt2 num sens' }, 'سود ' + signed(pt.profitShare, cur, ctx)))))));
  }

  // Units
  c.append(h('div', { class: 'section-title' }, h('span', null, 'واحدها'), h('button', { class: 'link', onclick: () => unitSheet(ctx, p) }, '+ واحد')));
  if (!s.units.length) c.append(h('div', { class: 'card empty' }, 'واحدی ثبت نشده. هر آپارتمان، مغازه یا قطعه را یک واحد بگیر.'));
  else c.append(h('div', { class: 'list' }, s.units.map((u) => h('button', { class: 'row', onclick: () => unitSheet(ctx, p, u) },
    h('div', { class: 'ico' + (u.status === 'sold' ? ' inc' : '') }, icon(u.status === 'sold' ? 'check' : 'property')),
    h('div', { class: 'main' }, h('div', { class: 't' }, u.name),
      h('div', { class: 's' }, [u.area && fa(formatNumber(u.area)) + ' متر', UNIT_STATUS[u.status], u.buyer].filter(Boolean).join(' · '))),
    h('div', { class: 'end' },
      h('div', { class: 'amt num sens' }, u.status === 'sold' ? short(u.salePrice ?? u.received, cur, ctx) : u.estValue ? short(u.estValue, cur, ctx) : '—'),
      u.owed > 0 && h('span', { class: 'badge warn' }, 'مانده ' + short(u.owed, cur, ctx)))))));

  // Entries
  const entries = ctx.store.list('reEntries').filter((e) => e.projectId === id);
  c.append(h('div', { class: 'section-title' }, h('span', null, 'ردیف‌ها'), h('button', { class: 'link', onclick: () => entrySheet(ctx, p) }, '+ ردیف')));
  if (!entries.length) c.append(h('div', { class: 'card empty' }, 'خرید، هزینه‌ها، فروش و آورده‌ی شرکا را این‌جا ثبت کن.'));
  else c.append(h('div', { class: 'list' }, entries.slice(0, 120).map((e) => entryRow(ctx, p, e))));

  if (p.accountId) c.append(h('p', { class: 'hint', style: { margin: '14px 6px' } }, 'ارزش سهم تو از این پروژه خودکار در خالص دارایی (حساب «' + ctx.accountName(p.accountId) + '») به‌روز می‌شود.'));
}

function entryRow(ctx, p, e) {
  const inflow = e.type === 'sale' || e.type === 'income' || e.type === 'contribution';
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
    b.append(h('div', { class: 'card flat' },
      kv('مبلغ', amt(e.amount, p.currency, ctx)), kv('تاریخ', fdate(e.date)),
      kv('دسته', e.type === 'cost' && COST_CATEGORIES[e.costCategory]),
      kv('شریک', p.partners?.find((x) => x.id === e.partnerId)?.name),
      kv('واحد', e.unitId && ctx.store.get('reUnits', e.unitId)?.name),
      kv('حساب', e.txId && 'از/به حساب‌های تو هم ثبت شده'),
      kv('یادداشت', e.note)),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn', onclick: () => { close(); entrySheet(ctx, p, e); } }, 'ویرایش'),
      h('button', { class: 'btn danger', onclick: async () => {
        if (!(await confirmSheet('حذف ردیف', e.txId ? 'این ردیف و انتقال مربوط به آن در حساب‌هایت حذف شوند؟' : 'این ردیف حذف شود؟', 'حذف', true))) return;
        try {
          if (e.txId && ctx.store.get('transactions', e.txId)) await ctx.store.remove('transactions', e.txId);
          await ctx.store.remove('reEntries', e.id); await sync(ctx, p.id); close(); toast('حذف شد');
        } catch (err) { toast(err.message); }
      } }, 'حذف')));
  });
}

// ---------------- sheets ----------------
function projectSheet(ctx, p) {
  const isNew = !p;
  openSheet(isNew ? 'پروژه‌ی جدید' : 'ویرایش پروژه', (b, close) => {
    const custom = ctx.customCurrencies();
    let status = p?.status || 'building';
    const name = textInput(p?.name || '', 'مثلاً: ساختمان خیابان نمونه');
    const loc = textInput(p?.location || '', 'محله یا آدرس کوتاه (اختیاری)');
    const area = amountInput(p?.totalArea ?? '', 'متر مربع (اختیاری)');
    const curSel = select([...Object.values(CURRENCIES), ...custom].map((x) => [x.code, x.name]), p?.currency || 'IRT');
    if (!isNew) curSel.disabled = true;
    const statusSeg = chips(Object.entries(PROJECT_STATUS).map(([id, label]) => ({ id, label })), status, (v) => { status = v; }, { wrap: true });

    let partners = (p?.partners || []).map((x) => ({ ...x }));
    let shared = partners.length > 0;
    const pBox = h('div');
    const paintPartners = () => {
      pBox.replaceChildren();
      if (!shared) return;
      if (!partners.length) partners = [{ id: newPartnerId(), name: 'خودم', self: true, shareBp: 5000 }, { id: newPartnerId(), name: '', shareBp: 5000 }];
      for (const pt of partners) {
        const n = textInput(pt.name, 'نام شریک'); n.addEventListener('input', () => { pt.name = n.value; });
        if (pt.self) n.disabled = true;
        const sh = amountInput(pt.shareBp / 100, '٪'); sh.addEventListener('input', () => { const v = sh.major(); pt.shareBp = isNaN(v) ? 0 : pctToBp(v); });
        const del = h('button', { class: 'icon-btn ghost', type: 'button', 'aria-label': 'حذف شریک', disabled: !!pt.self, onclick: () => { partners = partners.filter((x) => x !== pt); paintPartners(); } }, icon('del'));
        pBox.append(h('div', { class: 're-partner' }, n, sh, del));
      }
      pBox.append(h('button', { class: 'btn sm', type: 'button', onclick: () => { partners.push({ id: newPartnerId(), name: '', shareBp: 0 }); paintPartners(); } }, '+ شریک'),
        h('div', { class: 'hint' }, 'درصد سهم هر شریک؛ جمع باید ۱۰۰ باشد. ردیف «خودم» سهم تو است.'));
    };
    const sharedToggle = toggle('این پروژه شریک دارد', shared, (v) => { shared = v; paintPartners(); });
    paintPartners();

    b.append(field('نام پروژه یا فایل', name), h('div', { class: 'field' }, h('span', null, 'وضعیت'), statusSeg),
      field('محل', loc), field('متراژ کل (برای قیمت هر متر)', area, 'اگر خالی باشد، جمع متراژ واحدها حساب می‌شود.'),
      field('ارز حساب‌وکتاب پروژه', curSel), h('div', { class: 'field' }, sharedToggle), pBox,
      h('button', { class: 'btn primary block', onclick: async () => {
        try {
          const nm = name.value.trim(); if (!nm) { toast('نام پروژه را وارد کن'); return; }
          const ar = area.major();
          const ps = shared ? partners.map((x) => ({ ...x, name: (x.name || '').trim() })) : [];
          if (shared && ps.reduce((a, x) => a + x.shareBp, 0) !== BP) { toast('جمع سهم شرکا باید ۱۰۰٪ باشد'); return; }
          const obj = { ...(p ? { id: p.id } : {}), name: nm, status, location: loc.value.trim() || undefined, totalArea: isNaN(ar) ? undefined : ar, currency: curSel.value, partners: ps };
          let saved;
          if (isNew) {
            const acc = await ctx.store.createAccount({ name: nm, kind: 'property', currency: curSel.value, note: 'پروژه‌ی املاک' }, 0, ctx.today());
            try { saved = await ctx.store.put('reProjects', { ...obj, accountId: acc.id, startDate: ctx.today() }); }
            catch (e) { await ctx.store.remove('accounts', acc.id); throw e; }
          } else {
            saved = await ctx.store.put('reProjects', obj);
            const acc = p.accountId && ctx.store.get('accounts', p.accountId);
            if (acc && acc.name !== nm) await ctx.store.put('accounts', { id: acc.id, name: nm });
          }
          await sync(ctx, saved.id);
          close(); toast(isNew ? 'پروژه ساخته شد' : 'ذخیره شد');
          if (isNew) ctx.navigate('estate/' + saved.id);
        } catch (e) { toast(e.message || 'خطا'); }
      } }, isNew ? 'ساخت پروژه' : 'ذخیره'));
    if (!isNew) b.append(h('button', { class: 'btn danger block', style: { marginTop: '10px' }, onclick: async () => {
      if (!(await confirmSheet('بایگانی پروژه', 'پروژه و حساب آن از فهرست و خالص دارایی کنار می‌روند (داده پاک نمی‌شود). ادامه؟', 'بایگانی', true))) return;
      try {
        await ctx.store.remove('reProjects', p.id);
        if (p.accountId && ctx.store.get('accounts', p.accountId)) await ctx.store.remove('accounts', p.accountId);
        close(); ctx.navigate('estate'); toast('بایگانی شد');
      } catch (e) { toast(e.message); }
    } }, 'بایگانی پروژه'));
  });
}

function entrySheet(ctx, p, e) {
  const isNew = !e;
  openSheet(isNew ? 'ردیف جدید' : 'ویرایش ردیف', (b, close) => {
    const S = ctx.store; const cur = p.currency; const scale = curScale(cur, ctx.customCurrencies());
    let type = e?.type || 'cost';
    let costCategory = e?.costCategory || 'construction';
    let partnerId = e?.partnerId || p.partners?.find((x) => x.self)?.id || p.partners?.[0]?.id;
    let unitId = e?.unitId || '';
    const types = Object.entries(ENTRY_TYPES).filter(([k]) => p.partners?.length || (k !== 'contribution' && k !== 'distribution'));
    const typeChips = chips(types.map(([id, label]) => ({ id, label })), type, (v) => { type = v; paint(); }, { wrap: true });
    const amount = amountInput(e ? e.amount / 10 ** scale : '', '۰');
    const jd = jalaliDate(e?.date || ctx.today());
    const note = textInput(e?.note || '', 'یادداشت (اختیاری)');
    const catChips = chips(Object.entries(COST_CATEGORIES).map(([id, label]) => ({ id, label })), costCategory, (v) => { costCategory = v; }, { wrap: true });
    const units = S.list('reUnits').filter((u) => u.projectId === p.id);
    const unitSel = select([['', '— بدون واحد —'], ...units.map((u) => [u.id, u.name + (u.status === 'sold' ? ' (فروخته)' : '')])], unitId);
    const partnerChips = chips((p.partners || []).map((x) => ({ id: x.id, label: x.name + (x.self ? ' (من)' : '') })), partnerId, (v) => { partnerId = v; paint(); }, { wrap: true });
    const liq = S.list('accounts').filter((a) => isLiq(a) && a.currency === cur);
    const accSel = select([['', 'در حساب‌هایم ثبت نشود'], ...liq.map((a) => [a.id, a.name])], e?.txId ? (S.get('transactions', e.txId)?.[type === 'contribution' ? 'accountId' : 'toAccountId'] || '') : (S.getSettings().lastAccountId && liq.some((a) => a.id === S.getSettings().lastAccountId) ? S.getSettings().lastAccountId : liq[0]?.id || ''));
    const accLbl = h('span');
    const catF = h('div', { class: 'field' }, h('span', null, 'دسته‌ی هزینه'), catChips);
    const unitF = field('کدام واحد', unitSel);
    const partnerF = h('div', { class: 'field' }, h('span', null, 'کدام شریک'), partnerChips);
    const accF = h('label', { class: 'field' }, accLbl, accSel, h('div', { class: 'hint' }, 'اگر حساب انتخاب کنی، پول از/به آن حساب هم جابه‌جا می‌شود (نقدینگی‌ات درست می‌ماند).'));
    const paint = () => {
      catF.hidden = type !== 'cost';
      unitF.hidden = type !== 'sale';
      partnerF.hidden = type !== 'contribution' && type !== 'distribution';
      const self = p.partners?.find((x) => x.id === partnerId)?.self;
      accF.hidden = partnerF.hidden || !self || (!isNew && !e.txId);
      accLbl.textContent = type === 'contribution' ? 'از کدام حساب خودم پرداخت شد؟' : 'به کدام حساب خودم آمد؟';
    };
    paint();
    b.append(h('div', { class: 'field' }, h('span', null, 'نوع'), typeChips), field('مبلغ (' + (CURRENCIES[cur]?.name || cur) + ')', amount), field('تاریخ', jd), catF, unitF, partnerF, accF, field('یادداشت', note),
      h('button', { class: 'btn primary block', onclick: async () => {
        try {
          const units_ = amount.units(scale); if (!(units_ > 0)) { toast('مبلغ را وارد کن'); return; }
          const isPartnerType = type === 'contribution' || type === 'distribution';
          const obj = { ...(e ? { id: e.id, txId: e.txId } : {}), projectId: p.id, type, amount: units_, date: jd.value(), note: note.value.trim() || undefined,
            costCategory: type === 'cost' ? costCategory : undefined, unitId: type === 'sale' ? unitSel.value || undefined : undefined,
            partnerId: isPartnerType ? partnerId : undefined };
          // My own money in/out: mirror as a transfer between my liquid account and the project account.
          const self = isPartnerType && p.partners?.find((x) => x.id === partnerId)?.self;
          const accId = !accF.hidden ? accSel.value : '';
          if (self && accId && p.accountId) {
            const tx = type === 'contribution'
              ? { type: 'transfer', status: 'posted', date: obj.date, accountId: accId, amount: units_, toAccountId: p.accountId, toAmount: units_, note: 'آورده به ' + p.name }
              : { type: 'transfer', status: 'posted', date: obj.date, accountId: p.accountId, amount: units_, toAccountId: accId, toAmount: units_, note: 'برداشت از ' + p.name };
            const saved = await S.put('transactions', { ...(e?.txId && S.get('transactions', e.txId) ? { id: e.txId } : {}), ...tx });
            obj.txId = saved.id;
          } else if (e?.txId && (!self || !accId)) {
            if (S.get('transactions', e.txId)) await S.remove('transactions', e.txId);
            obj.txId = undefined;
          }
          await S.put('reEntries', obj);
          if (type === 'sale' && obj.unitId) {
            const u = S.get('reUnits', obj.unitId);
            if (u && u.status !== 'sold') await S.put('reUnits', { id: u.id, status: 'sold', salePrice: u.salePrice ?? units_, saleDate: obj.date });
          }
          await sync(ctx, p.id);
          close(); toast('ثبت شد');
        } catch (err) { toast(err.message || 'خطا'); }
      } }, 'ثبت'));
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
