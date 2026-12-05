import { h } from '../dom.js';
import { icon } from '../icons.js';
import { money, relDay, date as fdate, toman, curShort } from '../fmt.js';
import { openSheet, confirmSheet, toast } from './sheet.js';
import { ACCOUNT_KINDS } from '../../core/contracts.js';

export const KIND_ICON = { cash: 'cash', bank: 'bank', fund: 'fund', fx: 'fx', gold: 'gold', crypto: 'crypto', property: 'property', equity: 'equity', investment: 'investment', receivable: 'receivable', payable: 'payable', other: 'other' };
export const accIcon = (a) => h('div', { class: 'ico' + (a?.kind === 'gold' ? ' gold' : '') }, icon(KIND_ICON[a?.kind] || 'other'));

export function txTitle(ctx, t) {
  if (t.type === 'transfer') return `${ctx.accountName(t.accountId)} ← ${ctx.accountName(t.toAccountId)}`;
  return ctx.categoryName(t.categoryId) || ctx.sourceName(t.sourceId) || (t.type === 'income' ? 'درآمد' : 'خرج');
}
export function txRow(ctx, t, { showDate = false } = {}) {
  const a = ctx.account(t.accountId);
  const cls = t.type === 'income' ? 'inc' : t.type === 'expense' ? 'exp' : '';
  const sign = t.type === 'income' ? '+' : t.type === 'expense' ? '−' : '';
  const subParts = [];
  if (t.type !== 'transfer') subParts.push(a?.name || '');
  if (t.sourceId && t.type === 'income' && ctx.categoryName(t.categoryId)) subParts.push(ctx.sourceName(t.sourceId));
  if (t.note) subParts.push(t.note);
  if (showDate) subParts.unshift(relDay(t.date));
  return h('button', { class: 'row', onclick: () => txSheet(ctx, t) },
    h('div', { class: 'ico ' + cls }, icon(t.type === 'income' ? 'arrowIn' : t.type === 'expense' ? 'arrowOut' : 'swap')),
    h('div', { class: 'main' }, h('div', { class: 't' }, txTitle(ctx, t)), h('div', { class: 's' }, subParts.filter(Boolean).join(' · '))),
    h('div', { class: 'end' },
      h('div', { class: 'amt num sens ' + (t.type === 'income' ? 'pos' : '') }, sign + money(t.amount, a?.currency, ctx.customCurrencies())),
      t.status === 'planned' && h('span', { class: 'badge warn' }, 'برنامه')));
}

export function txSheet(ctx, t) {
  const a = ctx.account(t.accountId);
  const typeLabel = { income: 'درآمد', expense: 'خرج', transfer: 'انتقال' }[t.type];
  openSheet(txTitle(ctx, t), (b, close) => {
    const kv = (k, v) => v && h('div', { class: 'kv' }, h('span', { class: 'muted' }, k), h('b', { class: 'num' }, v));
    b.append(h('div', { class: 'card flat' },
      kv('نوع', typeLabel + (t.status === 'planned' ? ' (برنامه‌ریزی‌شده)' : '')),
      kv('مبلغ', money(t.amount, a?.currency, ctx.customCurrencies())),
      t.type === 'transfer' && t.toAmount != null && ctx.account(t.toAccountId)?.currency !== a?.currency && kv('مبلغ مقصد', money(t.toAmount, ctx.account(t.toAccountId)?.currency, ctx.customCurrencies())),
      kv('تاریخ', fdate(t.date)),
      kv(t.type === 'transfer' ? 'از' : 'حساب', a?.name),
      t.type === 'transfer' && kv('به', ctx.accountName(t.toAccountId)),
      kv('دسته', ctx.categoryName(t.categoryId)),
      kv('منبع', ctx.sourceName(t.sourceId)),
      kv('شخص', ctx.personName(t.personId)),
      kv('یادداشت', t.note)));
    const acts = h('div', { style: { display: 'grid', gap: '10px' } });
    if (t.status === 'planned') acts.append(h('button', { class: 'btn primary block', onclick: async () => {
      await ctx.store.put('transactions', { ...t, status: 'posted', date: t.date > ctx.today() ? ctx.today() : t.date }); close(); toast('انجام شد و در موجودی اعمال شد');
    } }, icon('check'), 'انجام شد'));
    acts.append(h('div', { class: 'btn-row' },
      h('button', { class: 'btn', onclick: () => { close(); ctx.navigate('edit/' + t.id); } }, 'ویرایش'),
      h('button', { class: 'btn danger', onclick: async () => {
        if (!(await confirmSheet('حذف تراکنش', 'این تراکنش برای همیشه حذف شود؟', 'حذف', true))) return;
        const copy = { ...t }; await ctx.store.remove('transactions', t.id); close();
        toast('حذف شد', { label: 'برگردان', fn: () => ctx.store.put('transactions', copy) });
      } }, 'حذف')));
    b.append(acts);
  });
}

export function accountRow(ctx, a, date = ctx.today()) {
  const snap = ctx.snap();
  const units = ctx.ledger.accountBalance(snap, a.id, date);
  const v = ctx.ledger.accountValueToman(snap, a.id, date);
  const foreign = a.currency !== 'IRT';
  const sub = [ACCOUNT_KINDS[a.kind]?.label];
  if (a.personId) sub.push(ctx.personName(a.personId));
  return h('button', { class: 'row', onclick: () => ctx.navigate('account/' + a.id) },
    accIcon(a),
    h('div', { class: 'main' }, h('div', { class: 't' }, a.name), h('div', { class: 's' }, sub.filter(Boolean).join(' · '))),
    h('div', { class: 'end' },
      h('div', { class: 'amt num sens' + (units < 0 ? ' neg' : '') }, foreign ? money(units, a.currency, ctx.customCurrencies()) : toman(units)),
      foreign && (v.rateStatus === 'missing'
        ? h('span', { class: 'badge warn' }, 'نرخ ندارد')
        : h('div', { class: 'amt2 num sens' }, '≈ ' + toman(v.toman) + ' ت' + (v.rateStatus === 'estimated' ? ' *' : '')))));
}
export { curShort };
