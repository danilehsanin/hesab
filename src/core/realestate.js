// Real-estate projects ("فایل"/پروژه): purchase, units, costs, sales, partners and their shares. Owner: thread A.
// Additive to the T-contract: three extra store kinds (RE_KINDS); ledger/report ignore them.
// Link to net worth: each project has an `accountId` (kind 'property', non-liquid) whose value is kept equal to
// MY share of the project's equity by syncProjectValuation() (a dated Valuation). My own cash in/out of a project
// is a normal transfer between a liquid account and that project account, so liquidity stays correct.
//
// Deal types (v4, 2026-12-05; SCHEMA_VERSION 2): a ReProject is a "فایل" (deal). `dealType`:
//   'capital'   (default) bought with own/partner money: purchase, holding costs, sale, partners' shares, holding period & return.
//   'brokerage' no capital: only a commission (possibly split with co-brokers = `partners`), with a deal status.
//   Capital extras: estValue (current value of the single property, used when there are no units), salePrice, saleDate, buyer.
//   Brokerage extras: commissionTotal (all brokers), dealValue?, parties?, closeDate?. My expected commission = total × my share.
// @typedef {Base & {
//   name: string, dealType?: 'capital'|'brokerage', status: string, currency: string,   // amounts in this currency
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

export const DEAL_TYPES = { capital: 'خرید و فروش با سرمایه', brokerage: 'واسطه‌گری (کمیسیون)' };
// Only finalized deals are entered, so the user-facing statuses are just active vs finished.
export const CAPITAL_STATUS = { holding: 'فعال (در دست)', sold: 'فروخته‌شده' };
export const BROKERAGE_STATUS = { contract: 'فعال (کمیسیون نیامده)', closed: 'تسویه‌شده' };
// Older in-progress statuses still load (old data) but are no longer offered.
export const OLD_STATUS = { buying: 'در حال خرید', listed: 'در بازار فروش', lead: 'در مذاکره', cancelled: 'منصرف‌شده' };
// Legacy (construction-era) statuses stay valid so old data never fails validation; migration v2 maps them.
export const LEGACY_STATUS = { land: 'خرید زمین', building: 'در حال ساخت', selling: 'در حال فروش', done: 'تمام‌شده' };
export const LEGACY_STATUS_MAP = { land: 'holding', building: 'holding', selling: 'listed', done: 'sold' };
export const PROJECT_STATUS = { ...CAPITAL_STATUS, ...BROKERAGE_STATUS, ...OLD_STATUS, ...LEGACY_STATUS };
export const dealTypeOf = (p) => (p?.dealType === 'brokerage' ? 'brokerage' : 'capital');
/** Statuses that count as "closed" (no longer active) for a deal. */
export const isDealDone = (p) => ['sold', 'done', 'closed', 'cancelled'].includes(p?.status);
export const UNIT_STATUS = { unsold: 'فروش‌نرفته', sold: 'فروخته‌شده', kept: 'نگه‌داشته (سهم شرکا)' };
export const ENTRY_TYPES = {
  purchase: 'خرید ملک/زمین', cost: 'هزینه', sale: 'دریافت از فروش', income: 'درآمد دیگر (اجاره…)',
  contribution: 'آورده‌ی شریک', distribution: 'برداشت شریک', commission: 'دریافت کمیسیون',
};
export const CAPITAL_ENTRY_TYPES = ['purchase', 'cost', 'sale', 'income', 'contribution', 'distribution'];
export const BROKERAGE_ENTRY_TYPES = ['commission', 'cost'];
export const COST_CATEGORIES = {
  permit: 'پروانه و عوارض', design: 'طراحی و نظارت', construction: 'پیمانکار و ساخت', materials: 'مصالح',
  labor: 'دستمزد', utilities: 'انشعابات', legal: 'دفترخانه و حقوقی', marketing: 'فروش و مشاور املاک', other: 'سایر',
  // dealer-era categories (shown first in the UI)
  tax: 'مالیات و عوارض', transferFee: 'هزینه‌ی انتقال سند و دفترخانه', holding: 'نگهداری (قبض، شارژ، نگهبان)', interest: 'سود وام و هزینه‌ی پول', repair: 'تعمیر و بازسازی', ad: 'تبلیغ و رفت‌وآمد', overhead: 'بالاسری (دفتر، حقوق)', buyCommission: 'کمیسیون مشاور املاک (خرید)', sellCommission: 'کمیسیون مشاور املاک (فروش)',
};
export const DEAL_COST_CATEGORIES = ['buyCommission', 'sellCommission', 'transferFee', 'tax', 'repair', 'holding', 'interest', 'ad', 'other'];
export const BROKERAGE_COST_CATEGORIES = ['ad', 'legal', 'other'];

export const BP = 10_000;
/** Split `total` between partners by share; the last one takes the rounding remainder. */
export function splitByShare(total, partners) {
  let left = total;
  return partners.map((pt, i) => { const v = i === partners.length - 1 ? left : Math.round(total * pt.shareBp / BP); left -= v; return { partner: pt, amount: v }; });
}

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
    if (!str(o.name)) return ['name', 'نام فایل را وارد کنید'];
    if (!PROJECT_STATUS[o.status]) return ['status', 'وضعیت فایل نامعتبر است'];
    if (o.dealType != null && !DEAL_TYPES[o.dealType]) return ['dealType', 'نوع فایل نامعتبر است'];
    for (const f of ['estValue', 'salePrice', 'commissionTotal', 'dealValue']) if (o[f] != null && !(int(o[f]) && o[f] >= 0)) return [f, 'مبلغ نامعتبر است'];
    for (const f of ['saleDate', 'closeDate']) if (o[f] && !ISO_DATE.test(o[f])) return [f, 'تاریخ نامعتبر است'];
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
    if (o.type === 'commission' && dealTypeOf(get('reProjects', o.projectId)) !== 'brokerage') return ['type', 'کمیسیون فقط برای فایل واسطه‌گری است'];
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
  if (dealTypeOf(p) === 'brokerage') return brokerageSummary(snap, projectId, date);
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
  // Single-asset deal (no units): the property itself carries estValue / salePrice (dealer files are usually one property).
  if (!units.length) {
    if (p.status === 'sold' || p.status === 'done') {
      const price = p.salePrice ?? sales;
      soldPrice = price; buyerOwed = Math.max(0, price - sales);
    } else remainingValue = p.estValue || 0;
  }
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
  // Holding period: first purchase (or startDate) → sale date (if sold) or `date`. Annualized return needs >= 30 days.
  const firstBuy = of('purchase').map((e) => e.date).sort()[0] || p.startDate || null;
  const done = p.status === 'sold' || p.status === 'done';
  const endDate = done ? (p.saleDate || of('sale').map((e) => e.date).sort().pop() || (date < '9999' ? date : null)) : (date < '9999' ? date : null);
  const days = firstBuy && endDate ? Math.max(0, Math.round((Date.parse(endDate) - Date.parse(firstBuy)) / 86400000)) : null;
  const roi = totalCost > 0 ? projectedProfit / totalCost : null;
  const annualized = roi != null && days != null && days >= 30 && roi > -1 ? Math.pow(1 + roi, 365 / days) - 1 : null;
  // Solo project (no partners): everything is mine.
  const myShare = p.partners?.length ? (me ? me.share : 0) : 1;
  const myEquity = p.partners?.length ? (me ? me.equityShare : 0) : equity;

  return {
    project: p, currency: p.currency,
    commissionPaid: (costByCategory.buyCommission || 0) + (costByCategory.sellCommission || 0),
    purchase, costs, totalCost, costByCategory, sales, otherIncome, contributions, distributions,
    cash, buyerOwed, remainingValue, soldPrice, realizedProfit, projectedProfit, equity,
    dealType: 'capital', done, roi, days, annualized, firstBuy,
    area, costPerM2: area > 0 ? Math.round(totalCost / area) : null,
    units: unitRows,
    unitCounts: { total: units.length, sold: units.filter((u) => u.status === 'sold').length,
      unsold: units.filter((u) => u.status === 'unsold').length, kept: units.filter((u) => u.status === 'kept').length },
    partners, me, myShare, myEquity, myProfit: p.partners?.length ? (me ? me.profitShare : 0) : projectedProfit,
    myCapitalTied: done && !buyerOwed ? 0 : capitalTied(),
  };
  // My money still tied up: what I put in minus what I got back; falls back to my share of (cost − receipts) when no
  // contribution was recorded (e.g. migrated solo files).
  function capitalTied() {
    const meC = p.partners?.length ? partners.find((x) => x.self) : null;
    const sh = p.partners?.length ? (meC ? meC.share : 0) : 1;
    const put = meC ? meC.contributed - meC.received : contributions - distributions;
    if (put > 0) return put;
    return Math.max(0, Math.round(sh * (totalCost - sales - otherIncome)));
  }
}

/**
 * Brokerage file (no capital): my expected commission = commissionTotal × my share; received = Σ 'commission' entries;
 * outstanding = expected − received once the contract is signed (status contract/closed); before that it is only a forecast.
 * Same field names as the capital summary where it makes sense (myEquity = 0: no capital is tied up).
 */
export function brokerageSummary(snap, projectId, date = '9999-12-31') {
  const p = (snap.reProjects || []).find((x) => x.id === projectId);
  if (!p) throw new Error('Unknown project ' + projectId);
  const entries = (snap.reEntries || []).filter((e) => e.projectId === projectId && e.date <= date);
  const received = sumBy(entries.filter((e) => e.type === 'commission'), (e) => e.amount);
  const costs = sumBy(entries.filter((e) => e.type === 'cost'), (e) => e.amount);
  const ofB = (t) => entries.filter((e) => e.type === t);
  const partners = (p.partners || []).map((pt) => ({
    ...pt, share: pt.shareBp / BP, expected: Math.round((p.commissionTotal || 0) * pt.shareBp / BP),
    contributed: sumBy(ofB('contribution').filter((e) => e.partnerId === pt.id), (e) => e.amount),   // paid for the file out of pocket
    received: sumBy(ofB('distribution').filter((e) => e.partnerId === pt.id), (e) => e.amount),      // commission money that reached them
    realizedProfitShare: Math.round((received - costs) * pt.shareBp / BP),
  }));
  const me = partners.find((x) => x.self) || null;
  const myShare = partners.length ? (me ? me.share : 0) : 1;
  const myExpected = partners.length ? (me ? me.expected : 0) : (p.commissionTotal || 0);
  const live = p.status === 'contract' || p.status === 'closed';
  const outstanding = live ? Math.max(0, myExpected - received) : 0;
  const forecast = p.status === 'lead' ? Math.max(0, myExpected - received) : 0;
  const net = received - costs;
  return {
    project: p, currency: p.currency, dealType: 'brokerage', done: p.status === 'closed' || p.status === 'cancelled',
    buyerOwed: 0, commissionTotal: p.commissionTotal || 0, myShare, myExpected, received, outstanding, forecast, costs, net,
    partners, me, myEquity: 0, myProfit: p.status === 'cancelled' ? net : net + outstanding, realizedProfit: net,
    totalCost: costs, myCapitalTied: 0, roi: null, annualized: null, days: null,
    unitCounts: { total: 0, sold: 0, unsold: 0, kept: 0 }, units: [],
  };
}

/** Commission income I received in (from, to]: total and per Gregorian 'YYYY-MM' (callers map to Jalali), per currency. */
export function commissionIncome(snap, from, to) {
  const out = { byCurrency: {}, deals: 0 };
  const seen = new Set();
  for (const e of snap.reEntries || []) {
    if (e.type !== 'commission' || e.date <= from || e.date > to) continue;
    const p = (snap.reProjects || []).find((x) => x.id === e.projectId); if (!p) continue;
    const c = (out.byCurrency[p.currency] ||= { total: 0, entries: [] });
    c.total += e.amount; c.entries.push({ date: e.date, amount: e.amount, projectId: p.id, name: p.name });
    seen.add(p.id);
  }
  out.deals = seen.size;
  return out;
}

/** Summaries of all active deals + totals per currency: my equity/profit, capital tied, commission received/outstanding. */
export function portfolio(snap, date) {
  const items = (snap.reProjects || []).filter((p) => !p.archived).map((p) => projectSummary(snap, p.id, date));
  const totals = {};
  for (const s of items) {
    const t = (totals[s.currency] ||= { myEquity: 0, myProfit: 0, totalCost: 0, capitalTied: 0, commissionOutstanding: 0, commissionForecast: 0, commissionReceived: 0 });
    t.myEquity += s.myEquity; t.myProfit += s.myProfit; t.totalCost += s.totalCost; t.capitalTied += s.myCapitalTied || 0;
    if (s.dealType === 'brokerage') { t.commissionOutstanding += s.outstanding; t.commissionForecast += s.forecast; t.commissionReceived += s.received; }
  }
  return { items, totals };
}

/** Schema v1 -> v2: construction-era projects become own-capital deals. Pure, idempotent, never drops a field or record. */
export function migrateDealsV2(snap) {
  const out = { ...snap };
  out.reProjects = (snap.reProjects || []).map((p) => {
    const q = { ...p, dealType: p.dealType || 'capital' };
    if (LEGACY_STATUS_MAP[q.status]) { q.legacyStatus = q.legacyStatus || q.status; q.status = LEGACY_STATUS_MAP[q.status]; }
    // A solo file becomes "me 100%" so my money in/out can be tracked; values are unchanged (equity == profit when nothing was put in).
    if (!(q.partners || []).length && q.dealType === 'capital') q.partners = [{ id: 'pt_self', name: 'خودم', self: true, shareBp: BP }];
    return q;
  });
  return out;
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
