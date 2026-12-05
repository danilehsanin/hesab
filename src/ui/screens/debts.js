import { h } from '../dom.js';
import { icon } from '../icons.js';
import { compact, money, dueText, date as fdate, fa } from '../fmt.js';
import { accIcon } from '../components/rows.js';
import { openSheet, toast } from '../components/sheet.js';
import { seg, chips, field, textInput, amountInput, select, jalaliDate } from '../components/forms.js';
import { ACCOUNT_KINDS } from '../../core/contracts.js';
import { currencyOf, CURRENCIES } from '../../core/money.js';
import { addDays } from '../../core/jalali.js';

const isLiq = (a) => (a.liquid ?? ACCOUNT_KINDS[a.kind]?.liquid) && !a.archived;

export const debtsScreen = {
  id: 'debts', title: 'طلب و بدهی',
  render(c, ctx) {
    const today = ctx.today(); const snap = ctx.snap(); const custom = ctx.customCurrencies();
    const debts = ctx.store.list('accounts').filter((a) => a.kind === 'receivable' || a.kind === 'payable')
      .map((a) => ({ a, units: ctx.ledger.accountBalance(snap, a.id, today), v: ctx.ledger.accountValueToman(snap, a.id, today) }));
    const open = debts.filter((d) => d.units !== 0).sort((x, y) => (x.a.dueDate || '9999').localeCompare(y.a.dueDate || '9999'));
    const closed = debts.filter((d) => d.units === 0);
    const recv = open.filter((d) => d.a.kind === 'receivable').reduce((s, d) => s + d.v.toman, 0);
    const pay = open.filter((d) => d.a.kind === 'payable').reduce((s, d) => s + Math.abs(d.v.toman), 0);

    c.append(h('div', { class: 'topbar' }, h('h1', null, 'طلب و بدهی'),
      h('button', { class: 'icon-btn', 'aria-label': 'مورد جدید', onclick: () => newDebtSheet(ctx) }, icon('plus'))));
    c.append(h('div', { class: 'debt-sum' },
      h('div', { class: 'card' }, h('div', { class: 'label' }, 'طلب‌های من'), h('div', { class: 'v num sens pos' }, compact(recv)), h('div', { class: 'faint', style: { fontSize: '12px' } }, 'تومان')),
      h('div', { class: 'card' }, h('div', { class: 'label' }, 'بدهی‌های من'), h('div', { class: 'v num sens neg' }, compact(pay)), h('div', { class: 'faint', style: { fontSize: '12px' } }, 'تومان'))));
    if (!open.length) c.append(h('div', { class: 'card empty' }, h('p', null, 'طلب یا بدهی بازی نداری.'),
      h('div', { class: 'btn-row' }, h('button', { class: 'btn sm', onclick: () => newDebtSheet(ctx, 'receivable') }, '+ طلب'), h('button', { class: 'btn sm', onclick: () => newDebtSheet(ctx, 'payable') }, '+ بدهی'))));
    else c.append(h('div', { class: 'section-title' }, 'به ترتیب سررسید'), h('div', { class: 'list' }, open.map((d) => debtRow(ctx, d, today, custom))));
    if (closed.length) c.append(h('div', { class: 'section-title' }, h('span', { class: 'muted' }, 'تسویه‌شده')), h('div', { class: 'list' }, closed.map((d) => debtRow(ctx, d, today, custom))));
  },
};

function debtRow(ctx, { a, units }, today, custom) {
  const overdue = a.dueDate && a.dueDate < today && units !== 0;
  return h('button', { class: 'row', onclick: () => ctx.navigate('account/' + a.id) }, accIcon(a),
    h('div', { class: 'main' }, h('div', { class: 't' }, ctx.personName(a.personId) || a.name),
      h('div', { class: 's' }, (a.kind === 'receivable' ? 'طلب' : 'بدهی') + (a.dueDate && units ? ' · ' + dueText(a.dueDate, today) : units ? '' : ' · تسویه شد'))),
    h('div', { class: 'end' }, h('div', { class: 'amt num sens ' + (a.kind === 'receivable' ? 'pos' : 'neg') }, money(Math.abs(units), a.currency, custom)),
      overdue && h('span', { class: 'badge neg' }, 'سررسید گذشته')));
}

export function newDebtSheet(ctx, initial = 'receivable') {
  let kind = initial;
  openSheet('طلب یا بدهی جدید', (b, close) => {
    const S = ctx.store; const custom = ctx.customCurrencies();
    let personId; const people = S.list('people');
    const kindSeg = seg([['receivable', 'طلب دارم (قرض دادم)'], ['payable', 'بدهکارم (قرض گرفتم)']], kind, (v) => { kind = v; paintMove(); });
    const personChips = chips(people.map((p) => ({ id: p.id, label: p.name })), personId, (v) => { personId = v; newName.value = ''; });
    const newName = textInput('', people.length ? 'یا اسم شخص جدید' : 'اسم شخص');
    newName.addEventListener('input', () => { if (newName.value) { personId = undefined; personChips.setItems(people.map((p) => ({ id: p.id, label: p.name })), undefined); } });
    const curSel = select([...Object.values(CURRENCIES), ...custom].map((c) => [c.code, c.name]), 'IRT');
    const amt = amountInput('', '۰');
    const due = jalaliDate(addDays(ctx.today(), 30));
    const moveLbl = h('span');
    const liquidAccs = S.list('accounts').filter(isLiq);
    const moveSel = select([['', 'پول جابه‌جا نشد (قبلاً بوده)'], ...liquidAccs.map((a) => [a.id, a.name])], liquidAccs[0]?.id || '');
    const paintMove = () => { moveLbl.textContent = kind === 'receivable' ? 'پول از کدام حساب رفت؟' : 'پول به کدام حساب آمد؟'; };
    paintMove();
    b.append(h('div', { class: 'field' }, kindSeg),
      h('div', { class: 'field' }, h('span', null, 'شخص'), people.length ? personChips : null, h('div', { style: { height: people.length ? '8px' : 0 } }), newName),
      field('مبلغ', amt), field('ارز', curSel), field('سررسید', due),
      h('label', { class: 'field' }, moveLbl, moveSel, h('div', { class: 'hint' }, 'اگر حساب انتخاب کنی، موجودی آن حساب هم به‌روز می‌شود.')),
      h('button', { class: 'btn primary block', onclick: async () => {
        try {
          const code = curSel.value; const scale = currencyOf(code, custom).scale;
          const units = amt.units(scale); if (!(units > 0)) { toast('مبلغ را وارد کن'); return; }
          if (!personId) { const n = newName.value.trim(); if (!n) { toast('شخص را مشخص کن'); return; } personId = (await S.put('people', { name: n })).id; }
          const pname = S.get('people', personId)?.name || '';
          const date = ctx.today();
          const acc = { name: (kind === 'receivable' ? 'طلب از ' : 'بدهی به ') + pname, kind, currency: code, personId, dueDate: due.value() };
          const moveId = moveSel.value;
          if (!moveId) await S.createAccount(acc, kind === 'payable' ? -units : units, addDays(date, -1));
          else {
            const a = await S.createAccount(acc, 0, addDays(date, -1));
            const m = S.get('accounts', moveId);
            if (m.currency !== code) { toast('ارز حساب انتخابی با ارز طلب/بدهی یکی نیست'); return; }
            await S.put('transactions', kind === 'receivable'
              ? { type: 'transfer', status: 'posted', date, accountId: moveId, amount: units, toAccountId: a.id, toAmount: units, personId, note: 'قرض به ' + pname }
              : { type: 'transfer', status: 'posted', date, accountId: a.id, amount: units, toAccountId: moveId, toAmount: units, personId, note: 'قرض از ' + pname });
          }
          close(); toast('ثبت شد');
        } catch (e) { toast(e.message || 'خطا'); }
      } }, 'ثبت'));
  });
}

export function settleSheet(ctx, a) {
  const S = ctx.store; const custom = ctx.customCurrencies(); const today = ctx.today();
  const units = Math.abs(ctx.ledger.accountBalance(ctx.snap(), a.id, today));
  const scale = currencyOf(a.currency, custom).scale;
  openSheet(a.kind === 'receivable' ? 'دریافت طلب' : 'پرداخت بدهی', (b, close) => {
    const accs = S.list('accounts').filter((x) => isLiq(x) && x.currency === a.currency);
    if (!accs.length) { b.append(h('div', { class: 'empty' }, 'حساب نقدی با همین ارز نداری. اول یک حساب بساز.')); return; }
    const amt = amountInput(units / 10 ** scale);
    const accSel = select(accs.map((x) => [x.id, x.name]), S.getSettings().lastAccountId && accs.some((x) => x.id === S.getSettings().lastAccountId) ? S.getSettings().lastAccountId : accs[0].id);
    const jd = jalaliDate(today);
    b.append(h('p', { class: 'muted', style: { margin: '0 4px 14px', fontSize: '14px' } }, 'کل یا بخشی از مبلغ را ثبت کن. باقی‌مانده: ', h('b', { class: 'num' }, money(units, a.currency, custom))),
      field('مبلغ', amt), field(a.kind === 'receivable' ? 'به کدام حساب آمد' : 'از کدام حساب رفت', accSel), field('تاریخ', jd),
      h('button', { class: 'btn primary block', onclick: async () => {
        const u = amt.units(scale); if (!(u > 0)) { toast('مبلغ را وارد کن'); return; }
        const tx = a.kind === 'receivable'
          ? { type: 'transfer', status: 'posted', date: jd.value(), accountId: a.id, amount: u, toAccountId: accSel.value, toAmount: u, personId: a.personId, note: 'تسویه' }
          : { type: 'transfer', status: 'posted', date: jd.value(), accountId: accSel.value, amount: u, toAccountId: a.id, toAmount: u, personId: a.personId, note: 'تسویه' };
        try { await S.put('transactions', tx); close(); toast(u >= units ? 'کامل تسویه شد' : 'ثبت شد'); } catch (e) { toast(e.message); }
      } }, 'ثبت'));
  });
}
