import { h } from '../dom.js';
import { icon } from '../icons.js';
import { compact, money, relDay, fa, date as fdate } from '../fmt.js';
import { txRow } from '../components/rows.js';
import { confirmSheet, toast } from '../components/sheet.js';

export const planScreen = {
  id: 'plan', title: 'برنامه‌ی ورود و خروج پول',
  render(c, ctx) {
    const today = ctx.today(); const snap = ctx.snap(); const custom = ctx.customCurrencies();
    const fc90 = ctx.ledger.forecast(snap, today, 90);
    c.append(h('div', { class: 'topbar' }, h('button', { class: 'icon-btn back-btn', 'aria-label': 'بازگشت', onclick: () => ctx.back('home') }, icon('back')),
      h('h1', { style: { flex: 1, fontSize: '22px' } }, 'ورود و خروج آینده'),
      h('button', { class: 'icon-btn', 'aria-label': 'افزودن', onclick: () => ctx.navigate('add?planned=1') }, icon('plus'))));
    const inSum = fc90.items.filter((i) => i.sign > 0).reduce((s, i) => s + i.toman, 0);
    const outSum = fc90.items.filter((i) => i.sign < 0).reduce((s, i) => s + i.toman, 0);
    c.append(h('div', { class: 'card' }, h('div', { class: 'label' }, 'نقد پیش‌بینی‌شده تا ۹۰ روز'),
      h('div', { class: 'bigval num sens' + (fc90.projectedLiquid < 0 ? ' neg' : '') }, compact(fc90.projectedLiquid), h('small', { class: 'muted', style: { fontSize: '14px', marginInlineStart: '6px' } }, 'تومان')),
      h('div', { class: 'split' }, h('div', null, h('span', { class: 'label' }, 'ورودی‌ها'), h('b', { class: 'num sens pos' }, '+' + compact(inSum))),
        h('div', null, h('span', { class: 'label' }, 'خروجی‌ها'), h('b', { class: 'num sens neg' }, '−' + compact(outSum))))));
    const planned = ctx.store.list('transactions').filter((t) => t.status === 'planned').sort((a, b) => a.date.localeCompare(b.date));
    c.append(h('div', { class: 'section-title' }, 'برنامه‌ریزی‌شده'));
    c.append(planned.length ? h('div', { class: 'list' }, planned.map((t) => txRow(ctx, t, { showDate: true })))
      : h('div', { class: 'card empty' }, h('p', null, 'مثلاً اجاره‌ای که ۱۰ام می‌گیری یا قسطی که ۲۰ام می‌دهی.'), h('button', { class: 'btn sm', onclick: () => ctx.navigate('add?planned=1') }, '+ افزودن')));
    const rules = ctx.store.list('recurring');
    c.append(h('div', { class: 'section-title' }, 'تکرار ماهانه'));
    c.append(rules.length ? h('div', { class: 'list' }, rules.map((r) => {
      const t = r.template || {}; const a = ctx.account(t.accountId);
      const label = t.note || ctx.categoryName(t.categoryId) || ctx.sourceName(t.sourceId) || (t.type === 'income' ? 'درآمد' : 'خرج');
      return h('button', { class: 'row', onclick: async () => {
        if (await confirmSheet('توقف تکرار', `تکرار ماهانه‌ی «${label}» متوقف شود؟ تراکنش‌های قبلی می‌مانند.`, 'توقف', true)) { await ctx.store.remove('recurring', r.id); toast('متوقف شد'); }
      } }, h('div', { class: 'ico ' + (t.type === 'income' ? 'inc' : 'exp') }, icon('repeat')),
        h('div', { class: 'main' }, h('div', { class: 't' }, label), h('div', { class: 's' }, `هر ماه روز ${fa(r.dayOfMonth)} · ${a?.name || ''} · ${r.mode === 'auto' ? 'خودکار' : 'با تأیید'}`)),
        h('div', { class: 'end' }, h('div', { class: 'amt num sens ' + (t.type === 'income' ? 'pos' : '') }, (t.type === 'income' ? '+' : '−') + money(t.amount, a?.currency, custom))));
    })) : h('div', { class: 'card empty' }, 'در صفحه‌ی ثبت، گزینه‌ی «ماهانه» را بزن تا تراکنش هر ماه تکرار شود.'));
  },
};
