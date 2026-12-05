// App entry: boot core, PIN lock, shell (tab bar), routing, auto-lock.
import { h, clear } from './dom.js';
import { icon } from './icons.js';
import { loadCore, makeCtx } from './data.js';
import { parseHash, navigate } from './router.js';
import { lockScreen } from './screens/lock.js';
import { homeScreen } from './screens/home.js';
import { quickAdd } from './screens/add.js';
import { accountsScreen } from './screens/accounts.js';
import { accountScreen } from './screens/account.js';
import { txScreen } from './screens/transactions.js';
import { debtsScreen } from './screens/debts.js';
import { planScreen } from './screens/plan.js';
import { settingsScreen } from './screens/settings.js';
import { toast } from './components/sheet.js';
import { PLAN_SCREENS } from './planning/screens.js';
import { PF_SCREENS } from './portfolio/screens.js';

const root = document.getElementById('app');
let ctx, cleanup = null, unsub = null, hiddenAt = 0, prevRoute = null;

const TABS = [
  { id: 'home', label: 'خانه', icon: 'home' },
  { id: 'accounts', label: 'حساب‌ها', icon: 'wallet' },
  { id: 'add', label: 'ثبت', icon: 'plus', add: true },
  { id: 'portfolio', label: 'دارایی‌ها', icon: 'investment' },
  { id: 'report', label: 'گزارش', icon: 'chart' },
  { id: 'debts', label: 'طلب/بدهی', icon: 'people' },
];
const SCREENS = { home: homeScreen, accounts: accountsScreen, account: accountScreen, tx: txScreen, debts: debtsScreen, plan: planScreen, settings: settingsScreen, ...PLAN_SCREENS, ...PF_SCREENS };

let estateMod = null;
async function loadEstate() {
  try { const m = await import('./realestate/screen.js'); estateMod = m.realEstateScreen || m.default || null; } catch { estateMod = null; }
  ctx.hasEstate = !!estateMod; return estateMod;
}
async function reportScreen() {
  try {
    const m = await import('../report/screen.js'); const rs = m.reportScreen || m.default;
    if (rs) return { id: 'report', title: 'گزارش', render(c, ctx) {
      c.append(h('div', { class: 'topbar' }, h('h1', null, 'گزارش ماهانه'),
        h('div', { style: { display: 'flex', gap: '8px' } }, h('a', { class: 'btn sm', href: '#/budget' }, 'بودجه'), h('a', { class: 'btn sm', href: '#/annual' }, 'سالانه'))));
      const inner = h('div'); c.append(inner); return rs.render(inner, ctx);
    } };
  } catch (e) { console.warn('report', e); }
  return { id: 'report', title: 'گزارش', render(c) {
    c.append(h('div', { class: 'topbar' }, h('h1', null, 'گزارش ماهانه')),
      h('div', { class: 'card empty' }, 'گزارش ماهانه در حال آماده‌شدن است.'));
  } };
}

async function boot() {
  const theme = (() => { try { return localStorage.getItem('hesab.theme'); } catch { return null; } })();
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  const core = await loadCore();
  ctx = makeCtx(core);
  ctx.navigate = navigate;
  ctx.back = (fallback = 'home') => { if (prevRoute) history.back(); else navigate(fallback, { replace: true }); };
  ctx.lockNow = () => { try { ctx.store.lock(); } catch {} showLock(); };
  ctx.toast = toast;
  if ('serviceWorker' in navigator && core.mode === 'real' && location.protocol === 'https:' && !/claude|claudeusercontent/.test(location.hostname)) {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
      const check = () => reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
      setInterval(check, 30 * 60 * 1000);
      // A new version took over while the app was open: offer a reload (never reload on our own; input could be lost).
      let had = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) showUpdateBanner(); had = true; });
    }).catch(() => {});
  }
  showLock();
}

function showUpdateBanner() {
  if (document.getElementById('upd-banner')) return;
  const b = h('button', { id: 'upd-banner', class: 'btn primary', style: { position: 'fixed', insetInline: '12px', top: 'calc(env(safe-area-inset-top) + 8px)', zIndex: 99, boxShadow: '0 8px 24px rgba(0,0,0,.3)' }, onclick: () => location.reload() }, 'نسخه‌ی جدید آماده است؛ برای اعمال لمس کن');
  document.body.append(b);
}

async function showLock() {
  cleanup?.(); cleanup = null; unsub?.(); unsub = null;
  clear(root);
  const initialized = await ctx.store.isInitialized();
  lockScreen(root, ctx, { initialized, onUnlocked: startApp });
}

async function startApp() {
  try { await navigator.storage?.persist?.(); } catch {}
  ctx.invalidate();
  await loadEstate();
  clear(root);
  const main = h('main', { id: 'main' });
  const tabbar = h('nav', { class: 'tabbar', 'aria-label': 'منوی اصلی' }, h('div', { class: 'tabbar-inner' },
    TABS.map((t) => t.add
      ? h('button', { class: 'tab-add', 'aria-label': 'ثبت تراکنش', onclick: () => navigate('add') }, icon('plus'))
      : h('a', { class: 'tab', href: '#/' + t.id, 'data-tab': t.id }, icon(t.icon), h('span', null, t.label)))));
  root.append(main, tabbar);
  let timer;
  unsub = ctx.store.subscribe((ch) => { if (ch?.kind === '*' && ch.op === 'lock') { showLock(); return; } ctx.invalidate(); clearTimeout(timer); timer = setTimeout(() => render(true), 30); });
  if (!location.hash || location.hash === '#' || location.hash === '#/') history.replaceState(null, '', '#/home');
  render();
  // Daily automatic USD/gold rates (public numbers in, nothing out). Never blocks or breaks the app.
  import('../core/ratefeed.js').then((m) => m.syncRates(ctx.store)).then((r) => { if (r?.status === 'updated') toast('نرخ دلار و طلا به‌روز شد'); }).catch(() => {});
}

let overlay = null, lastKey = null;
async function render(fromStore = false) {
  const main = document.getElementById('main'); if (!main) return;
  const r = parseHash();
  const key = location.hash;
  if (r.name === 'add' || r.name === 'edit') {
    if (fromStore && overlay) return; // don't reset a form in progress
    overlay?.remove();
    overlay = quickAdd(ctx, { editId: r.name === 'edit' ? r.param : null, query: r.query, onDone: () => ctx.back() });
    document.body.append(overlay);
    if (!main.firstChild) renderScreen(main, { name: 'home' });
    return;
  }
  if (overlay) { overlay.remove(); overlay = null; if (fromStore === false && lastKey === key && main.firstChild) return; }
  const y = fromStore ? window.scrollY : 0;
  await renderScreen(main, r);
  if (fromStore) window.scrollTo(0, y); else window.scrollTo(0, 0);
  lastKey = key;
  document.querySelectorAll('.tab').forEach((t) => t.toggleAttribute('aria-current', false));
  const tabId = r.name === 'account' ? 'accounts' : r.name === 'estate' || r.name === 'holding' || r.name === 'cashflow' ? 'portfolio' : r.name === 'annual' || r.name === 'budget' ? 'report' : r.name;
  const cur = document.querySelector(`.tab[data-tab="${tabId}"]`); if (cur) cur.setAttribute('aria-current', 'page');
}
async function renderScreen(main, r) {
  cleanup?.(); cleanup = null;
  const scr = r.name === 'report' ? await reportScreen() : r.name === 'estate' ? (estateMod || await loadEstate() || homeScreen) : SCREENS[r.name] || homeScreen;
  const c = h('section', { class: 'screen', 'data-screen': scr.id });
  try { cleanup = scr.render(c, { ...ctx, store: ctx.store, navigate, param: r.param, query: r.query }) || null; }
  catch (e) { console.error(e); c.append(h('div', { class: 'card empty' }, 'خطا در نمایش این صفحه.')); }
  main.replaceChildren(c);
}

window.addEventListener('hashchange', () => { if (document.getElementById('main')) { prevRoute = true; render(); } });
document.addEventListener('visibilitychange', () => {
  if (!ctx || !document.getElementById('main')) return;
  if (document.hidden) hiddenAt = Date.now();
  else if (hiddenAt) {
    const mins = Number(ctx.settings().autoLockMinutes ?? 2);
    if (Date.now() - hiddenAt > mins * 60000 || (ctx.store.isUnlocked && !ctx.store.isUnlocked())) ctx.lockNow();
    hiddenAt = 0;
  }
});
boot().catch((e) => { console.error(e); root.textContent = 'خطا در بارگذاری اپ.'; });
