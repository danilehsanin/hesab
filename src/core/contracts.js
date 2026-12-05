// SHARED CONTRACT between core (thread A), ui (thread B) and report (thread C).
// Owned by stage 0. Change only via DECISIONS.md (add a dated entry) — all three threads depend on it.
// JSDoc typedefs + enums only. No logic here.

export const SCHEMA_VERSION = 2;   // 2 = real-estate deals (DECISIONS 2026-12-05 v4)

/** Entity collections ("kinds") held by the store. */
export const KINDS = ['accounts', 'categories', 'sources', 'people', 'transactions', 'valuations', 'rates', 'recurring', 'currencies'];

/** Account kinds. `liquid` default per kind is in ACCOUNT_KINDS[kind].liquid; user may override with account.liquid. */
export const ACCOUNT_KINDS = {
  cash:       { label: 'نقد',              liquid: true,  side: 'asset' },
  bank:       { label: 'حساب بانکی / کارت', liquid: true,  side: 'asset' },
  fund:       { label: 'صندوق',            liquid: true,  side: 'asset' },   // e.g. fixed-income fund, redeemable in days
  fx:         { label: 'ارز',              liquid: true,  side: 'asset' },
  gold:       { label: 'طلا و سکه',        liquid: false, side: 'asset' },
  crypto:     { label: 'رمزارز',           liquid: false, side: 'asset' },
  property:   { label: 'ملک',              liquid: false, side: 'asset' },
  equity:     { label: 'سهم شرکت',         liquid: false, side: 'asset' },
  investment: { label: 'سرمایه‌گذاری',     liquid: false, side: 'asset' },
  receivable: { label: 'طلب',              liquid: false, side: 'asset' },     // person owes me; needs personId
  payable:    { label: 'بدهی',             liquid: false, side: 'liability' }, // I owe; balance is stored negative
  other:      { label: 'سایر',             liquid: false, side: 'asset' },
};

export const TX_TYPES = ['income', 'expense', 'transfer'];
export const TX_STATUS = ['posted', 'planned']; // planned = future cash flow; ignored by balances, used by forecast

/**
 * @typedef {string} Id          time-sortable random id from core/ids.js newId()
 * @typedef {string} IsoDate     'YYYY-MM-DD' Gregorian, device-local date. Jalali only for display.
 * @typedef {number} Units       INTEGER minor units of a currency (see core/money.js scale)
 *
 * @typedef {Object} Base
 * @property {Id} id
 * @property {string} createdAt  ISO timestamp
 * @property {string} updatedAt  ISO timestamp
 * @property {boolean} [archived] soft delete; referenced entities are never hard-deleted
 *
 * @typedef {Base & {
 *   name: string, kind: keyof ACCOUNT_KINDS, currency: string,
 *   liquid?: boolean,          // overrides ACCOUNT_KINDS[kind].liquid
 *   personId?: Id,             // receivable/payable only
 *   dueDate?: IsoDate,         // receivable/payable only
 *   sourceId?: Id,             // equity: which company this stake is in
 *   order?: number, note?: string, color?: string
 * }} Account
 * Balance of an account = latest Valuation (<= date) + posted tx effects strictly after that valuation's date.
 * Creating an account ALWAYS creates its opening Valuation (amount may be 0).
 *
 * @typedef {Base & { accountId: Id, date: IsoDate, amount: Units, note?: string }} Valuation
 *   "This account was worth `amount` (account currency) at END of `date`." Used for opening balance,
 *   periodic revaluation of property/equity/gold, and reconciling a bank balance.
 *
 * @typedef {Base & { currency: string, date: IsoDate, tomanPerUnit: number }} Rate
 *   Manual, dated. Lookup = latest rate with date <= target; if none, earliest after (flag `estimated`).
 *
 * @typedef {Base & { name: string, kind: 'company'|'property'|'job'|'other', note?: string }} Source
 *   Company / business unit / rental property money is withdrawn from. Income tx carry sourceId.
 *
 * @typedef {Base & { name: string, type: 'expense'|'income', parentId?: Id, icon?: string, order?: number }} Category
 *
 * @typedef {Base & { name: string, phone?: string, note?: string }} Person
 *
 * @typedef {Base & {
 *   type: 'income'|'expense'|'transfer', status: 'posted'|'planned', date: IsoDate,
 *   accountId: Id, amount: Units,              // always > 0, in account's currency
 *   toAccountId?: Id, toAmount?: Units,        // transfer only; toAmount in target currency (defaults to amount if same currency)
 *   categoryId?: Id,                           // expense (required), income (optional)
 *   sourceId?: Id,                             // income from a company/unit (برداشت از شرکت)
 *   personId?: Id, note?: string,
 *   recurringId?: Id                           // set when generated from a Recurring rule
 * }} Transaction
 * Effects: income +amount on accountId; expense −amount; transfer −amount on accountId, +toAmount on toAccountId.
 * Lending money = transfer bank -> receivable account. Borrowing = transfer payable -> bank (payable goes negative).
 *
 * @typedef {Base & {
 *   template: Omit<Transaction, keyof Base|'date'|'status'|'recurringId'>,
 *   dayOfMonth: number,        // Jalali day 1..31 (clamped to month length)
 *   startMonth: string,        // Jalali month key '1405-09'
 *   endMonth?: string,
 *   mode: 'auto'|'planned',    // auto = posted on its day; planned = created as planned, user confirms
 *   lastMonth?: string         // last month generated
 * }} Recurring
 *
 * @typedef {{ code: string, name: string, short: string, scale: number }} Currency   custom currencies only
 *
 * @typedef {Object} Settings  (stored in meta, encrypted)
 * @property {Id} [lastAccountId]
 * @property {Id} [lastCategoryId]
 * @property {string} [lastBackupAt]    ISO timestamp
 * @property {number} [autoLockMinutes] default 2
 *
 * @typedef {{ [kind: string]: any[] }} Snapshot   plain arrays per kind; input of every pure ledger/report function
 */
