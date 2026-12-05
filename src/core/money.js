// Currencies and integer money. Pure, no deps.
// Every stored amount is an INTEGER count of the currency's minor unit (see `scale`).
// Example: USD scale 2 -> 12.50 USD stored as 1250. IRT (toman) scale 0. GOLD18 scale 3 -> grams with mg precision.
// Rates are "toman per 1 MAJOR unit" (e.g. USD rate = toman per 1 dollar).

export const BASE = 'IRT';     // all aggregation happens in toman
export const SECOND = 'USD';   // second display currency for net worth

/** Built-in currencies. Users may add custom ones (stored in `currencies`) with the same shape. */
export const CURRENCIES = {
  IRT:    { code: 'IRT',    name: 'تومان',            short: 'ت',    scale: 0 },
  USD:    { code: 'USD',    name: 'دلار',             short: '$',    scale: 2 },
  EUR:    { code: 'EUR',    name: 'یورو',             short: '€',    scale: 2 },
  AED:    { code: 'AED',    name: 'درهم',             short: 'درهم', scale: 2 },
  USDT:   { code: 'USDT',   name: 'تتر',              short: 'USDT', scale: 2 },
  GOLD18: { code: 'GOLD18', name: 'طلای ۱۸ عیار (گرم)', short: 'گرم',  scale: 3 },
  COIN:   { code: 'COIN',   name: 'سکه امامی',        short: 'سکه',  scale: 0 },
};

export function currencyOf(code, custom = []) {
  const c = CURRENCIES[code] || custom.find((x) => x.code === code);
  if (!c) throw new Error('Unknown currency ' + code);
  return c;
}
/** Major (user-facing number) -> integer minor units. */
export function toUnits(major, code, custom) { const s = currencyOf(code, custom).scale; return Math.round(Number(major) * 10 ** s); }
/** Integer minor units -> major number. */
export function fromUnits(units, code, custom) { return units / 10 ** currencyOf(code, custom).scale; }
/** Convert integer units of `code` to integer toman using rate (toman per major unit). */
export function unitsToToman(units, code, rate, custom) {
  if (code === BASE) return units;
  return Math.round(fromUnits(units, code, custom) * rate);
}

const FA = '۰۱۲۳۴۵۶۷۸۹';
/** Format a major number with thousands separators and Persian digits: 1234567 -> '۱٬۲۳۴٬۵۶۷'. */
export function formatNumber(n, maxFrac = 0) {
  const neg = n < 0;
  const [i, f] = Math.abs(n).toFixed(maxFrac).split('.');
  const grouped = i.replace(/\B(?=(\d{3})+(?!\d))/g, '٬');
  const frac = f && /[1-9]/.test(f) ? '٫' + f.replace(/0+$/, '') : '';
  return (neg ? '−' : '') + (grouped + frac).replace(/[0-9]/g, (d) => FA[d]);
}
/** Format integer units of a currency for display: formatMoney(1250,'USD') -> '۱۲٫۵ $' */
export function formatMoney(units, code = BASE, custom) {
  const c = currencyOf(code, custom);
  return `${formatNumber(fromUnits(units, code, custom), c.scale)} ${c.short}`;
}
/** Parse user input with Persian/Arabic digits and separators to a major number (NaN if invalid). */
export function parseAmount(text) {
  const s = String(text).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/[٬,\s]/g, '').replace(/[٫\/]/g, '.');
  return s === '' ? NaN : Number(s);
}
