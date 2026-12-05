// Quick entry: + → amount on in-app keypad → (category, preselected) → ثبت. ≤3 taps.
import { h, haptic } from '../dom.js';
import { icon } from '../icons.js';
import { seg, chips, field, textInput, amountInput, jalaliDate, toggle } from '../components/forms.js';
import { openSheet, toast } from '../components/sheet.js';
import { fa, compact, relDay, curShort, curScale, major } from '../fmt.js';
import { addDays, monthKeyOf, isoToJalali, toFaDigits } from '../../core/jalali.js';
import { formatNumber, unitsToToman } from '../../core/money.js';
import { ACCOUNT_KINDS } from '../../core/contracts.js';

export function quickAdd(ctx, { editId, query = {}, onDone }) {
  const S = ctx.store, today = ctx.today(), settings = ctx.settings();
  const editing = editId ? S.get('transactions', editId) : null;
  const custom = ctx.customCurrencies();
  const accounts = S.list('accounts').filter((a) => !['receivable', 'payable'].includes(a.kind) || editing);
  const allTx = S.list('transactions').slice().sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  const lastOf = (type, key) => allTx.find((t) => t.type === type && t[key])?.[key];
  const liveAcc = (id) => accounts.find((a) => a.id === id)?.id;
  const okCat = (id, type) => { const c = id && S.get('categories', id); return c && !c.archived && c.type === type ? id : undefined; };
  const defCat = (type) => okCat(type === 'expense' ? settings.lastCategoryId : settings.lastIncomeCategoryId, type) || okCat(lastOf(type, 'categoryId'), type);
  const defSrc = () => { const id = settings.lastSourceId || lastOf('income', 'sourceId'); const s = id && S.get('sources', id); return s && !s.archived ? id : undefined; };
  const firstLiquid = accounts.find((a) => (a.liquid ?? ACCOUNT_KINDS[a.kind]?.liquid))?.id || accounts[0]?.id;

  const st = editing ? { ...editing, amountStr: String(major(editing.amount, S.get('accounts', editing.accountId)?.currency, custom)), repeat: false } : {
    type: ['expense', 'income', 'transfer'].includes(query.type) ? query.type : 'expense',
    accountId: liveAcc(query.account) || liveAcc(settings.lastAccountId) || firstLiquid,
    categoryId: undefined, sourceId: undefined, toAccountId: undefined, toAmount: undefined,
    date: query.planned ? addDays(today, 7) : today, note: '', personId: undefined, amountStr: '', repeat: false,
  };
  if (!editing) {
    st.categoryId = defCat(st.type);
    st.sourceId = st.type === 'income' ? defSrc() : undefined;
  }
  if (editing && editing.type === 'transfer' && editing.toAmount != null) st.toAmountStr = String(major(editing.toAmount, S.get('accounts', editing.toAccountId)?.currency, custom));

  const acc = () => S.get('accounts', st.accountId);
  const cur = () => acc()?.currency || 'IRT';
  const el = h('div', { class: 'qa', role: 'dialog', 'aria-label': editing ? 'ویرایش تراکنش' : 'ثبت تراکنش' });
  const inner = h('div', { class: 'qa-inner' });
  el.append(inner);

  if (!accounts.length) {
    inner.append(h('div', { class: 'qa-head' }, h('button', { class: 'icon-btn', 'aria-label': 'بستن', onclick: onDone }, icon('close'))),
      h('div', { class: 'empty', style: { margin: 'auto 0' } }, h('p', null, 'برای ثبت تراکنش اول یک حساب (مثلاً کیف پول یا کارت) بساز.'),
        h('button', { class: 'btn primary', onclick: () => ctx.navigate('accounts?new=1', { replace: true }) }, 'ساخت حساب')));
    return el;
  }

  // --- amount display
  const amountBox = h('div', { class: 'qa-amount' });
  const vEl = h('div', { class: 'v num' }), curEl = h('div', { class: 'cur' }), wordsEl = h('div', { class: 'words' });
  amountBox.append(vEl, curEl, wordsEl);
  const amountMajor = () => Number(st.amountStr || 0);
  function paintAmount() {
    const s = st.amountStr || '0';
    const [i, f] = s.split('.');
    vEl.textContent = !st.amountStr ? 'مبلغ' : toFaDigits(String(Number(i || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '٬')) + (f !== undefined ? '٫' + toFaDigits(f) : '');
    vEl.classList.toggle('zero', !amountMajor());
    amountBox.className = 'qa-amount ' + ({ expense: 'exp', income: 'inc' }[st.type] || '');
    const c = cur();
    curEl.textContent = c === 'IRT' ? 'تومان' : curShort(c, custom) + ' · ' + acc()?.name;
    let words = '';
    if (amountMajor()) {
      if (c === 'IRT') words = amountMajor() >= 1000 ? compact(amountMajor()) + ' تومان' : '';
      else { const r = ctx.rateAt(ctx.snap().rates, c, st.date); if (r.rate) words = '≈ ' + compact(unitsToToman(Math.round(amountMajor() * 10 ** curScale(c, custom)), c, r.rate, custom)) + ' تومان'; }
    }
    wordsEl.textContent = words;
    saveBtn.disabled = !amountMajor();
  }

  // --- pickers
  const picks = h('div', { class: 'qa-pick' });
  const accItems = (exclude) => accounts.filter((a) => a.id !== exclude).map((a) => ({ id: a.id, label: a.name, sub: a.currency !== 'IRT' ? curShort(a.currency, custom) : '' }));
  function renderPicks() {
    picks.replaceChildren();
    picks.append(h('div', { class: 'lbl' }, st.type === 'transfer' ? 'از حساب' : 'حساب'),
      chips(accItems(), st.accountId, (v) => { st.accountId = v; if (st.toAccountId === v) st.toAccountId = undefined; renderPicks(); paintAmount(); }));
    if (st.type === 'transfer') {
      picks.append(h('div', { class: 'lbl' }, 'به حساب'),
        chips(S.list('accounts').filter((a) => a.id !== st.accountId).map((a) => ({ id: a.id, label: a.name, sub: a.currency !== 'IRT' ? curShort(a.currency, custom) : '' })), st.toAccountId, (v) => { st.toAccountId = v; renderPicks(); }));
      const to = S.get('accounts', st.toAccountId);
      if (to && to.currency !== cur()) {
        const inp = amountInput(st.toAmountStr || '', 'مبلغ به ' + curShort(to.currency, custom));
        inp.addEventListener('input', () => { st.toAmountStr = String(inp.major()); });
        picks.append(h('div', { class: 'lbl' }, 'مبلغ دریافتی در مقصد (' + curShort(to.currency, custom) + ')'), inp);
      }
    } else {
      const type = st.type;
      const cats = S.list('categories').filter((c) => c.type === type).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      picks.append(h('div', { class: 'lbl' }, type === 'expense' ? 'دسته' : 'دسته (اختیاری)'),
        chips(cats.map((c) => ({ id: c.id, label: c.name })), st.categoryId, (v) => { st.categoryId = st.categoryId === v && type === 'income' ? undefined : v; },
          { onAdd: () => addNamed('دسته‌ی جدید', async (name) => { const c = await S.put('categories', { name, type }); st.categoryId = c.id; renderPicks(); }) }));
      if (type === 'income') {
        const srcs = S.list('sources');
        picks.append(h('div', { class: 'lbl' }, 'از کدام شرکت/منبع'),
          chips(srcs.map((s) => ({ id: s.id, label: s.name })), st.sourceId, (v) => { st.sourceId = v; },
            { onAdd: () => addNamed('منبع جدید (شرکت، ملک، …)', async (name) => { const s = await S.put('sources', { name, kind: 'company' }); st.sourceId = s.id; renderPicks(); }) }));
      }
    }
  }
  function addNamed(title, onSave) {
    openSheet(title, (b, close) => {
      const inp = textInput('', 'نام');
      b.append(field('نام', inp), h('button', { class: 'btn primary block', onclick: async () => { const n = inp.value.trim(); if (!n) return; await onSave(n); close(); } }, 'افزودن'));
      setTimeout(() => inp.focus(), 250);
    });
  }

  // --- meta chips (date / note / repeat)
  const meta = h('div', { class: 'qa-meta chips' });
  function renderMeta() {
    const planned = st.date > today;
    meta.replaceChildren(
      h('button', { class: 'chip', 'aria-pressed': String(st.date !== today), onclick: pickDate }, icon('calendar'), relDay(st.date, today), planned && h('small', null, 'برنامه')),
      h('button', { class: 'chip', 'aria-pressed': String(!!st.note), onclick: pickNote }, icon('note'), st.note ? st.note.slice(0, 14) : 'یادداشت'),
      !editing && st.type !== 'transfer' && h('button', { class: 'chip', 'aria-pressed': String(st.repeat), onclick: () => { st.repeat = !st.repeat; renderMeta(); haptic(); } }, icon('repeat'), 'ماهانه'));
  }
  function pickDate() {
    openSheet('تاریخ', (b, close) => {
      const quick = [[today, 'امروز'], [addDays(today, -1), 'دیروز'], [addDays(today, -2), 'پریروز'], [addDays(today, 1), 'فردا']];
      b.append(h('div', { class: 'chips wrap', style: { marginBottom: '14px' } }, quick.map(([d, l]) => h('button', { class: 'chip', 'aria-pressed': String(st.date === d), onclick: () => { st.date = d; renderMeta(); paintAmount(); close(); } }, l))));
      const jd = jalaliDate(st.date);
      b.append(field('تاریخ دیگر', jd, 'تاریخ آینده = ورودی/خروجی برنامه‌ریزی‌شده (هنوز در موجودی حساب نمی‌شود).'),
        h('button', { class: 'btn primary block', onclick: () => { st.date = jd.value(); renderMeta(); paintAmount(); close(); } }, 'تأیید'));
    });
  }
  function pickNote() {
    openSheet('یادداشت', (b, close) => {
      const inp = textInput(st.note || '', 'مثلاً خرید هفتگی');
      const people = S.list('people');
      b.append(field('یادداشت', inp));
      if (people.length) {
        const ch = chips(people.map((p) => ({ id: p.id, label: p.name })), st.personId, (v) => { st.personId = st.personId === v ? undefined : v; });
        b.append(h('div', { class: 'field' }, h('span', null, 'شخص (اختیاری)'), ch));
      }
      b.append(h('button', { class: 'btn primary block', onclick: () => { st.note = inp.value.trim(); renderMeta(); close(); } }, 'تأیید'));
      setTimeout(() => inp.focus(), 250);
    });
  }

  // --- keypad
  function press(k) {
    haptic();
    let s = st.amountStr;
    const scale = curScale(cur(), custom);
    if (k === 'del') s = s.slice(0, -1);
    else if (k === '.') { if (scale > 0 && !s.includes('.')) s = (s || '0') + '.'; }
    else if (k === '000') { if (s && s !== '0' && s.replace('.', '').length < 13 && !s.includes('.')) s += '000'; }
    else {
      if (s.includes('.') && s.split('.')[1].length >= scale) return;
      if (s.replace('.', '').length >= 15) return;
      s = s === '0' ? k : s + k;
    }
    st.amountStr = s; paintAmount();
  }
  const keypad = h('div', { class: 'keypad' });
  function renderKeypad() {
    const scale = curScale(cur(), custom);
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', scale > 0 ? '.' : '000', '0', 'del'];
    keypad.replaceChildren(...keys.map((k) => h('button', { class: 'key' + (k === 'del' || k === '000' || k === '.' ? ' fn' : ''), 'aria-label': k === 'del' ? 'پاک کردن' : k,
      onclick: () => press(k) }, k === 'del' ? icon('del') : k === '000' ? '۰۰۰' : k === '.' ? '٫' : fa(k))));
  }
  const onKey = (e) => {
    if (document.querySelector('.sheet') || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (/^[0-9]$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('del'); else if (e.key === '.') press('.');
    else if (e.key === 'Enter') save(); else if (e.key === 'Escape') onDone();
  };
  document.addEventListener('keydown', onKey);
  new MutationObserver((_, o) => { if (!el.isConnected) { document.removeEventListener('keydown', onKey); o.disconnect(); } }).observe(document.body, { childList: true });

  // --- save
  const saveBtn = h('button', { class: 'btn primary block qa-save', onclick: save }, editing ? 'ذخیره‌ی تغییرات' : 'ثبت');
  async function save() {
    if (saveBtn.disabled) return;
    const a = acc(); if (!a) return;
    const amount = Math.round(amountMajor() * 10 ** curScale(a.currency, custom));
    if (!(amount > 0)) return;
    if (st.type === 'expense' && !st.categoryId) { toast('یک دسته انتخاب کن'); picks.querySelectorAll('.chips')[1]?.animate([{ transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'none' }], 300); return; }
    if (st.type === 'transfer' && !st.toAccountId) { toast('حساب مقصد را انتخاب کن'); return; }
    const tx = {
      ...(editing ? { id: editing.id } : {}),
      type: st.type, status: st.date > today ? 'planned' : (editing?.status === 'planned' && st.date <= today ? 'posted' : 'posted'),
      date: st.date, accountId: a.id, amount,
    };
    if (st.type !== 'transfer' && st.categoryId) tx.categoryId = st.categoryId;
    if (st.type === 'income' && st.sourceId) tx.sourceId = st.sourceId;
    if (st.type === 'transfer') {
      tx.toAccountId = st.toAccountId;
      const to = S.get('accounts', st.toAccountId);
      if (to.currency !== a.currency) {
        const n = Number(st.toAmountStr);
        if (!(n > 0)) { toast('مبلغ دریافتی در مقصد را وارد کن'); return; }
        tx.toAmount = Math.round(n * 10 ** curScale(to.currency, custom));
      } else tx.toAmount = amount;
    }
    if (st.note) tx.note = st.note;
    if (st.personId) tx.personId = st.personId;
    if (editing?.recurringId) tx.recurringId = editing.recurringId;
    saveBtn.disabled = true;
    try {
      const saved = await S.put('transactions', editing ? { ...editing, ...tx, ...(st.type !== 'transfer' ? { toAccountId: undefined, toAmount: undefined } : {}) } : tx);
      if (st.repeat && !editing) {
        const { status, date, id, ...template } = tx;
        const mk = monthKeyOf(st.date);
        await S.put('recurring', { template, dayOfMonth: isoToJalali(st.date).jd, startMonth: mk, lastMonth: mk, mode: 'planned' });
      }
      const patch = { lastAccountId: a.id }; if (st.type === 'expense' && st.categoryId) patch.lastCategoryId = st.categoryId;
      await S.setSettings(patch);
      haptic();
      onDone();
      if (editing) toast('ذخیره شد');
      else toast(tx.status === 'planned' ? 'به برنامه اضافه شد' : 'ثبت شد · ' + formatNumber(amountMajor(), 3) + ' ' + curShort(a.currency, custom), { label: 'برگردان', fn: () => S.remove('transactions', saved.id) });
    } catch (e) { console.error(e); toast('ثبت نشد: ' + (e?.message || 'خطا')); saveBtn.disabled = false; }
  }

  const typeSeg = seg([['expense', 'خرج'], ['income', 'درآمد'], ['transfer', 'انتقال']], st.type, (v) => {
    st.type = v;
    st.categoryId = v === 'transfer' ? undefined : defCat(v);
    st.sourceId = v === 'income' ? defSrc() : undefined;
    renderPicks(); renderMeta(); paintAmount();
  });
  inner.append(
    h('div', { class: 'qa-head' }, h('button', { class: 'icon-btn', 'aria-label': 'بستن', onclick: onDone }, icon('close')), typeSeg),
    amountBox, picks, meta, keypad, saveBtn);
  renderPicks(); renderMeta(); renderKeypad(); paintAmount();
  // keypad depends on currency of selected account
  picks.addEventListener('click', () => requestAnimationFrame(renderKeypad));
  return el;
}
