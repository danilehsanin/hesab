// Real-estate projects ("فایل"/پروژه): purchase, units, costs, sales, partners and their shares. Owner: thread A.
// Additive to the T-contract: three extra store kinds (RE_KINDS); ledger/report ignore them.
// Link to net worth: each project has an `accountId` (kind 'property', non-liquid) whose value is kept equal to
// MY share of the project's equity by syncProjectValuation() (a dated Valuation). My own cash in/out of a project
// is a normal transfer between a liquid account and that project account, so liquidity stays correct.
//
// @typedef {Base & {
//   name: string, status: 'land'|'building'|'selling'|'done', currency: string,   // amounts in this currency
//   location?: string, startDate?: IsoDate, totalArea?: number (m²), note?: string,
//   partners: {id: string, name: string, personId?: Id, self?: boolean, shareBp: number}[],  // shareBp: 1% = 100; sum 10000
//   accountId?: Id                       // linked 'property' account (net worth)
// }} ReProject
// @typedef {Base & { projectId: Id, name: string, area?: number, status: 'unsold'|'sold'|'kept',
//   estValue?: Units,                    // current estimated value (unsold / kept)
//   salePrice?: Units, buyer?: string, saleDate?: IsoDate, note?: string }} ReUnit
// @typedef {Base & { projectId: Id, date: IsoDate,
//   type: 'purchase'|'cost'|'sale'|'income'|'contribution'|'distribution',
//   amount: Units (>0, project currency), costCategory?: string, unitId?: Id,
//   partnerId?: string,                  // contribution/distribution: which partner put in / took out
//   txId?: Id,                           // linked transfer for MY contribution/distribution
//   note?: string }} ReEntry
import { newId } from './ids.js';

export const RE_KINDS = ['reProjects', 'reUnits', 'reEntries'];
export const RE_HARD_DELETE = ['reUnits', 'reEntries'];

export const PROJECT_STATUS = { land: 'خرید زمین', building: 'در حال ساخت', selling: 'در حال فروش', done: 'تمام‌شده' };
export const UNIT_STATUS = { unsold: 'فروش‌نرفته', sold: 'فروخته‌شده', kept: 'نگه‌داشته (سهم شرکا)' };
export const ENTRY_TYPES = {
  purchase: 'خرید ملک/زمین', cost: 'هزینه', sale: 'دریافت از فروش', income: 'درآمد دیگر (اجاره…)',
  contribution: 'آورده‌ی شریک', distribution: 'برداشت شریک',
};
export const COST_CATEGORIES = {
  permit: 'پروانه و عوارض', design: 'طراحی و نظارت', construction: 'پیمانکار و ساخت', materials: 'مصالح',
  labor: 'دستمزد', utilities: 'انشعابات', legal: 'دفترخانه و حقوقی', marketing: 'فروش و مشاور املاک', other: 'سایر',
};

export const BP = 10_000;
/** Percent (e.g. 33.33) -> basis points (3333). */
export const pctToBp = (p) => Math.round(Number(p) * 100);
export const newPartnerId = () => 'pt_' + newId();

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/**
 * Validate an entity of a RE kind. `has(kind, id)` checks existence; `currencyKnown(code)`.
 * Returns null if valid, else [field, persianMessage].
 */
export function validateRe(kind, o, { has, currencyKnown, get }) {
  const str = (v) => typeof v === 'string' && v.trim();
  const int = (v) => Number.isInteger(v);
  if (kind === 'reProjects') {
    if (!str(o.name)) return ['name', 'نام پروژه را وارد کنید'];
    if (!PROJECT_STATUS[o.status]) return ['status', 'وضعیت پروژه نامعتبر است'];
    if (!currencyKnown(o.currency)) return ['currency', 'ارز نامعتبر است'];
    if (o.startDate && !ISO_DATE.test(o.startDate)) return ['startDate', 'تاریخ نامعتبر است'];
    if (o.totalArea != null && !(Number.isFinite(o.totalArea) && o.totalArea >= 0)) return ['totalArea', 'متراژ نامعتبر است'];
    if (!Array.isArray(o.partners)) return ['partners', 'فهرست شرکا نامعتبر است'];
    if (o.partners.length) {
      const ids = new Set();
      for (const p of o.partners) {
        if (!str(p.id) || ids.has(p.id)) return ['partners', 'شناسه‌ی شریک تکراری است'];
        ids.add(p.id);
        if (!str(p.name)) return ['partners', 'نام هر شریک را وارد کنید'];
        if (!int(p.shareBp) || p.shareBp < 0 || p.shareBp > BP) return ['partners', 'سهم هر شریک باید بین ۰ تا ۱۰۰ درصد باشد'];
        if (p.personId && !has('people', p.personId)) return ['partners', 'شخص پیدا نشد'];
      }
      if (o.partners.filter((p) => p.self).length > 1) return ['partners', 'فقط یک شریک می‌تواند «خودم» باشد'];
      if (o.partners.reduce((s, p) => s + p.shareBp, 0) !== BP) return ['partners', 'جمع سهم شرکا باید ۱۰۰ درصد باشد'];
    }
    if (o.accountId && !has('accounts', o.accountId)) return ['accountId', 'حساب پیوندشده پیدا نشد'];
    return null;
  }
  if (kind === 'reUnits') {
    if (!has('reProjects', o.projectId)) return ['projectId', 'پروژه پیدا نشد'];
    if (!str(o.name)) return ['name', 'نام واحد را وارد کنید'];
    if (!UNIT_STATUS[o.status]) return ['status', 'وضعیت واحد نامعتبر است'];
    if (o.area != null && !(Number.isFinite(o.area) && o.area >= 0)) return ['area', 'متراژ نامعتبر است'];
    for (const f of ['estValue', 'salePrice']) if (o[f] != null && !(int(o[f]) && o[f] >= 0)) return [f, 'مبلغ نامعتبر است'];
    if (o.saleDate && !ISO_DATE.test(o.saleDate)) return ['saleDate', 'تاریخ نامعتبر است'];
    return null;
  }
  if (kind === 'reEntries') {
    if (!has('reProjects', o.projectId)) return ['projectId', 'پروژه پیدا نشد'];
    if (!ENTRY_TYPES[o.type]) return ['type', 'نوع ردیف نامعتبر است'];
    if (!ISO_DATE.test(o.date || '')) return ['date', 'تاریخ نامعتبر است'];
    if (!(int(o.amount) && o.amount > 0)) return ['amount', 'مبلغ باید بیشتر از صفر باشد'];
    if (o.costCategory && !COST_CATEGORIES[o.costCategory]) return ['costCategory', 'دسته‌ی هزینه نامعتبر است'];
    if (o.unitId && !has('reUnits', o.unitId)) return ['unitId', 'واحد پیدا نشد'];
    if (o.type === 'contribution' || o.type === 'distribution') {
      const proj = get('reProjects', o.projectId);
      if (!proj?.partners?.some((p) => p.id === o.partnerId)) return ['partnerId', 'شریک را انتخاب کنید'];
    }
    return null;
  }
  return ['kind', 'نوع نامعتبر'];
}

const sumBy = (arr, f) => arr.reduce((s, x) => s + f(x), 0);

/**
 * Full picture of one project at `date` (entries after `date` ignored). All money in project currency units.
 * profit:
 *   realizedProfit  = sales + otherIncome − totalCost          (cash actually in vs. spent so far)
 *   projectedProfit = realized + buyerOwed + remainingValue     (if unsold/kept units are worth their estValue)
 * equity = cash + buyerOwed + remainingValue  (= projectedProfit + Σcontributions − Σdistributions)
 * Per partner: expected = their share of totalCost; capitalBalance = contributed − expected (>0 = put in more);
 *   profitShare = share × projectedProfit; equityShare = contributed − received + profitShare (Σ = equity).
 */
export function projectSummary(snap, projectId, date = '9999-12-31') {
  const p = (snap.reProjects || []).find((x) => x.id === projectId);
  if (!p) throw new Error('Unknown project ' + projectId);
  const entries = (snap.reEntries || []).filter((e) => e.projectId === projectId && e.date <= date);
  const units = (snap.reUnits || []).filter((u) => u.projectId === projectId && !u.archived);
  const of = (t) => entries.filter((e) => e.type === t);

  const purchase = sumBy(of('purchase'), (e) => e.amount);
  const costs = sumBy(of('cost'), (e) => e.amount);
  const totalCost = purchase + costs;
  const costByCategory = {};
  for (const e of of('cost')) { const k = e.costCategory || 'other'; costByCategory[k] = (costByCategory[k] || 0) + e.amount; }
  const sales = sumBy(of('sale'), (e) => e.amount);
  const otherIncome = sumBy(of('income'), (e) => e.amount);
  const contributions = sumBy(of('contribution'), (e) => e.amount);
  const distributions = sumBy(of('distribution'), (e) => e.amount);

  const receivedByUnit = {};
  for (const e of of('sale')) if (e.unitId) receivedByUnit[e.unitId] = (receivedByUnit[e.unitId] || 0) + e.amount;
  let buyerOwed = 0, remainingValue = 0, soldPrice = 0;
  const unitRows = units.map((u) => {
    const received = receivedByUnit[u.id] || 0;
    const owed = u.status === 'sold' && u.salePrice != null ? Math.max(0, u.salePrice - received) : 0;
    buyerOwed += owed;
    if (u.status === 'sold') soldPrice += u.salePrice ?? received;
    else remainingValue += u.estValue || 0;
    return { ...u, received, owed };
  });
  const area = p.totalArea || sumBy(units, (u) => u.area || 0) || 0;
  const cash = contributions + sales + otherIncome - totalCost - distributions;
  const realizedProfit = sales + otherIncome - totalCost;
  const projectedProfit = realizedProfit + buyerOwed + remainingValue;
  const equity = cash + buyerOwed + remainingValue;

  const partners = (p.partners || []).map((pt) => {
    const share = pt.shareBp / BP;
    const contributed = sumBy(of('contribution').filter((e) => e.partnerId === pt.id), (e) => e.amount);
    const received = sumBy(of('distribution').filter((e) => e.partnerId === pt.id), (e) => e.amount);
    const expected = Math.round(totalCost * share);
    const profitShare = Math.round(projectedProfit * share);
    return { ...pt, share, contributed, received, expected, capitalBalance: contributed - expected,
      realizedProfitShare: Math.round(realizedProfit * share), profitShare, equityShare: contributed - received + profitShare };
  });
  const me = partners.find((x) => x.self) || null;
  // Solo project (no partners): everything is mine.
  const myShare = p.partners?.length ? (me ? me.share : 0) : 1;
  const myEquity = p.partners?.length ? (me ? me.equityShare : 0) : equity;

  return {
    project: p, currency: p.currency,
    purchase, costs, totalCost, costByCategory, sales, otherIncome, contributions, distributions,
    cash, buyerOwed, remainingValue, soldPrice, realizedProfit, projectedProfit, equity,
    roi: totalCost > 0 ? projectedProfit / totalCost : null,
    area, costPerM2: area > 0 ? Math.round(totalCost / area) : null,
    units: unitRows,
    unitCounts: { total: units.length, sold: units.filter((u) => u.status === 'sold').length,
      unsold: units.filter((u) => u.status === 'unsold').length, kept: units.filter((u) => u.status === 'kept').length },
    partners, me, myShare, myEquity, myProfit: p.partners?.length ? (me ? me.profitShare : 0) : projectedProfit,
  };
}

/** Summaries of all active projects + totals of MY equity/profit per currency. */
export function portfolio(snap, date) {
  const items = (snap.reProjects || []).filter((p) => !p.archived).map((p) => projectSummary(snap, p.id, date));
  const totals = {};
  for (const s of items) {
    const t = (totals[s.currency] ||= { myEquity: 0, myProfit: 0, totalCost: 0 });
    t.myEquity += s.myEquity; t.myProfit += s.myProfit; t.totalCost += s.totalCost;
  }
  return { items, totals };
}

/**
 * Keep the linked account's value = my equity in the project (a Valuation dated `date`, one per day, updated in place).
 * Call after any change to a project, its units or entries. No-op if the project has no linked account.
 */
export async function syncProjectValuation(store, projectId, date) {
  const p = store.get('reProjects', projectId);
  if (!p?.accountId || !store.get('accounts', p.accountId)) return null;
  const s = projectSummary(store.snapshot(), projectId);
  const existing = store.list('valuations').find((v) => v.accountId === p.accountId && v.date === date && v.reAuto);
  if (existing && existing.amount === s.myEquity) return existing;
  return store.put('valuations', { ...(existing ? { id: existing.id } : {}), accountId: p.accountId, date, amount: s.myEquity, reAuto: true, note: 'ارزش سهم من از پروژه' });
}
