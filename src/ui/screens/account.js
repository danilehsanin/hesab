import { h } from '../dom.js';
import { icon } from '../icons.js';
import { toman, money, compact, date as fdate, relDay, dueText, curShort } from '../fmt.js';
import { txRow, accIcon } from '../components/rows.js';
import { openSheet, toast, confirmSheet } from '../components/sheet.js';
import { field, textInput, amountInput, toggle, jalaliDate, select } from '../components/forms.js';
import { BANK_LIST } from '../../core/banks.js';
import { ACCOUNT_KINDS } from '../../core/contracts.js';
import { currencyOf } from '../../core/money.js';
import { rateSheet } from './accounts.js';
import { settleSheet } from './debts.js';
import { restoreArchived } from '../../core/restore.js';

export const accountScreen = {
  id: 'account', title: 'حساب',
  render(c, ctx) {
    const a = ctx.store.get('accounts', ctx.param);
    const back = h('button', { class: 'icon-btn back-btn', 'aria-label': 'بازگشت', onclick: () => ctx.back(a && ['receivable', 'payable'].includes(a.kind) ? 'debts' : 'accounts') }, icon('back'));
    if (!a) { c.append(h('div', { class: 'topbar' }, back), h('div', { class: 'card empty' }, 'این حساب پیدا نشد.')); return; }
    const today = ctx.today(); const snap = ctx.snap(); const custom = ctx.customCurrencies();
    const units = ctx.ledger.accountBalance(snap, a.id, today);
    const v = ctx.ledger.accountValueToman(snap, a.id, today);
    const isDebt = a.kind === 'receivable' || a.kind === 'payable';
    const liquid = a.liquid ?? ACCOUNT_KINDS[a.kind]?.liquid;
    c.append(h('div', { class: 'topbar' }, back,
      h('button', { class: 'icon-btn', 'aria-label': 'ویرایش', onclick: () => editSheet(ctx, a) }, icon('note'))));
    c.append(h('div', { class: 'card' },
      h('div', { style: { display: 'flex', gap: '12px', alignItems: 'center', marginBottom: '12px' } }, h('div', { class: 'row', style: { padding: 0, minHeight: 0, width: 'auto' } }, accIcon(a)),
        h('div', null, h('div', { style: { fontWeight: 800, fontSize: '19px' } }, a.name),
          h('div', { class: 'faint', style: { fontSize: '13px' } }, [ACCOUNT_KINDS[a.kind]?.label, a.personId && ctx.personName(a.personId), liquid && 'نقد در دسترس', a.archived && 'آرشیو'].filter(Boolean).join(' · ')))),
      h('div', { class: 'label' }, isDebt ? (a.kind === 'payable' ? 'بدهی باقی‌مانده' : 'طلب باقی‌مانده') : 'موجودی'),
      h('div', { class: 'bigval num sens' + (units < 0 ? ' neg' : '') }, money(isDebt ? Math.abs(units) : units, a.currency, custom)),
      a.currency !== 'IRT' && h('div', { class: 'muted num sens' }, v.rateStatus === 'missing' ? 'نرخ ثبت نشده' : '≈ ' + toman(v.toman) + ' تومان' + (v.rateStatus === 'estimated' ? ' (تخمینی)' : '')),
      isDebt && a.dueDate && h('div', { style: { marginTop: '8px' } }, h('span', { class: 'badge ' + (a.dueDate < today && units ? 'neg' : 'warn') }, 'سررسید ' + fdate(a.dueDate) + ' · ' + dueText(a.dueDate, today)))));

    const acts = h('div', { class: 'btn-row', style: { marginBottom: '14px', flexWrap: 'wrap' } });
    if (isDebt) acts.append(h('button', { class: 'btn primary', disabled: !units, onclick: () => settleSheet(ctx, a) }, icon('check'), 'تسویه'));
    else {
      acts.append(h('button', { class: 'btn dark', onclick: () => ctx.navigate('add?account=' + a.id) }, icon('plus'), 'تراکنش'));
      acts.append(h('button', { class: 'btn', onclick: () => valuationSheet(ctx, a, units) }, 'ثبت ارزش امروز'));
    }
    c.append(acts);
    if (a.currency !== 'IRT') c.append(h('button', { class: 'alert info', onclick: () => rateSheet(ctx, a.currency) }, icon('fx'), h('div', { class: 'main' }, h('b', null, 'نرخ ' + curShort(a.currency, custom)), 'برای به‌روز کردن نرخ بزن'), icon('chevron')));

    // history = tx + valuations
    const txs = ctx.store.list('transactions').filter((t) => t.accountId === a.id || t.toAccountId === a.id);
    const vals = ctx.store.list('valuations').filter((x) => x.accountId === a.id);
    const items = [...txs.map((t) => ({ d: t.date, c: t.createdAt, t })), ...vals.map((x) => ({ d: x.date, c: x.createdAt, v: x }))]
      .sort((p, q) => q.d.localeCompare(p.d) || (q.c || '').localeCompare(p.c || ''));
    c.append(h('div', { class: 'section-title' }, 'سابقه'));
    c.append(items.length ? h('div', { class: 'list' }, items.slice(0, 80).map((it) => it.t ? txRow(ctx, it.t, { showDate: true }) :
      h('button', { class: 'row', onclick: () => valuationActions(ctx, a, it.v) }, h('div', { class: 'ico' }, icon('check')),
        h('div', { class: 'main' }, h('div', { class: 't' }, 'ثبت ارزش / موجودی'), h('div', { class: 's' }, relDay(it.v.date) + (it.v.note ? ' · ' + it.v.note : ''))),
        h('div', { class: 'end' }, h('div', { class: 'amt num sens' }, money(it.v.amount, a.currency, custom))))))
      : h('div', { class: 'card empty' }, 'سابقه‌ای نیست.'));
  },
};

function valuationSheet(ctx, a, current) {
  const custom = ctx.customCurrencies(); const scale = currencyOf(a.currency, custom).scale;
  openSheet('ثبت ارزش امروز', (b, close) => {
    const inp = amountInput(current / 10 ** scale, '۰');
    const jd = jalaliDate(ctx.today());
    const note = textInput('', 'اختیاری');
    b.append(h('p', { class: 'muted', style: { margin: '0 4px 14px', fontSize: '14px' } }, 'ارزش یا موجودی واقعی این حساب را بنویس. از این تاریخ به بعد، همین عدد مبنا می‌شود.'),
      field('ارزش (' + curShort(a.currency, custom) + ')', inp), field('تاریخ', jd), field('یادداشت', note),
      h('button', { class: 'btn primary block', onclick: async () => {
        const u = inp.units(scale); if (isNaN(u)) { toast('عدد درست نیست'); return; }
        try { await ctx.store.put('valuations', { accountId: a.id, date: jd.value(), amount: a.kind === 'payable' ? -Math.abs(u) : u, ...(note.value.trim() ? { note: note.value.trim() } : {}) }); close(); toast('ثبت شد'); } catch (e) { toast(e.message); }
      } }, 'ثبت'));
  });
}
async function valuationActions(ctx, a, v) {
  if (await confirmSheet('حذف این ارزش‌گذاری؟', 'موجودی حساب از روی ارزش‌گذاری قبلی و تراکنش‌ها دوباره حساب می‌شود.', 'حذف', true)) {
    await ctx.store.remove('valuations', v.id); toast('حذف شد');
  }
}
function editSheet(ctx, a) {
  openSheet('ویرایش حساب', (b, close) => {
    const name = textInput(a.name);
    let liquid = a.liquid ?? ACCOUNT_KINDS[a.kind]?.liquid;
    const isDebt = a.kind === 'receivable' || a.kind === 'payable';
    const jd = isDebt ? jalaliDate(a.dueDate || ctx.today()) : null;
    let bank = a.bank || '';
    const bankSel = select([['', '— بدون بانک مشخص —'], ...BANK_LIST], bank);
    b.append(field('نام', name));
    if (a.kind === 'bank') b.append(field('کدام بانک؟', bankSel));
    if (isDebt) b.append(field('سررسید', jd));
    else b.append(toggle('جزو نقد در دسترس', liquid, (x) => { liquid = x; }));
    b.append(h('div', { style: { height: '10px' } }),
      h('button', { class: 'btn primary block', onclick: async () => {
        const patch = { ...a, name: name.value.trim() || a.name };
        if (a.kind === 'bank') patch.bank = bankSel.value || undefined;
        if (isDebt) patch.dueDate = jd.value(); else patch.liquid = liquid;
        try { await ctx.store.put('accounts', patch); close(); toast('ذخیره شد'); } catch (e) { toast(e.message); }
      } }, 'ذخیره'),
      h('div', { style: { height: '10px' } }),
      h('button', { class: 'btn danger block', onclick: async () => {
        await deleteAccount(ctx, a, () => { close(); ctx.navigate(isDebt ? 'debts' : 'accounts', { replace: true }); });
      } }, 'حذف'));
  });
}

/** Delete (soft) with confirm and an immediate undo; history is kept and the item can be restored from Settings. */
export async function deleteAccount(ctx, a, after) {
  if (!(await confirmSheet('حذف «' + a.name + '»', 'از فهرست‌ها و جمع‌ها کنار می‌رود. بلافاصله بعدش می‌توانی «بازگردانی» بزنی و بعداً هم از تنظیمات › حذف‌شده‌ها. ادامه؟', 'حذف', true))) return;
  await ctx.store.remove('accounts', a.id); after?.();
  toast('حذف شد', { label: 'بازگردانی', fn: () => restoreArchived(ctx.store, 'accounts', a.id) });
}
