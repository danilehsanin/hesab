import { h, haptic } from '../dom.js';
import { isoToJalali, jalaliToIso, jalaliMonthLength, JALALI_MONTHS, toFaDigits, todayIso } from '../../core/jalali.js';
import { parseAmount } from '../../core/money.js';

export function seg(options, value, onChange) {
  const el = h('div', { class: 'seg', role: 'group' });
  const btns = options.map(([v, label]) => h('button', { type: 'button', 'aria-pressed': String(v === value), onclick: () => { set(v); onChange(v); haptic(); } }, label));
  function set(v) { value = v; btns.forEach((b, i) => b.setAttribute('aria-pressed', String(options[i][0] === v))); }
  el.append(...btns); el.set = set; return el;
}
/** Horizontal chip picker. items: [{id, label, sub?}] */
export function chips(items, value, onChange, { wrap = false, addLabel, onAdd } = {}) {
  const el = h('div', { class: 'chips' + (wrap ? ' wrap' : '') });
  function render() {
    el.replaceChildren(...items.map((it) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(it.id === value),
      onclick: () => { value = it.id; render(); onChange(it.id); haptic(); } }, it.label, it.sub && h('small', null, it.sub))),
      ...(onAdd ? [h('button', { type: 'button', class: 'chip add', onclick: onAdd }, addLabel || '+ جدید')] : []));
    const sel = el.querySelector('[aria-pressed="true"]');
    if (sel && !wrap) requestAnimationFrame(() => sel.scrollIntoView({ block: 'nearest', inline: 'center' }));
  }
  render();
  el.setItems = (next, v = value) => { items = next; value = v; render(); };
  el.getValue = () => value;
  return el;
}
export const field = (label, control, hint) => h('label', { class: 'field' }, h('span', null, label), control, hint && h('div', { class: 'hint' }, hint));
export function textInput(value = '', placeholder = '') { return h('input', { class: 'input', value, placeholder, autocomplete: 'off' }); }
/** Amount input with numeric keyboard and live thousands separators. .units(scale) returns integer minor units or NaN. */
export function amountInput(initialMajor = '', placeholder = '۰') {
  const el = h('input', { class: 'input num', inputmode: 'decimal', placeholder, autocomplete: 'off', enterkeyhint: 'done' });
  const fmt = () => {
    const raw = el.value; const n = parseAmount(raw);
    if (raw === '' || isNaN(n)) return;
    const [i, f] = String(raw).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٬,\s]/g, '').replace(/[٫\/]/g, '.').split('.');
    el.value = toFaDigits(String(Number(i || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '٬')) + (f !== undefined ? '٫' + toFaDigits(f) : '');
  };
  el.addEventListener('input', fmt);
  if (initialMajor !== '' && initialMajor != null) { el.value = String(initialMajor); fmt(); }
  el.major = () => parseAmount(el.value);
  el.units = (scale) => { const n = parseAmount(el.value); return isNaN(n) ? NaN : Math.round(n * 10 ** scale); };
  return el;
}
export function select(options, value) {
  return h('select', { class: 'select' }, options.map(([v, l]) => h('option', { value: v, selected: v === value }, l)));
}
export function toggle(label, checked, onChange) {
  const sw = h('button', { type: 'button', class: 'switch', role: 'switch', 'aria-checked': String(!!checked), 'aria-label': label });
  sw.addEventListener('click', () => { checked = !checked; sw.setAttribute('aria-checked', String(checked)); onChange?.(checked); haptic(); });
  const el = h('div', { class: 'toggle' }, h('span', null, label), sw);
  el.value = () => checked; return el;
}
/** Jalali date picker as 3 selects. .value() -> ISO */
export function jalaliDate(iso = todayIso()) {
  let { jy, jm, jd } = isoToJalali(iso);
  const ty = isoToJalali(todayIso()).jy;
  const years = []; for (let y = ty + 5; y >= ty - 15; y--) years.push(y);
  const dSel = h('select', { class: 'select', 'aria-label': 'روز' });
  const mSel = h('select', { class: 'select', 'aria-label': 'ماه' }, JALALI_MONTHS.map((m, i) => h('option', { value: i + 1, selected: i + 1 === jm }, m)));
  const ySel = h('select', { class: 'select', 'aria-label': 'سال' }, years.map((y) => h('option', { value: y, selected: y === jy }, toFaDigits(y))));
  const fillDays = () => {
    const n = jalaliMonthLength(jy, jm); if (jd > n) jd = n;
    dSel.replaceChildren(...Array.from({ length: n }, (_, i) => h('option', { value: i + 1, selected: i + 1 === jd }, toFaDigits(i + 1))));
  };
  fillDays();
  dSel.onchange = () => { jd = +dSel.value; };
  mSel.onchange = () => { jm = +mSel.value; fillDays(); };
  ySel.onchange = () => { jy = +ySel.value; fillDays(); };
  const el = h('div', { class: 'jdate' }, dSel, mSel, ySel);
  el.value = () => jalaliToIso(jy, jm, jd);
  return el;
}
