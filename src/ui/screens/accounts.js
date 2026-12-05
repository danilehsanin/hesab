import { h } from '../dom.js';
import { icon } from '../icons.js';
import { compact, toman, usd, date as fdate, fa, curShort } from '../fmt.js';
import { accountRow } from '../components/rows.js';
import { openSheet, toast } from '../components/sheet.js';
import { field, textInput, amountInput, select, toggle, jalaliDate } from '../components/forms.js';
import { ACCOUNT_KINDS } from '../../core/contracts.js';
import { CURRENCIES, currencyOf } from '../../core/money.js';
import { addDays } from '../../core/jalali.js';
import { syncRates, SYMBOLS } from '../../core/ratefeed.js';
import { BANK_LIST, BANKS, bankName } from '../../core/banks.js';

const ORDER = ['cash', 'bank', 'fund', 'fx', 'gold', 'crypto', 'property', 'equity', 'investment', 'other'];
// Accounts tab = cash + bank accounts only. Everything else (funds, FX, gold, crypto, property, shares, investments) is in the Assets tab.
const PF_ONLY = ['fund', 'fx', 'gold', 'crypto', 'property', 'equity', 'investment'];
const MONEY_ORDER = ORDER.filter((k) => !PF_ONLY.includes(k));

export const accountsScreen = {
  id: 'accounts', title: 'حساب‌ها',
  render(c, ctx) {
    const today = ctx.today(); const snap = ctx.snap();
    const nw = ctx.netWorth(today);
    const all = ctx.store.list('accounts');
    c.append(h('div', { class: 'topbar' }, h('h1', null, 'حساب‌ها'),
      h('button', { class: 'icon-btn', 'aria-label': 'حساب جدید', onclick: () => newAccountSheet(ctx) }, icon('plus'))));

    c.append(h('div', { class: 'card' },
      h('div', { class: 'label' }, 'خالص دارایی'),
      h('div', { class: 'bigval num sens' }, compact(nw.toman), h('small', { class: 'muted', style: { fontSize: '14px', marginInlineStart: '6px' } }, 'تومان')),
      h('div', { class: 'nw-usd num sens' }, usd(nw.usd)),
      h('div', { class: 'split' },
        h('div', null, h('span', { class: 'label' }, 'نقد در دسترس'), h('b', { class: 'num sens' }, compact(nw.liquid))),
        h('div', null, h('span', { class: 'label' }, 'غیرنقد'), h('b', { class: 'num sens' }, compact(nw.assets - Math.max(nw.liquid, 0)))))));

    const pfAcc = all.filter((a) => PF_ONLY.includes(a.kind));
    const pfSum = PF_ONLY.reduce((s, k) => s + (nw.byKind?.[k] ?? 0), 0);
    c.append(h('div', { class: 'list' }, h('button', { class: 'row', onclick: () => ctx.navigate('portfolio') }, h('div', { class: 'ico gold' }, icon('investment')),
      h('div', { class: 'main' }, h('div', { class: 't' }, 'دارایی‌ها (ملک، طلا، ارز، سهام، صندوق…)'), h('div', { class: 's' }, pfAcc.length ? fa(pfAcc.length) + ' دارایی در تب دارایی‌ها' : 'جدا از حساب‌ها؛ در تب دارایی‌ها')),
      h('div', { class: 'end' }, h('div', { class: 'amt num sens' }, compact(pfSum))))));
    if (!all.length) c.append(h('div', { class: 'card empty' }, h('p', null, 'هنوز حسابی نساخته‌ای. با کیف پول نقد و کارت بانکی شروع کن.'),
      h('button', { class: 'btn primary', onclick: () => newAccountSheet(ctx) }, 'ساخت اولین حساب')));

    for (const kind of MONEY_ORDER) {
      const accs = all.filter((a) => a.kind === kind).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name, 'fa'));
      if (!accs.length) continue;
      const sum = nw.byKind?.[kind] ?? 0;
      c.append(h('div', { class: 'group-h' }, h('span', null, ACCOUNT_KINDS[kind].label), h('b', { class: 'num sens' }, compact(sum))));
      if (kind === 'bank') {
        // balance per bank (toman value of each bank's accounts)
        const by = new Map();
        for (const a of accs) { const k = a.bank || '_'; by.set(k, (by.get(k) || 0) + ctx.ledger.accountValueToman(snap, a.id, today).toman); }
        if ([...by.keys()].some((k) => k !== '_')) c.append(h('div', { class: 'card flat' }, [...by.entries()].sort((x, y) => y[1] - x[1]).map(([k, v]) =>
          h('div', { class: 'kv' }, h('span', { class: 'muted' }, k === '_' ? 'بدون بانک مشخص' : bankName(k)), h('b', { class: 'num sens' + (v < 0 ? ' neg' : '') }, compact(v))))));
      }
      c.append(h('div', { class: 'list' }, accs.map((a) => accountRow(ctx, a, today))));
    }
    const debts = all.filter((a) => a.kind === 'receivable' || a.kind === 'payable');
    if (debts.length) c.append(h('div', { class: 'group-h' }, h('span', null, 'طلب و بدهی'), h('b', { class: 'num sens' }, compact((nw.byKind?.receivable || 0) + (nw.byKind?.payable || 0)))),
      h('div', { class: 'list' }, h('button', { class: 'row', onclick: () => ctx.navigate('debts') }, h('div', { class: 'ico' }, icon('people')),
        h('div', { class: 'main' }, h('div', { class: 't' }, fa(debts.length) + ' مورد طلب/بدهی'), h('div', { class: 's' }, 'مدیریت در تب طلب/بدهی')), icon('chevron'))));

    // Rates
    const used = [...new Set(all.map((a) => a.currency).filter((x) => x !== 'IRT'))];
    for (const k of ['USD']) if (!used.includes(k)) used.unshift(k);
    for (const k of ['GOLD18', 'COIN']) if (!used.includes(k)) used.push(k);
    const settings = ctx.store.getSettings();
    const autoOn = settings.autoRates !== false;
    const refresh = h('button', { class: 'btn sm', onclick: async () => {
      refresh.disabled = true;
      const r = await syncRates(ctx.store, { force: true });
      refresh.disabled = false;
      toast(r.status === 'updated' ? 'نرخ‌ها به‌روز شد' : r.status === 'unchanged' ? 'نرخ‌ها همین‌اند؛ تغییری نبود' : 'منبع نرخ الان در دسترس نیست؛ دستی ثبت کن');
    } }, 'به‌روز کن');
    c.append(h('div', { class: 'section-title' }, h('span', null, 'نرخ‌ها (تومان)'), autoOn ? refresh : h('span', { class: 'faint', style: { fontSize: '12px', fontWeight: 500 } }, 'دستی')));
    c.append(h('div', { class: 'list' }, used.map((code) => {
      const r = ctx.rateAt(snap.rates, code, today);
      let name = code; try { name = currencyOf(code, ctx.customCurrencies()).name; } catch {}
      return h('button', { class: 'row', onclick: () => rateSheet(ctx, code) },
        h('div', { class: 'ico' + (code.startsWith('GOLD') || code === 'COIN' ? ' gold' : '') }, h('span', null, curShort(code, ctx.customCurrencies()).slice(0, 4))),
        h('div', { class: 'main' }, h('div', { class: 't' }, name), h('div', { class: 's' }, r.status === 'missing' ? (SYMBOLS[code] && autoOn ? 'منتظر دریافت خودکار' : 'نرخ ثبت نشده') : fdate(r.date) + ' · ' + sourceLabel(snap.rates, code, r.date))),
        h('div', { class: 'end' }, r.status === 'missing' ? h('span', { class: 'badge warn' }, 'ثبت کن') : h('div', { class: 'amt num' }, toman(r.rate)), r.status === 'estimated' && h('div', { class: 'amt2' }, 'تخمینی')));
    })));
    c.append(h('div', { class: 'list' }, h('div', { class: 'row' }, toggle('دریافت خودکار روزانه‌ی دلار، یورو، تتر، طلا و سکه (بازار آزاد)', autoOn, async (v) => {
      await ctx.store.setSettings({ autoRates: v });
      if (v) syncRates(ctx.store, { force: true }).catch(() => {});
    }))), h('p', { class: 'faint', style: { fontSize: '12px', margin: '6px 4px 0' } }, 'روزی یک بار، موقع باز کردن اپ. فقط عدد عمومی نرخ دریافت می‌شود و هیچ داده‌ای از تو ارسال نمی‌شود. نرخی که دستی ثبت کنی همیشه مقدم است.'));
    if (ctx.query?.new) setTimeout(() => newAccountSheet(ctx, { kind: ctx.query.kind }), 50);
  },
};

const isAutoRate = (r) => typeof r.source === 'string' && r.source.startsWith('auto');
function sourceLabel(rates, code, date) {
  const same = rates.filter((r) => r.currency === code && r.date === date && !r.archived).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  return same[0] && isAutoRate(same[0]) ? 'خودکار (بازار آزاد)' : 'دستی';
}

export function rateSheet(ctx, code) {
  let name = code; try { name = currencyOf(code, ctx.customCurrencies()).name; } catch {}
  openSheet('نرخ ' + name, (b, close) => {
    const hist = ctx.store.list('rates').filter((r) => r.currency === code).sort((a, b) => b.date.localeCompare(a.date));
    const inp = amountInput(hist[0] ? hist[0].tomanPerUnit : '', 'تومان به‌ازای ۱ واحد');
    const jd = jalaliDate(ctx.today());
    b.append(field('هر ۱ ' + name + ' چند تومان است؟', inp), field('تاریخ نرخ', jd),
      h('button', { class: 'btn primary block', onclick: async () => {
        const v = inp.major(); if (!(v > 0)) { toast('نرخ را وارد کن'); return; }
        try { await ctx.store.put('rates', { currency: code, date: jd.value(), tomanPerUnit: v }); close(); toast('نرخ ثبت شد'); } catch (e) { toast(e.message); }
      } }, 'ثبت نرخ'));
    if (hist.length) b.append(h('div', { class: 'section-title' }, 'سابقه'), h('div', { class: 'card flat' }, hist.slice(0, 8).map((r) =>
      h('div', { class: 'kv' }, h('span', { class: 'muted' }, fdate(r.date) + ' · ' + (isAutoRate(r) ? 'خودکار' : 'دستی')), h('b', { class: 'num' }, toman(r.tomanPerUnit))))));
  });
}

export function newAccountSheet(ctx, { kind = 'bank', personId } = {}) {
  openSheet('حساب یا دارایی جدید', (b, close) => {
    const name = textInput('', 'مثلاً کارت ملت، طلای خانه، آپارتمان');
    const kindSel = select(ORDER.map((k) => [k, ACCOUNT_KINDS[k].label]), ORDER.includes(kind) ? kind : 'bank');
    const curOpts = [...Object.values(CURRENCIES), ...ctx.customCurrencies()].map((c) => [c.code, c.name]);
    const defCur = { fx: 'USD', gold: 'GOLD18', crypto: 'USDT' };
    const curSel = select(curOpts, defCur[kindSel.value] || 'IRT');
    const amt = amountInput('', '۰');
    let liquid = ACCOUNT_KINDS[kindSel.value].liquid;
    const liq = toggle('جزو نقد در دسترس حساب شود', liquid, (v) => { liquid = v; });
    const srcs = ctx.store.list('sources');
    const srcSel = select([['', '—'], ...srcs.map((s) => [s.id, s.name])], '');
    const srcField = field('سهم در کدام شرکت', srcSel); srcField.classList.toggle('hidden', kindSel.value !== 'equity');
    const bankSel = select([['', '— بانک را انتخاب کن —'], ...BANK_LIST], '');
    const bankField = field('کدام بانک؟', bankSel, 'نام حساب خودکار از روی بانک ساخته می‌شود؛ اگر چند حساب از یک بانک داری، در «نام» تفاوتشان را بنویس (مثلاً کارت دوم).');
    bankField.classList.toggle('hidden', kindSel.value !== 'bank');
    const amtLabel = h('span');
    const setAmtLabel = () => { amtLabel.textContent = ['property', 'equity', 'investment'].includes(kindSel.value) ? 'ارزش امروز' : 'موجودی امروز'; };
    kindSel.onchange = () => {
      curSel.value = defCur[kindSel.value] || (kindSel.value === 'gold' ? 'GOLD18' : curSel.value);
      liquid = ACCOUNT_KINDS[kindSel.value].liquid; liq.querySelector('.switch').setAttribute('aria-checked', String(liquid));
      srcField.classList.toggle('hidden', kindSel.value !== 'equity'); bankField.classList.toggle('hidden', kindSel.value !== 'bank'); setAmtLabel();
    };
    setAmtLabel();
    b.append(field('نوع', kindSel), bankField, field('نام (اختیاری برای بانک)', name), field('ارز / واحد', curSel),
      h('label', { class: 'field' }, amtLabel, amt, h('div', { class: 'hint' }, 'موجودی قبل از تراکنش‌های امروز. بعداً با «ثبت ارزش امروز» به‌روزش کن.')),
      srcField, liq, h('div', { style: { height: '10px' } }),
      h('button', { class: 'btn primary block', onclick: async () => {
        const bank = kindSel.value === 'bank' && bankSel.value ? bankSel.value : '';
        const n = [bank && bankName(bank), name.value.trim()].filter(Boolean).join(' · '); if (!n) { toast('نام را بنویس'); name.focus(); return; }
        const code = curSel.value; const scale = currencyOf(code, ctx.customCurrencies()).scale;
        const units = amt.value ? amt.units(scale) : 0; if (isNaN(units)) { toast('مبلغ درست نیست'); return; }
        const acc = { name: n, kind: kindSel.value, currency: code };
        if (liquid !== ACCOUNT_KINDS[kindSel.value].liquid) acc.liquid = liquid;
        if (kindSel.value === 'equity' && srcSel.value) acc.sourceId = srcSel.value;
        if (personId) acc.personId = personId;
        if (bank) acc.bank = bank;
        try { const a = await ctx.store.createAccount(acc, units, addDays(ctx.today(), -1)); /* opening = end of yesterday, so today tx count */ close(); toast('ساخته شد'); ctx.navigate('account/' + a.id, { replace: true }); }
        catch (e) { toast(e.message || 'خطا'); }
      } }, 'ساخت'));
  });
}
