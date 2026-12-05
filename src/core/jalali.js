// Jalali (Persian) calendar conversion. Pure, no deps. Algorithm after jalaali-js (MIT).
// Storage dates are ISO Gregorian 'YYYY-MM-DD'. Jalali is for display and report month keys only.
const BREAKS = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178];
const div = (a, b) => ~~(a / b);
const mod = (a, b) => a - ~~(a / b) * b;

function jalCal(jy) {
  const gy = jy + 621;
  let leapJ = -14, jp = BREAKS[0], jump = 0;
  if (jy < jp || jy >= BREAKS[BREAKS.length - 1]) throw new RangeError('Invalid Jalali year ' + jy);
  for (let i = 1; i < BREAKS.length; i++) {
    const jm = BREAKS[i];
    jump = jm - jp;
    if (jy < jm) break;
    leapJ += div(jump, 33) * 8 + div(mod(jump, 33), 4);
    jp = jm;
  }
  let n = jy - jp;
  leapJ += div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;
  if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
  let leap = mod(mod(n + 1, 33) - 1, 4);
  if (leap === -1) leap = 4;
  return { leap, gy, march };
}
function g2d(gy, gm, gd) {
  let d = div((gy + div(gm - 8, 6) + 100100) * 1461, 4) + div(153 * mod(gm + 9, 12) + 2, 5) + gd - 34840408;
  return d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
}
function d2g(jdn) {
  let j = 4 * jdn + 139361631;
  j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = div(mod(j, 1461), 4) * 5 + 308;
  const gd = div(mod(i, 153), 5) + 1;
  const gm = mod(div(i, 153), 12) + 1;
  const gy = div(j, 1461) - 100100 + div(8 - gm, 6);
  return { gy, gm, gd };
}
function j2d(jy, jm, jd) {
  const r = jalCal(jy);
  return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
}
function d2j(jdn) {
  const gy = d2g(jdn).gy;
  let jy = gy - 621;
  const r = jalCal(jy);
  let k = jdn - g2d(gy, 3, r.march);
  if (k >= 0) {
    if (k <= 185) return { jy, jm: 1 + div(k, 31), jd: mod(k, 31) + 1 };
    k -= 186;
  } else {
    jy -= 1; k += 179;
    if (r.leap === 1) k += 1;
  }
  return { jy, jm: 7 + div(k, 30), jd: mod(k, 30) + 1 };
}
const pad = (n) => String(n).padStart(2, '0');
const parseIso = (iso) => iso.split('-').map(Number);

/** 'YYYY-MM-DD' (Gregorian) -> {jy, jm, jd} */
export function isoToJalali(iso) { const [y, m, d] = parseIso(iso); return d2j(g2d(y, m, d)); }
/** Jalali -> 'YYYY-MM-DD' (Gregorian) */
export function jalaliToIso(jy, jm, jd) { const g = d2g(j2d(jy, jm, jd)); return `${g.gy}-${pad(g.gm)}-${pad(g.gd)}`; }
export function isLeapJalaliYear(jy) { return jalCal(jy).leap === 0; }
export function jalaliMonthLength(jy, jm) { return jm <= 6 ? 31 : jm <= 11 ? 30 : (isLeapJalaliYear(jy) ? 30 : 29); }
/** Report month key, e.g. '1405-09' */
export function monthKeyOf(iso) { const { jy, jm } = isoToJalali(iso); return `${jy}-${pad(jm)}`; }
/** First and last ISO date of a Jalali month key (inclusive). */
export function monthRange(monthKey) {
  const [jy, jm] = monthKey.split('-').map(Number);
  return { start: jalaliToIso(jy, jm, 1), end: jalaliToIso(jy, jm, jalaliMonthLength(jy, jm)) };
}
/** Shift a month key by n months (n may be negative). */
export function addMonths(monthKey, n) {
  const [jy, jm] = monthKey.split('-').map(Number);
  const t = jy * 12 + (jm - 1) + n;
  return `${Math.floor(t / 12)}-${pad((t % 12 + 12) % 12 + 1)}`;
}
/** Today's ISO date in the device's local time zone. */
export function todayIso(now = new Date()) { return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`; }
/** Add days to an ISO date. */
export function addDays(iso, n) { const g = d2g(g2d(...parseIso(iso)) + n); return `${g.gy}-${pad(g.gm)}-${pad(g.gd)}`; }

export const JALALI_MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
const FA = '۰۱۲۳۴۵۶۷۸۹';
export const toFaDigits = (s) => String(s).replace(/[0-9]/g, (d) => FA[d]);
/** '1405-09' -> 'آذر ۱۴۰۵' */
export function formatMonthKey(monthKey) { const [jy, jm] = monthKey.split('-').map(Number); return `${JALALI_MONTHS[jm - 1]} ${toFaDigits(jy)}`; }
/** ISO -> '۱۳ آذر ۱۴۰۵' */
export function formatJalali(iso, { withYear = true } = {}) {
  const { jy, jm, jd } = isoToJalali(iso);
  return `${toFaDigits(jd)} ${JALALI_MONTHS[jm - 1]}${withYear ? ' ' + toFaDigits(jy) : ''}`;
}
