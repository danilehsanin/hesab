// Display formatting on top of core/money.js and core/jalali.js (the only sources of digits/dates per T1).
import { formatNumber, formatMoney, currencyOf, fromUnits, BASE } from '../core/money.js';
import { formatJalali, isoToJalali, JALALI_MONTHS, toFaDigits, todayIso, addDays } from '../core/jalali.js';

export const fa = toFaDigits;
export const toman = (n) => formatNumber(Math.round(n || 0));
export const money = (units, code = BASE, custom) => { try { return formatMoney(units, code, custom); } catch { return formatNumber(units); } };
export const curShort = (code, custom) => { try { return currencyOf(code, custom).short; } catch { return code; } };
export const curScale = (code, custom) => { try { return currencyOf(code, custom).scale; } catch { return 0; } };
export const major = (units, code, custom) => { try { return fromUnits(units, code, custom); } catch { return units; } };

/** 2_500_000_000 -> '۲٫۵ میلیارد' */
export function compact(n) {
  const a = Math.abs(n || 0), s = n < 0 ? '−' : '';
  const f = (v, w) => s + formatNumber(Math.round(v * 10) / 10, 1) + ' ' + w;
  if (a >= 1e12) return f(a / 1e12, 'هزار میلیارد');
  if (a >= 1e9) return f(a / 1e9, 'میلیارد');
  if (a >= 1e6) return f(a / 1e6, 'میلیون');
  if (a >= 1e3) return f(a / 1e3, 'هزار');
  return s + formatNumber(a);
}
/** USD cents (integer, per core ledger) -> '$۱۲٬۳۴۵' */
export function usd(cents) {
  if (cents == null || !isFinite(cents)) return '—';
  return '$' + formatNumber(Math.round(cents / 100));
}
export const date = (iso, o) => (iso ? formatJalali(iso, o) : '');
export function relDay(iso, today = todayIso()) {
  if (!iso) return '';
  if (iso === today) return 'امروز';
  if (iso === addDays(today, -1)) return 'دیروز';
  if (iso === addDays(today, 1)) return 'فردا';
  return formatJalali(iso, { withYear: iso.slice(0, 4) !== today.slice(0, 4) });
}
export function daysBetween(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 864e5); }
export function dueText(iso, today = todayIso()) {
  const d = daysBetween(today, iso);
  if (d === 0) return 'سررسید امروز';
  if (d > 0) return `${fa(d)} روز مانده`;
  return `${fa(-d)} روز گذشته`;
}
export function dayParts(iso) { const { jd, jm } = isoToJalali(iso); return { day: fa(jd), month: JALALI_MONTHS[jm - 1] }; }
export function pct(x) { if (x == null || !isFinite(x)) return '—'; return (x > 0 ? '+' : x < 0 ? '−' : '') + formatNumber(Math.abs(x * 100), 1) + '٪'; }
