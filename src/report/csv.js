// CSV export (thread C). UTF-8 with BOM so Excel shows Persian correctly. Columns per DECISIONS.md T5.
// Numbers are plain Latin digits without separators so Excel/Sheets treat them as numbers.
import { isoToJalali, monthRange } from '../core/jalali.js';
import { currencyOf } from '../core/money.js';
import { txToman } from './monthly.js';

export const CSV_HEADER = ['تاریخ شمسی', 'تاریخ میلادی', 'نوع', 'مبلغ', 'ارز', 'مبلغ تومانی', 'حساب', 'حساب مقصد', 'دسته', 'منبع', 'شخص', 'یادداشت'];
const TYPE_LABEL = { income: 'درآمد', expense: 'خرج', transfer: 'انتقال' };
const BOM = '﻿';

/** Quote a cell; neutralise spreadsheet formula injection in text cells. */
export function csvCell(v) {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

const pad = (n) => String(n).padStart(2, '0');
const jalaliText = (iso) => { const { jy, jm, jd } = isoToJalali(iso); return `${jy}/${pad(jm)}/${pad(jd)}`; };

/**
 * toCsv(snap, {monthKey?}) -> string (with BOM). Only posted transactions, oldest first.
 * Missing rate -> empty toman cell (never a fake 0).
 */
export function toCsv(snap, { monthKey } = {}) {
  const name = (kind) => { const m = new Map((snap[kind] || []).map((x) => [x.id, x.name])); return (id) => (id ? m.get(id) ?? '' : ''); };
  const acc = new Map((snap.accounts || []).map((a) => [a.id, a]));
  const accName = name('accounts'), catName = name('categories'), srcName = name('sources'), perName = name('people');
  const range = monthKey ? monthRange(monthKey) : null;
  const custom = snap.currencies || [];

  const rows = (snap.transactions || [])
    .filter((t) => t.status === 'posted' && (!range || (t.date >= range.start && t.date <= range.end)))
    .slice()
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : String(a.id).localeCompare(String(b.id))));

  const lines = [CSV_HEADER.map(csvCell).join(',')];
  for (const t of rows) {
    const code = acc.get(t.accountId)?.currency || 'IRT';
    let cur; try { cur = currencyOf(code, custom); } catch { cur = { code, scale: 0 }; }
    const major = t.amount / 10 ** cur.scale;
    const conv = txToman(snap, t, acc);
    lines.push([
      jalaliText(t.date), t.date, TYPE_LABEL[t.type] || t.type,
      Number(major.toFixed(cur.scale)), cur.code,
      conv.status === 'missing' ? '' : conv.toman,
      accName(t.accountId), accName(t.toAccountId), catName(t.categoryId), srcName(t.sourceId), perName(t.personId), t.note || '',
    ].map(csvCell).join(','));
  }
  return BOM + lines.join('\r\n') + '\r\n';
}

export const csvFileName = (monthKey) => `hesab-${monthKey || 'all'}.csv`;
