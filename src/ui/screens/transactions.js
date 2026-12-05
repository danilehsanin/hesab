import { h } from '../dom.js';
import { icon } from '../icons.js';
import { relDay, compact } from '../fmt.js';
import { txRow } from '../components/rows.js';
import { chips } from '../components/forms.js';
import { monthKeyOf, monthRange, addMonths, formatMonthKey } from '../../core/jalali.js';

let state = { month: null, filter: 'all' };
export const txScreen = {
  id: 'tx', title: 'تراکنش‌ها',
  render(c, ctx) {
    const today = ctx.today();
    state.month ||= monthKeyOf(today);
    const body = h('div');
    const title = h('b');
    const nav = h('div', { class: 'month-nav' },
      h('button', { class: 'icon-btn', 'aria-label': 'ماه قبل', onclick: () => { state.month = addMonths(state.month, -1); paint(); } }, icon('back', 'flip')),
      title,
      h('button', { class: 'icon-btn back-btn', 'aria-label': 'ماه بعد', onclick: () => { state.month = addMonths(state.month, 1); paint(); } }, icon('back')));
    nav.firstChild.querySelector('svg').style.transform = 'none';
    nav.firstChild.querySelector('svg').innerHTML = '<path d="M9 5l7 7-7 7"/>';
    nav.lastChild.querySelector('svg').innerHTML = '<path d="M15 5l-7 7 7 7"/>'; nav.lastChild.querySelector('svg').style.transform = 'none';
    const filt = chips([{ id: 'all', label: 'همه' }, { id: 'expense', label: 'خرج' }, { id: 'income', label: 'درآمد' }, { id: 'transfer', label: 'انتقال' }, { id: 'planned', label: 'برنامه‌ریزی‌شده' }],
      state.filter, (v) => { state.filter = v; paint(); });
    c.append(h('div', { class: 'topbar' }, h('button', { class: 'icon-btn back-btn', 'aria-label': 'بازگشت', onclick: () => ctx.back('home') }, icon('back')), h('h1', { style: { flex: 1 } }, 'تراکنش‌ها')),
      nav, h('div', { class: 'filters' }, filt), body);
    function paint() {
      title.textContent = formatMonthKey(state.month);
      const { start, end } = monthRange(state.month);
      let txs = ctx.store.list('transactions').filter((t) => t.date >= start && t.date <= end);
      if (state.filter === 'planned') txs = txs.filter((t) => t.status === 'planned');
      else if (state.filter !== 'all') txs = txs.filter((t) => t.type === state.filter);
      txs.sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''));
      body.replaceChildren();
      if (!txs.length) { body.append(h('div', { class: 'card empty' }, 'در این ماه چیزی نیست.')); return; }
      const byDay = new Map(); for (const t of txs) { if (!byDay.has(t.date)) byDay.set(t.date, []); byDay.get(t.date).push(t); }
      for (const [d, list] of byDay) {
        const exp = list.filter((t) => t.type === 'expense' && t.status === 'posted' && ctx.account(t.accountId)?.currency === 'IRT').reduce((s, t) => s + t.amount, 0);
        body.append(h('div', { class: 'group-h' }, h('span', null, relDay(d, today)), exp ? h('span', { class: 'num sens' }, 'خرج ' + compact(exp)) : null),
          h('div', { class: 'list' }, list.map((t) => txRow(ctx, t))));
      }
    }
    paint();
  },
};
