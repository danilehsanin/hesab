// v2 planning screens: #/budget, #/goals, #/dues, #/annual + small cards for the home screen.
// Math lives in core/planning.js and report/annual.js (pure, tested). Uses B's helpers; extra CSS scoped with .pl-.
import { h } from '../dom.js';
import { icon } from '../icons.js';
import { money, compact, toman as fmtToman, date as fdate, fa, usd as fmtUsd, pct } from '../fmt.js';
import { openSheet, toast, confirmSheet } from '../components/sheet.js';
import { seg, chips, field, textInput, amountInput, jalaliDate, toggle } from '../components/forms.js';
import { formatNumber, currencyOf } from '../../core/money.js';
import { ACCOUNT_KINDS } from '../../core/contracts.js';
import { monthKeyOf, addMonths, formatMonthKey, JALALI_MONTHS, isoToJalali, toFaDigits, addDays } from '../../core/jalali.js';
import { budgetStatus, goalsProgress, goalProgress, dueReminders, installmentSeries, GOAL_TYPES, DUE_KINDS, DEFAULT_WARN_BP } from '../../core/planning.js';
import { monthlyReport } from '../../report/monthly.js';
import { annualReport, yearsWithData } from '../../report/annual.js';
import { barChart, lineChart, ensureChartStyles, compactFa } from '../../report/chart.js';

const CSS = `
.pl-hero{background:var(--hero-bg);color:var(--hero-ink);border-radius:var(--r-xl);padding:18px;margin:0 0 14px;box-shadow:var(--shadow-lg);position:relative;overflow:hidden}
.pl-hero .label{color:var(--hero-ink-2);font-size:13px}
.pl-hero .big{font-size:28px;font-weight:800;margin:4px 0 2px;line-height:1.3}
.pl-hero .big small{font-size:14px;font-weight:600;margin-inline-start:6px;color:var(--hero-ink-2)}
.pl-hero .row2{display:flex;gap:18px;flex-wrap:wrap;margin-top:10px;font-size:13px;color:var(--hero-ink-2)}
.pl-hero .row2 b{color:var(--hero-ink);font-weight:700;margin-inline-start:4px}
.pl-hero .pl-bar{background:rgba(255,255,255,.12)}
.pl-bar{height:8px;border-radius:4px;background:var(--surface-3);overflow:hidden;margin-top:8px;position:relative}
.pl-bar i{display:block;height:100%;border-radius:4px;background:var(--accent);max-width:100%}
.pl-bar i.near{background:var(--warn)} .pl-bar i.over{background:var(--neg)} .pl-bar i.ok{background:var(--pos)}
.pl-bar .pace{position:absolute;top:-2px;bottom:-2px;width:2px;background:var(--ink-3);opacity:.7}
.pl-item{background:var(--surface);border-radius:var(--r-lg);padding:14px 16px;box-shadow:var(--shadow);margin-bottom:10px;display:block;width:100%;text-align:start}
.pl-item .top{display:flex;justify-content:space-between;align-items:baseline;gap:10px}
.pl-item .t{font-weight:700;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pl-item .v{font-weight:700;white-space:nowrap}
.pl-item .sub{display:flex;justify-content:space-between;gap:10px;font-size:12.5px;color:var(--ink-3);margin-top:6px;flex-wrap:wrap}
.pl-nav{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 14px}
.pl-nav b{font-size:16px}
.pl-nav .icon-btn[disabled]{opacity:.3}
.pl-tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:0 0 14px}
.pl-tile{background:var(--surface);border-radius:var(--r-md);padding:12px 4px 10px;box-shadow:var(--shadow);display:flex;flex-direction:column;align-items:center;gap:6px;font-size:12.5px;font-weight:600;color:var(--ink-2);min-width:0;position:relative}
.pl-tile svg{width:22px;height:22px;color:var(--accent)}
.pl-tile .dot{position:absolute;top:8px;inset-inline-end:10px;min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:var(--neg);color:#fff;font-size:11px;line-height:18px;text-align:center}
.pl-stats{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:0 0 14px}
.pl-stat{background:var(--surface);border-radius:var(--r-md);padding:12px 14px;box-shadow:var(--shadow);min-width:0}
.pl-stat .label{font-size:12px;color:var(--ink-3)}
.pl-stat b{display:block;font-size:17px;font-weight:800;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pl-stat small{display:block;color:var(--ink-3);font-size:12px;margin-top:2px}
.pl-stat.wide{grid-column:1/-1}
.pl-goal-chart{margin-top:10px;min-height:90px}
.pl-multi{display:flex;flex-wrap:wrap;gap:8px}
.pl-due-date{width:52px;text-align:center;line-height:1.15;flex:none}
.pl-due-date b{display:block;font-size:18px;font-weight:800}
.pl-due-date span{font-size:11px;color:var(--ink-3)}
.pl-legend{display:flex;gap:14px;font-size:12px;color:var(--ink-3);margin:4px 2px 0}
.pl-legend i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-inline-end:5px;vertical-align:-1px}
.pl-hint{font-size:12.5px;color:var(--ink-3);margin:-4px 4px 12px}
`;
function injectCss() {
  ensureChartStyles();
  if (document.getElementById('pl-css')) return;
  document.head.append(h('style', { id: 'pl-css' }, CSS));
}

// ---------- shared bits ----------
const back = (ctx, to = 'home') => h('button', { class: 'icon-btn back-btn', 'aria-label': 'بازگشت', onclick: () => ctx.back(to) }, icon('back'));
const topbar = (ctx, title, { backTo = 'home', onAdd, addLabel } = {}) => h('div', { class: 'topbar' }, back(ctx, backTo), h('h1', null, title),
  onAdd ? h('button', { class: 'icon-btn', 'aria-label': addLabel || 'افزودن', onclick: onAdd }, icon('plus')) : h('span', { style: { width: '44px' } }));
const pctInt = (r) => (r == null || !isFinite(r) ? '—' : formatNumber(Math.round(r * 100)) + '٪');
const signedCompact = (n) => (n < 0 ? '−' : n > 0 ? '+' : '') + compact(Math.abs(n));
const stat = (label, value, sub, cls = '') => h('div', { class: 'pl-stat ' + cls }, h('div', { class: 'label' }, label), h('b', { class: 'num sens' }, value), sub && h('small', null, sub));
const bar = (ratio, level = '', pace) => h('div', { class: 'pl-bar' },
  h('i', { class: level, style: { width: Math.max(ratio > 0 ? 2 : 0, Math.min(100, Math.round((ratio || 0) * 100))) + '%' } }),
  pace != null && pace > 0 && pace < 1 ? h('span', { class: 'pace', style: { insetInlineStart: Math.round(pace * 100) + '%' }, title: 'امروز' }) : null);
const goalAmount = (units, cur) => (cur === 'USD' ? fmtUsd(units) : compact(units) + ' تومان');
async function save(ctx, kind, obj) {
  try { return await ctx.store.put(kind, obj); }
  catch (e) { toast(e?.message || 'ذخیره نشد'); return null; }
}
function errorBox(c, e) { console.error(e); c.append(h('div', { class: 'card empty' }, 'خطا در نمایش این صفحه.')); }
function multiChips(items, selected, onChange) {
  const set = new Set(selected);
  const el = h('div', { class: 'pl-multi' });
  const draw = () => el.replaceChildren(...items.map((it) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(set.has(it.id)),
    onclick: () => { set.has(it.id) ? set.delete(it.id) : set.add(it.id); draw(); onChange?.([...set]); } }, it.label)));
  draw(); el.value = () => [...set]; return el;
}

// =====================================================================================
// Budget
// =====================================================================================
export const budgetScreen = {
  id: 'budget', title: 'بودجه',
  render(c, ctx) {
    injectCss();
    const today = ctx.today();
    let mk = /^\d{4}-\d{2}$/.test(ctx.query?.m || '') ? ctx.query.m : monthKeyOf(today);
    c.append(topbar(ctx, 'بودجه‌ی ماهانه', { onAdd: () => budgetSheet(ctx), addLabel: 'بودجه‌ی تازه' }));
    const body = h('div'); c.append(body);
    const draw = () => {
      body.replaceChildren();
      try { renderBudget(body, ctx, mk, (k) => { mk = k; draw(); }); } catch (e) { errorBox(body, e); }
    };
    draw();
  },
};

function renderBudget(c, ctx, mk, setMonth) {
  const today = ctx.today(); const snap = ctx.snap();
  const st = budgetStatus(snap, mk, today);
  const cur = monthKeyOf(today);
  c.append(h('div', { class: 'pl-nav' },
    h('button', { class: 'icon-btn', 'aria-label': 'ماه قبل', onclick: () => setMonth(addMonths(mk, -1)) }, h('span', { style: { transform: 'scaleX(-1)', display: 'inline-flex' } }, icon('back'))),
    h('b', null, formatMonthKey(mk)),
    h('button', { class: 'icon-btn', 'aria-label': 'ماه بعد', disabled: mk >= cur, onclick: () => mk < cur && setMonth(addMonths(mk, 1)) }, icon('back'))));

  if (!st.rows.length) {
    c.append(h('div', { class: 'card empty' },
      h('p', null, 'برای هر دسته‌ی خرج یک سقف ماهانه بگذار. وقتی به ۸۰٪ سقف برسی یا با این سرعت از آن رد شوی، همین‌جا و در صفحه‌ی خانه هشدار می‌بینی.'),
      h('button', { class: 'btn primary', onclick: () => budgetSheet(ctx) }, 'گذاشتن اولین بودجه')));
    return;
  }
  const t = st.total;
  const level = t.spent > t.limit ? 'over' : t.ratio >= 0.8 ? 'near' : 'ok';
  c.append(h('section', { class: 'pl-hero' },
    h('div', { class: 'label' }, st.isCurrent ? 'خرج این ماه از سقف بودجه' : 'خرج ' + formatMonthKey(mk)),
    h('div', { class: 'big num sens' }, compact(t.spent), h('small', null, 'از ' + compact(t.limit))),
    bar(t.ratio, level, st.isCurrent ? st.elapsed : null),
    h('div', { class: 'row2' },
      h('span', null, t.remaining >= 0 ? 'مانده' : 'بیشتر از سقف', h('b', { class: 'num sens' }, compact(Math.abs(t.remaining)))),
      st.unbudgeted > 0 && h('span', null, 'خرج بی‌بودجه', h('b', { class: 'num sens' }, compact(st.unbudgeted))),
      st.isCurrent && h('span', null, 'گذشته از ماه', h('b', { class: 'num' }, pctInt(st.elapsed))))));

  c.append(h('div', null, st.rows.map((r) => {
    const badge = r.level === 'over' ? h('span', { class: 'badge neg' }, 'رد شده')
      : r.level === 'near' ? h('span', { class: 'badge warn' }, pctInt(r.ratio))
      : r.paceOver ? h('span', { class: 'badge warn' }, 'با این سرعت رد می‌شود') : null;
    return h('button', { class: 'pl-item', onclick: () => budgetSheet(ctx, ctx.store.get('budgets', r.budgetId)) },
      h('div', { class: 'top' }, h('span', { class: 't' }, r.name, ' ', badge),
        h('span', { class: 'v num sens' }, compact(r.spent), h('span', { class: 'faint', style: { fontWeight: 500 } }, ' / ' + compact(r.limit)))),
      bar(r.ratio, r.level, st.isCurrent ? st.elapsed : null),
      h('div', { class: 'sub' },
        h('span', { class: 'sens' }, r.remaining >= 0 ? 'مانده ' + compact(r.remaining) : compact(-r.remaining) + ' بیشتر از سقف'),
        st.isCurrent && r.level !== 'over' && h('span', { class: 'sens' }, 'پیش‌بینی پایان ماه ' + compact(r.projected))));
  })));
  c.append(h('p', { class: 'pl-hint' }, 'خط کوچک روی هر نوار یعنی چند درصد از ماه گذشته. اگر نوار از آن جلوتر است، تندتر از برنامه خرج می‌کنی.'));
}

function avgSpend(snap, categoryId, mk, n = 3) {
  let sum = 0;
  for (let i = 1; i <= n; i++) sum += monthlyReport(snap, addMonths(mk, -i)).byCategory.find((r) => r.categoryId === categoryId)?.toman || 0;
  return Math.round(sum / n);
}

function budgetSheet(ctx, existing) {
  const cats = ctx.store.list('categories').filter((x) => x.type === 'expense' && !x.parentId);
  const used = new Set(ctx.store.list('budgets').filter((b) => b.id !== existing?.id).map((b) => b.categoryId));
  const free = cats.filter((x) => !used.has(x.id));
  if (!existing && !free.length) { toast('برای همه‌ی دسته‌ها بودجه گذاشته‌ای'); return; }
  let categoryId = existing?.categoryId || free[0]?.id;
  let warnBp = existing?.warnBp ?? DEFAULT_WARN_BP;
  openSheet(existing ? 'ویرایش بودجه' : 'بودجه‌ی تازه', (b, close) => {
    const amt = amountInput(existing ? existing.amount : '', 'سقف ماهانه به تومان');
    const hint = h('div', { class: 'hint' });
    const snap = ctx.snap(); const mk = monthKeyOf(ctx.today());
    const showHint = () => { const a = categoryId ? avgSpend(snap, categoryId, mk) : 0; hint.textContent = a > 0 ? `میانگین خرج ۳ ماه اخیر: ${fmtToman(a)} تومان` : ''; };
    showHint();
    if (existing) b.append(field('دسته', h('div', { class: 'input', style: { display: 'flex', alignItems: 'center' } }, ctx.categoryName(categoryId))));
    else b.append(field('دسته', chips(free.map((x) => ({ id: x.id, label: x.name })), categoryId, (v) => { categoryId = v; showHint(); }, { wrap: true })));
    b.append(field('سقف ماهانه (تومان)', amt), hint,
      field('هشدار وقتی رسید به', seg([[7000, '۷۰٪'], [8000, '۸۰٪'], [9000, '۹۰٪']], warnBp, (v) => { warnBp = v; })));
    b.append(h('div', { class: 'btn-row', style: { marginTop: '16px' } },
      existing && h('button', { class: 'btn danger', onclick: async () => {
        if (!(await confirmSheet('حذف بودجه', 'بودجه‌ی این دسته حذف شود؟ تراکنش‌ها دست نمی‌خورند.', 'حذف', true))) return;
        await ctx.store.remove('budgets', existing.id); close(); toast('بودجه حذف شد');
      } }, 'حذف'),
      h('button', { class: 'btn primary', style: { flex: 2 }, onclick: async () => {
        const amount = amt.units(0);
        if (!(amount > 0)) { toast('سقف را وارد کن'); return; }
        if (await save(ctx, 'budgets', { ...(existing ? { id: existing.id } : {}), categoryId, amount, warnBp })) { close(); toast('ذخیره شد'); }
      } }, 'ذخیره')));
  });
}

// =====================================================================================
// Goals
// =====================================================================================
const STATUS_BADGE = {
  done: ['pos', 'رسیدی'], 'on-track': ['pos', 'طبق برنامه'], behind: ['warn', 'عقب از برنامه'],
  open: ['', 'بدون تاریخ'], 'below-floor': ['neg', 'زیر کف'], 'no-rate': ['warn', 'نرخ دلار ثبت نشده'],
};

export const goalsScreen = {
  id: 'goals', title: 'اهداف',
  render(c, ctx) {
    injectCss();
    c.append(topbar(ctx, 'اهداف مالی', { onAdd: () => goalSheet(ctx), addLabel: 'هدف تازه' }));
    const cleanups = [];
    try { renderGoals(c, ctx, cleanups); } catch (e) { errorBox(c, e); }
    return () => cleanups.forEach((f) => f());
  },
};

function renderGoals(c, ctx, cleanups) {
  const list = goalsProgress(ctx.snap(), ctx.today());
  if (!list.length) {
    c.append(h('div', { class: 'card empty' },
      h('p', null, 'هدف بگذار تا ببینی چقدر مانده و هر ماه چقدر باید کنار بگذاری. مثلاً خالص دارایی دلاری تا یک تاریخ، پس‌انداز برای یک خرید، یا کفِ نقدی که نباید از آن پایین‌تر بروی.'),
      h('button', { class: 'btn primary', onclick: () => goalSheet(ctx) }, 'گذاشتن اولین هدف')));
    return;
  }
  for (const p of list) {
    const g = p.goal;
    const [cls, label] = STATUS_BADGE[p.status] || ['', ''];
    const chart = h('div', { class: 'pl-goal-chart sens' });
    const card = h('div', { class: 'pl-item' },
      h('div', { class: 'top' },
        h('span', { class: 't' }, g.name),
        h('button', { class: 'icon-btn ghost', 'aria-label': 'ویرایش هدف', style: { width: '36px', height: '36px' }, onclick: () => goalSheet(ctx, ctx.store.get('goals', g.id)) }, icon('note'))),
      h('div', { class: 'sub', style: { marginTop: 0 } }, h('span', null, GOAL_TYPES[g.type] + (g.targetDate ? ' · تا ' + fdate(g.targetDate) : '')), h('span', { class: 'badge ' + cls }, label)),
      p.current != null && h('div', { class: 'top', style: { marginTop: '10px' } },
        h('span', { class: 'v num sens', style: { fontSize: '20px' } }, goalAmount(p.current, g.currency)),
        h('span', { class: 'faint num sens' }, (g.type === 'liquidity' ? 'کف ' : 'هدف ') + goalAmount(p.target, g.currency))),
      p.current != null && bar(p.ratio, p.status === 'done' ? 'ok' : p.status === 'below-floor' ? 'over' : p.status === 'behind' ? 'near' : ''),
      p.current != null && h('div', { class: 'sub' },
        h('span', null, pctInt(p.ratio)),
        p.status !== 'done' && g.type !== 'liquidity' && h('span', { class: 'sens' }, 'مانده ' + goalAmount(p.remaining, g.currency)),
        p.perMonth > 0 && p.status !== 'done' && h('span', { class: 'sens' }, 'ماهی ' + goalAmount(p.perMonth, g.currency) + ' لازم است')),
      p.history.length > 2 && chart);
    c.append(card);
    if (p.history.length > 2) {
      const pts = p.history.filter((x) => x.value != null).map((x) => ({ label: JALALI_MONTHS[+x.monthKey.split('-')[1] - 1], value: g.currency === 'USD' ? x.value / 100 : x.value }));
      cleanups.push(lineChart(chart, pts, { height: 96, color: 'var(--accent)', format: compactFa, ariaLabel: 'روند ' + g.name }));
    }
  }
  c.append(h('p', { class: 'pl-hint' }, 'هدف دلاری با آخرین نرخ دلار ثبت‌شده حساب می‌شود.'));
}

function goalSheet(ctx, existing) {
  const today = ctx.today();
  let type = existing?.type || 'networth';
  let currency = existing?.currency || 'USD';
  let hasDate = existing ? !!existing.targetDate : true;
  const accs = ctx.store.list('accounts').filter((a) => ACCOUNT_KINDS[a.kind]?.side === 'asset' && a.kind !== 'receivable');
  openSheet(existing ? 'ویرایش هدف' : 'هدف تازه', (b, close) => {
    const name = textInput(existing?.name || '', 'مثلاً: خالص دارایی ۱۴۱۰');
    const amt = amountInput(existing ? (existing.currency === 'USD' ? existing.target / 100 : existing.target) : '', 'مبلغ هدف');
    const dateIn = jalaliDate(existing?.targetDate || addDays(today, 365 * 3));
    const dateWrap = h('div', null, field('تا تاریخ', dateIn));
    const accPick = multiChips(accs.map((a) => ({ id: a.id, label: a.name })), existing?.accountIds || []);
    const accWrap = h('div', null, field('حساب‌هایی که برای این هدف کنار می‌گذاری', accs.length ? accPick : h('div', { class: 'hint' }, 'اول یک حساب بساز.')));
    const amtLabel = h('span');
    const sync = () => {
      accWrap.classList.toggle('hidden', type !== 'savings');
      dateWrap.classList.toggle('hidden', !hasDate || type === 'liquidity');
      dateToggle.classList.toggle('hidden', type === 'liquidity');
      amtLabel.textContent = (type === 'liquidity' ? 'حداقل نقد در دسترس' : 'مبلغ هدف') + (currency === 'USD' ? ' (دلار)' : ' (تومان)');
    };
    const dateToggle = toggle('تاریخ هدف دارد', hasDate, (v) => { hasDate = v; sync(); });
    b.append(
      field('نوع هدف', seg(Object.entries(GOAL_TYPES).map(([k, v]) => [k, v.replace('پس‌انداز برای یک هدف', 'پس‌انداز').replace('کف نقد در دسترس', 'کف نقد')]), type, (v) => { type = v; sync(); })),
      field('نام', name),
      field('واحد', seg([['USD', 'دلار'], ['IRT', 'تومان']], currency, (v) => { currency = v; sync(); })),
      h('label', { class: 'field' }, amtLabel, amt),
      accWrap, dateToggle, dateWrap);
    sync();
    b.append(h('div', { class: 'btn-row', style: { marginTop: '16px' } },
      existing && h('button', { class: 'btn danger', onclick: async () => {
        if (!(await confirmSheet('حذف هدف', 'این هدف حذف شود؟ داده‌ی حساب‌ها دست نمی‌خورد.', 'حذف', true))) return;
        await ctx.store.remove('goals', existing.id); close(); toast('هدف حذف شد');
      } }, 'حذف'),
      h('button', { class: 'btn primary', style: { flex: 2 }, onclick: async () => {
        const target = amt.units(currency === 'USD' ? 2 : 0);
        if (!(target > 0)) { toast('مبلغ هدف را وارد کن'); return; }
        const obj = { ...(existing ? { id: existing.id } : {}), name: name.value.trim() || GOAL_TYPES[type], type, currency, target,
          startDate: existing?.startDate || today,
          targetDate: hasDate && type !== 'liquidity' ? dateIn.value() : undefined,
          accountIds: type === 'savings' ? accPick.value() : undefined };
        if (await save(ctx, 'goals', obj)) { close(); toast('ذخیره شد'); }
      } }, 'ذخیره')));
  });
}

// =====================================================================================
// Dues (cheques, installments, bills, receivable/payable due dates)
// =====================================================================================
const LEVEL_BADGE = { overdue: ['neg', 'عقب افتاده'], today: ['warn', 'امروز'], soon: ['warn', 'نزدیک'], later: ['', ''] };
const dueWhen = (it) => it.level === 'overdue' ? `${fa(-it.daysLeft)} روز گذشته` : it.level === 'today' ? 'امروز' : it.daysLeft === 1 ? 'فردا' : `${fa(it.daysLeft)} روز دیگر`;

export const duesScreen = {
  id: 'dues', title: 'سررسیدها',
  render(c, ctx) {
    injectCss();
    let tab = 'open';
    c.append(topbar(ctx, 'سررسیدها', { onAdd: () => dueSheet(ctx), addLabel: 'سررسید تازه' }));
    const body = h('div');
    c.append(seg([['open', 'پیش رو'], ['done', 'انجام‌شده']], tab, (v) => { tab = v; draw(); }), h('div', { style: { height: '14px' } }), body);
    const draw = () => { body.replaceChildren(); try { tab === 'open' ? renderDues(body, ctx) : renderDone(body, ctx); } catch (e) { errorBox(body, e); } };
    draw();
  },
};

function dueRow(ctx, it) {
  const { jd, jm } = isoToJalali(it.date);
  const [cls, label] = LEVEL_BADGE[it.level];
  const kindLabel = it.src === 'dues' ? DUE_KINDS[it.kind] : it.kind === 'receivable' ? 'طلب' : 'بدهی';
  const amountText = it.currency === 'IRT' ? compact(it.amount) : money(it.amount, it.currency, ctx.customCurrencies());
  return h('button', { class: 'row', onclick: () => (it.src === 'dues' ? dueActions(ctx, ctx.store.get('dues', it.id)) : ctx.navigate('account/' + it.id)) },
    h('div', { class: 'pl-due-date' }, h('b', { class: 'num' }, fa(jd)), h('span', null, JALALI_MONTHS[jm - 1])),
    h('div', { class: 'main' }, h('div', { class: 't' }, it.title),
      h('div', { class: 's' }, [kindLabel, it.personId && ctx.personName(it.personId), dueWhen(it)].filter(Boolean).join(' · '), ' ', label && h('span', { class: 'badge ' + cls }, label))),
    h('div', { class: 'end' }, h('div', { class: 'amt num sens ' + (it.direction === 'in' ? 'pos' : 'neg') }, (it.direction === 'in' ? '+' : '−') + amountText)));
}

function renderDues(c, ctx) {
  const r = dueReminders(ctx.snap(), ctx.today(), { days: 400 });
  if (!r.items.length) {
    c.append(h('div', { class: 'card empty' },
      h('p', null, 'چک‌ها، اقساط وام، قبض‌ها و هر پرداخت یا دریافتی که تاریخ دارد را این‌جا ثبت کن. سه روز مانده به سررسید در صفحه‌ی خانه یادآوری می‌شود. سررسید طلب‌ها و بدهی‌ها هم خودکار این‌جا می‌آید.'),
      h('button', { class: 'btn primary', onclick: () => dueSheet(ctx) }, 'ثبت اولین سررسید')));
    return;
  }
  const t = r.totals;
  c.append(h('div', { class: 'pl-stats' },
    stat('دریافتی ۳۰ روز آینده', compact(t.in30), null),
    stat('پرداختی ۳۰ روز آینده', compact(t.out30), null),
    (t.overdueIn || t.overdueOut) ? stat('عقب‌افتاده', [t.overdueOut && 'پرداخت ' + compact(t.overdueOut), t.overdueIn && 'دریافت ' + compact(t.overdueIn)].filter(Boolean).join(' · '), null, 'wide') : null));
  const groups = [['نیازمند توجه', r.items.filter((i) => i.level !== 'later')], ['بعدی', r.items.filter((i) => i.level === 'later')]];
  for (const [title, items] of groups) {
    if (!items.length) continue;
    c.append(h('div', { class: 'section-title' }, title));
    c.append(h('div', { class: 'list' }, items.map((it) => dueRow(ctx, it))));
  }
}

function renderDone(c, ctx) {
  const done = ctx.store.list('dues').filter((d) => d.doneAt).sort((a, b) => (b.doneAt > a.doneAt ? 1 : -1)).slice(0, 50);
  if (!done.length) { c.append(h('div', { class: 'card empty' }, 'هنوز سررسیدی انجام نشده.')); return; }
  c.append(h('div', { class: 'list' }, done.map((d) => h('button', { class: 'row', onclick: () => dueActions(ctx, d) },
    h('div', { class: 'ico' }, icon('check')),
    h('div', { class: 'main' }, h('div', { class: 't' }, d.title), h('div', { class: 's' }, DUE_KINDS[d.kind] + ' · سررسید ' + fdate(d.date))),
    h('div', { class: 'end' }, h('div', { class: 'amt num sens faint' }, (d.currency === 'IRT' ? compact(d.amount) : money(d.amount, d.currency, ctx.customCurrencies()))))))));
}

function dueActions(ctx, d) {
  if (!d) return;
  openSheet(d.title, (b, close) => {
    b.append(h('div', { class: 'card flat' },
      h('div', { class: 'kv' }, h('span', { class: 'muted' }, 'نوع'), h('b', null, DUE_KINDS[d.kind] + (d.direction === 'in' ? ' (دریافتی)' : ' (پرداختی)'))),
      h('div', { class: 'kv' }, h('span', { class: 'muted' }, 'مبلغ'), h('b', { class: 'num sens' }, money(d.amount, d.currency, ctx.customCurrencies()))),
      h('div', { class: 'kv' }, h('span', { class: 'muted' }, 'سررسید'), h('b', null, fdate(d.date))),
      d.doneAt && h('div', { class: 'kv' }, h('span', { class: 'muted' }, 'انجام شد'), h('b', null, fdate(d.doneAt.slice(0, 10)))),
      d.note && h('div', { class: 'kv' }, h('span', { class: 'muted' }, 'یادداشت'), h('span', null, d.note))));
    const row = h('div', { class: 'btn-row', style: { marginTop: '14px' } });
    if (!d.doneAt) {
      row.append(h('button', { class: 'btn primary', style: { flex: 2 }, onclick: () => { close(); settleSheet(ctx, d); } }, icon('check'), d.direction === 'in' ? 'دریافت شد' : 'پرداخت شد'));
      row.append(h('button', { class: 'btn', onclick: () => { close(); dueSheet(ctx, d); } }, 'ویرایش'));
    } else {
      row.append(h('button', { class: 'btn', onclick: async () => { await save(ctx, 'dues', { id: d.id, doneAt: null }); close(); toast('برگشت به پیش رو'); } }, 'برگرداندن'));
    }
    row.append(h('button', { class: 'btn danger', onclick: async () => {
      const more = d.groupId && !d.doneAt ? ctx.store.list('dues').filter((x) => x.groupId === d.groupId && !x.doneAt && x.id !== d.id) : [];
      if (!(await confirmSheet('حذف سررسید', more.length ? `این قسط حذف شود؟ ${fa(more.length)} قسط باقی‌مانده‌ی همین وام سر جایشان می‌مانند.` : 'این سررسید حذف شود؟', 'حذف', true))) return;
      await ctx.store.remove('dues', d.id); close(); toast('حذف شد');
    } }, 'حذف'));
    b.append(row);
  });
}

/** Mark a due as done; optionally record the real transaction in one step. */
function settleSheet(ctx, d) {
  const isLiq = (a) => !a.archived && (a.liquid ?? ACCOUNT_KINDS[a.kind]?.liquid);
  const accs = ctx.store.list('accounts').filter((a) => isLiq(a) && a.currency === d.currency);
  const cats = ctx.store.list('categories').filter((c) => c.type === (d.direction === 'in' ? 'income' : 'expense'));
  const s = ctx.settings();
  let record = accs.length > 0;
  let accountId = (accs.find((a) => a.id === (d.accountId || s.lastAccountId)) || accs[0])?.id;
  let categoryId = (cats.find((c) => c.id === (d.direction === 'in' ? s.lastIncomeCategoryId : s.lastCategoryId)) || cats[0])?.id;
  openSheet(d.direction === 'in' ? 'دریافت شد' : 'پرداخت شد', (b, close) => {
    const detail = h('div');
    const draw = () => {
      detail.replaceChildren();
      if (!record) return;
      detail.append(field(d.direction === 'in' ? 'به حساب' : 'از حساب', chips(accs.map((a) => ({ id: a.id, label: a.name })), accountId, (v) => { accountId = v; }, { wrap: true })),
        field('دسته', chips(cats.map((c) => ({ id: c.id, label: c.name })), categoryId, (v) => { categoryId = v; }, { wrap: true })));
    };
    b.append(h('p', { class: 'muted', style: { margin: '0 4px 12px' } }, `${d.title}: ${money(d.amount, d.currency, ctx.customCurrencies())}`));
    if (accs.length) b.append(toggle('ثبت تراکنش در حساب‌ها', record, (v) => { record = v; draw(); }));
    else b.append(h('div', { class: 'hint', style: { margin: '0 4px 10px' } }, 'حساب نقدی با همین ارز نداری؛ فقط علامت «انجام شد» می‌خورد.'));
    b.append(detail); draw();
    b.append(h('div', { class: 'btn-row', style: { marginTop: '16px' } },
      h('button', { class: 'btn primary block', onclick: async () => {
        let txId;
        if (record) {
          if (d.direction === 'out' && !categoryId) { toast('دسته را انتخاب کن'); return; }
          const tx = await save(ctx, 'transactions', { type: d.direction === 'in' ? 'income' : 'expense', status: 'posted', date: ctx.today(), accountId, amount: d.amount,
            categoryId: categoryId || undefined, personId: d.personId || undefined, note: d.title });
          if (!tx) return; txId = tx.id;
        }
        if (await save(ctx, 'dues', { id: d.id, doneAt: new Date().toISOString(), ...(txId ? { txId } : {}) })) { close(); toast(record ? 'ثبت شد و از فهرست رفت' : 'انجام شد'); }
      } }, 'تأیید')));
  });
}

function dueSheet(ctx, existing) {
  let kind = existing?.kind || 'cheque';
  let direction = existing?.direction || 'out';
  const people = ctx.store.list('people');
  let personId = existing?.personId || '';
  openSheet(existing ? 'ویرایش سررسید' : 'سررسید تازه', (b, close) => {
    const title = textInput(existing ? existing.title.replace(/ \(قسط \d+ از \d+\)$/, '') : '', 'مثلاً: چک اجاره، قسط وام خودرو');
    const amt = amountInput(existing ? existing.amount / 10 ** currencyOf(existing.currency, ctx.customCurrencies()).scale : '', 'مبلغ به تومان');
    const dateIn = jalaliDate(existing?.date || ctx.today());
    const countIn = h('input', { class: 'input num', inputmode: 'numeric', placeholder: '۱', value: '' });
    const countWrap = h('div', null, field('تعداد اقساط ماهانه', countIn, 'اگر بیشتر از ۱ باشد، از همین تاریخ هر ماه یک قسط ساخته می‌شود.'));
    const note = textInput(existing?.note || '', 'اختیاری: شماره‌ی چک، بانک...');
    const sync = () => countWrap.classList.toggle('hidden', !!existing || kind !== 'installment');
    b.append(
      field('نوع', seg(Object.entries(DUE_KINDS), kind, (v) => { kind = v; sync(); })),
      field('جهت', seg([['out', 'پرداختی (من می‌دهم)'], ['in', 'دریافتی (به من می‌دهند)']], direction, (v) => { direction = v; })),
      field('عنوان', title), field('مبلغ (تومان)', amt), field('تاریخ سررسید', dateIn), countWrap);
    if (people.length) b.append(field('شخص (اختیاری)', chips([{ id: '', label: 'هیچ‌کس' }, ...people.map((p) => ({ id: p.id, label: p.name }))], personId, (v) => { personId = v; }, { wrap: true })));
    b.append(field('یادداشت', note));
    sync();
    b.append(h('div', { class: 'btn-row', style: { marginTop: '16px' } },
      h('button', { class: 'btn primary block', onclick: async () => {
        const currency = existing?.currency || 'IRT';
        const amount = amt.units(currencyOf(currency, ctx.customCurrencies()).scale);
        if (!(amount > 0)) { toast('مبلغ را وارد کن'); return; }
        const t = title.value.trim() || DUE_KINDS[kind];
        const base = { kind, direction, amount, currency, date: dateIn.value(), personId: personId || undefined, note: note.value.trim() || undefined };
        if (existing) {
          const keepSuffix = existing.seq ? ` (قسط ${existing.seq} از ${existing.of})` : '';
          if (await save(ctx, 'dues', { id: existing.id, ...base, title: t + keepSuffix })) { close(); toast('ذخیره شد'); }
          return;
        }
        const n = Number(String(countIn.value).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))) || 1;
        const items = kind === 'installment' ? installmentSeries({ ...base, title: t }, n) : [{ ...base, title: t }];
        for (const it of items) if (!(await save(ctx, 'dues', it))) return;
        close(); toast(items.length > 1 ? `${fa(items.length)} قسط ثبت شد` : 'ثبت شد');
      } }, 'ذخیره')));
  });
}

// =====================================================================================
// Annual report
// =====================================================================================
export const annualScreen = {
  id: 'annual', title: 'گزارش سالانه',
  render(c, ctx) {
    injectCss();
    const today = ctx.today();
    const years = yearsWithData(ctx.snap(), today);
    let year = Number(ctx.query?.y) || years[0];
    c.append(topbar(ctx, 'گزارش سالانه', { backTo: 'report' }));
    const body = h('div'); c.append(body);
    let cleanups = [];
    const draw = () => {
      cleanups.forEach((f) => f()); cleanups = [];
      body.replaceChildren();
      try { renderAnnual(body, ctx, year, years, (y) => { year = y; draw(); }, cleanups); } catch (e) { errorBox(body, e); }
    };
    draw();
    return () => cleanups.forEach((f) => f());
  },
};

function renderAnnual(c, ctx, year, years, setYear, cleanups) {
  const r = annualReport(ctx.snap(), year, ctx.today());
  const i = years.indexOf(year);
  c.append(h('div', { class: 'pl-nav' },
    h('button', { class: 'icon-btn', 'aria-label': 'سال قبل', disabled: i >= years.length - 1, onclick: () => i < years.length - 1 && setYear(years[i + 1]) }, h('span', { style: { transform: 'scaleX(-1)', display: 'inline-flex' } }, icon('back'))),
    h('b', null, 'سال ' + toFaDigits(year) + (r.partial ? ' (تا امروز)' : '')),
    h('button', { class: 'icon-btn', 'aria-label': 'سال بعد', disabled: i <= 0, onclick: () => i > 0 && setYear(years[i - 1]) }, icon('back'))));

  const nw = r.netWorth;
  c.append(h('section', { class: 'pl-hero' },
    h('div', { class: 'label' }, 'رشد خالص دارایی در این سال'),
    h('div', { class: 'big num sens' }, signedCompact(nw.change), h('small', null, 'تومان')),
    h('div', { class: 'row2' },
      h('span', null, 'اول سال', h('b', { class: 'num sens' }, compact(nw.start))),
      h('span', null, r.partial ? 'امروز' : 'پایان سال', h('b', { class: 'num sens' }, compact(nw.end))),
      nw.changePct != null && h('span', null, 'رشد', h('b', { class: 'num' }, pct(nw.changePct)))),
    nw.usdEnd != null && h('div', { class: 'row2' },
      h('span', null, 'به دلار', h('b', { class: 'num sens' }, (nw.usdStart != null ? fmtUsd(nw.usdStart) + ' ← ' : '') + fmtUsd(nw.usdEnd))),
      nw.usdChangePct != null && h('span', null, 'رشد دلاری', h('b', { class: 'num' }, pct(nw.usdChangePct))))));

  c.append(h('div', { class: 'pl-stats' },
    stat('درآمد و برداشت', compact(r.incomeToman)),
    stat('خرج', compact(r.expenseToman)),
    stat('پس‌انداز', signedCompact(r.net)),
    stat('نرخ پس‌انداز', r.savingsRate == null ? '—' : pctInt(r.savingsRate))));
  if (r.missingCurrencies.length) c.append(h('div', { class: 'alert' }, icon('warn'), h('div', { class: 'main' }, 'برای ' + r.missingCurrencies.join('، ') + ' نرخ ثبت نشده؛ این تراکنش‌ها در جمع نیامده‌اند.')));

  const mName = (k) => JALALI_MONTHS[+k.split('-')[1] - 1];
  if (r.months.some((m) => m.incomeToman || m.expenseToman)) {
    c.append(h('div', { class: 'section-title' }, 'درآمد و خرج هر ماه'));
    const box = h('div', { class: 'sens' });
    c.append(h('div', { class: 'card' }, box, h('div', { class: 'pl-legend' }, h('span', null, h('i', { style: { background: 'var(--pos)' } }), 'درآمد'), h('span', null, h('i', { style: { background: 'var(--neg)' } }), 'خرج'))));
    cleanups.push(barChart(box, r.months.map((m) => ({ label: mName(m.monthKey).slice(0, 3), values: [m.incomeToman, m.expenseToman] })), {
      series: [{ name: 'درآمد', color: 'var(--pos)' }, { name: 'خرج', color: 'var(--neg)' }], height: 170, format: compactFa }));
  }
  if (r.months.length > 1) {
    c.append(h('div', { class: 'section-title' }, 'خالص دارایی پایان هر ماه'));
    const box = h('div', { class: 'sens' }); c.append(h('div', { class: 'card' }, box));
    cleanups.push(lineChart(box, r.months.map((m) => ({ label: mName(m.monthKey).slice(0, 3), value: m.netWorth })), { height: 130, color: 'var(--accent)', format: compactFa }));
  }
  const listBlock = (title, rows, max = 8) => {
    if (!rows.length) return;
    c.append(h('div', { class: 'section-title' }, title));
    c.append(h('div', { class: 'card flat' }, rows.slice(0, max).map((x) => h('div', { style: { marginBottom: '10px' } },
      h('div', { class: 'kv' }, h('span', null, x.name), h('b', { class: 'num sens' }, compact(x.toman), h('span', { class: 'faint', style: { fontWeight: 500, marginInlineStart: '6px' } }, pctInt(x.share)))),
      bar(x.share)))));
  };
  listBlock('برداشت و درآمد از هر منبع', r.bySource);
  listBlock('خرج بر اساس دسته', r.byCategory);

  const brk = Object.entries(r.brokerage?.currencies || {});
  if (brk.length) {
    c.append(h('div', { class: 'section-title' }, 'درآمد کمیسیون (واسطه‌گری)'));
    c.append(h('div', { class: 'card flat' }, brk.map(([cur, v]) => h('div', { style: { marginBottom: '8px' } },
      h('div', { class: 'kv' }, h('span', null, 'دریافت‌شده در این بازه'), h('b', { class: 'num sens' }, money(v.received, cur, ctx.customCurrencies()))),
      v.outstanding > 0 && h('div', { class: 'kv' }, h('span', { class: 'muted' }, 'هنوز نیامده'), h('b', { class: 'num sens' }, money(v.outstanding, cur, ctx.customCurrencies())))))));
  }
  if (r.dealProfit?.length) {
    c.append(h('div', { class: 'section-title' }, 'سود فایل‌های فروخته‌شده (سهم من)'));
    c.append(h('div', { class: 'list' }, r.dealProfit.map((x) => h('button', { class: 'row', onclick: () => ctx.navigate('estate/' + x.projectId) },
      h('div', { class: 'ico gold' }, icon('property')),
      h('div', { class: 'main' }, h('div', { class: 't' }, x.name), h('div', { class: 's' }, [x.days != null && `${x.days} روز نگهداری`, x.annualized != null && 'بازده سالانه ' + pct(x.annualized)].filter(Boolean).join(' · '))),
      h('div', { class: 'end' }, h('div', { class: 'amt num sens ' + (x.profit < 0 ? 'neg' : 'pos') }, signedCompact(x.profit)))))));
  }
  if (r.realEstate.length) {
    c.append(h('div', { class: 'section-title' }, 'بازده املاک (سهم من)'));
    c.append(h('div', { class: 'list' }, r.realEstate.map((x) => h('button', { class: 'row', onclick: () => ctx.navigate('estate/' + x.projectId) },
      h('div', { class: 'ico gold' }, icon('property')),
      h('div', { class: 'main' }, h('div', { class: 't' }, x.name),
        h('div', { class: 's sens' }, [x.contributed && 'آورده ' + compact(x.contributed), x.received && 'برداشت ' + compact(x.received), 'ارزش سهم ' + compact(x.endEquity)].filter(Boolean).join(' · '))),
      h('div', { class: 'end' }, h('div', { class: 'amt num sens ' + (x.gain < 0 ? 'neg' : 'pos') }, signedCompact(x.gain)),
        x.returnPct != null && h('div', { class: 'amt2 num' }, pct(x.returnPct)))))));
    c.append(h('p', { class: 'pl-hint' }, 'بازده = تغییر ارزش سهم من منهای آورده‌ی امسال، به‌اضافه‌ی برداشت امسال.'));
  }
}

// =====================================================================================
// Home: alerts + shortcut tiles
// =====================================================================================
/** Alerts for the top of the home screen: urgent dues and budgets near/over their cap. */
export function planAlerts(ctx) {
  injectCss();
  const out = [];
  try {
    const today = ctx.today(); const snap = ctx.snap();
    const r = dueReminders(snap, today, { days: 3 });
    const urgent = r.urgent;
    if (urgent.length) {
      const over = urgent.filter((i) => i.level === 'overdue').length;
      const first = urgent[0];
      out.push(h('button', { class: 'alert', onclick: () => ctx.navigate('dues') }, icon('calendar'),
        h('div', { class: 'main' }, h('b', null, over ? `${fa(over)} سررسید عقب افتاده` : `${fa(urgent.length)} سررسید تا ۳ روز آینده`),
          `${first.title}: ${dueWhen(first)}` + (urgent.length > 1 ? ` و ${fa(urgent.length - 1)} مورد دیگر` : '')), icon('chevron')));
    }
    const b = budgetStatus(snap, monthKeyOf(today), today);
    const bad = b.alerts;
    if (bad.length) {
      const w = bad[0];
      out.push(h('button', { class: 'alert', onclick: () => ctx.navigate('budget') }, icon('warn'),
        h('div', { class: 'main' }, h('b', null, w.level === 'over' ? `بودجه‌ی ${w.name} رد شد` : w.level === 'near' ? `${pctInt(w.ratio)} بودجه‌ی ${w.name} خرج شده` : `${w.name}: با این سرعت از بودجه رد می‌شوی`),
          bad.length > 1 ? `${fa(bad.length - 1)} دسته‌ی دیگر هم نزدیک سقف است.` : (w.level === 'over' ? `${compact(-w.remaining)} بیشتر از سقف` : `مانده ${compact(w.remaining)}`)), icon('chevron')));
    }
  } catch (e) { console.warn('plan alerts', e); }
  return out;
}

/** Shortcut tiles under the net-worth card; the first goal's progress is shown on its tile. */
export function planTiles(ctx) {
  injectCss();
  let dueCount = 0, goalTxt = null;
  try {
    const snap = ctx.snap(), today = ctx.today();
    dueCount = dueReminders(snap, today, { days: 3 }).urgent.length;
    const g = (snap.goals || []).find((x) => !x.archived);
    if (g) { const p = goalProgress(snap, g, today, { months: 1 }); if (p.ratio != null) goalTxt = pctInt(p.ratio); }
  } catch (e) { console.warn('plan tiles', e); }
  const tile = (to, ic, label, badge) => h('button', { class: 'pl-tile', onclick: () => ctx.navigate(to) }, icon(ic), h('span', null, label), badge);
  return h('div', { class: 'pl-tiles' },
    tile('budget', 'chart', 'بودجه'),
    tile('goals', 'investment', goalTxt ? 'هدف ' + goalTxt : 'اهداف'),
    tile('dues', 'calendar', 'سررسیدها', dueCount ? h('span', { class: 'dot num' }, fa(dueCount)) : null),
    tile('annual', 'list', 'سالانه'));
}

export const PLAN_SCREENS = { budget: budgetScreen, goals: goalsScreen, dues: duesScreen, annual: annualScreen };
