import { h } from '../dom.js';
import { icon } from '../icons.js';
import { toman, compact, usd, pct, dayParts, date as fdate, daysBetween, fa } from '../fmt.js';
import { trendChart } from '../components/trend.js';
import { txRow, txSheet } from '../components/rows.js';
import { monthKeyOf, addMonths, monthRange } from '../../core/jalali.js';
import { planAlerts, planTiles } from '../planning/screens.js';
import { pfAlerts, pfTiles } from '../portfolio/screens.js';

export const privacy = {
  get on() { try { return localStorage.getItem('hesab.privacy') === '1'; } catch { return false; } },
  set(v) { try { localStorage.setItem('hesab.privacy', v ? '1' : '0'); } catch {} document.body.classList.toggle('privacy', v); },
};

export const homeScreen = {
  id: 'home', title: 'خانه',
  render(c, ctx) {
    const today = ctx.today(); const snap = ctx.snap(); const L = ctx.ledger;
    document.body.classList.toggle('privacy', privacy.on);
    const nw = ctx.netWorth(today);
    const liq = L.liquidity(snap, today);
    const fc = L.forecast(snap, today, 30);
    const mk = monthKeyOf(today);
    let trend = []; try { trend = L.netWorthTrend(snap, mk, 12); } catch (e) { console.warn(e); }
    while (trend.length > 2 && !trend[0].toman) trend.shift(); // start the chart at the first month with data
    const prevEnd = monthRange(addMonths(mk, -1)).end;
    const prevNw = ctx.netWorth(prevEnd);
    const change = prevNw.toman ? (nw.toman - prevNw.toman) / Math.abs(prevNw.toman) : null;

    const eye = h('button', { class: 'icon-btn', 'aria-label': 'پنهان کردن مبالغ', onclick: () => { privacy.set(!privacy.on); eye.replaceChildren(icon(privacy.on ? 'eyeOff' : 'eye')); } }, icon(privacy.on ? 'eyeOff' : 'eye'));
    c.append(h('div', { class: 'topbar' },
      h('div', null, h('div', { class: 'sub' }, fdate(today)), h('h1', null, 'حساب')),
      h('div', { style: { display: 'flex', gap: '8px' } }, eye,
        h('button', { class: 'icon-btn', 'aria-label': 'تنظیمات', onclick: () => ctx.navigate('settings') }, icon('gear')))));

    // Alerts
    const s = ctx.settings();
    const daysSince = s.lastBackupAt ? daysBetween(s.lastBackupAt.slice(0, 10), today) : null;
    if (ctx.mode === 'demo') c.append(h('div', { class: 'alert info' }, icon('shield'), h('div', { class: 'main' }, h('b', null, 'نسخه‌ی نمایشی'), ctx.envProblem ? 'این محیط ذخیره‌ی امن (IndexedDB یا رمزگذاری) ندارد؛ داده‌ها ساختگی‌اند و ذخیره نمی‌شوند. اپ را مستقیم در Safari باز کن.' : 'داده‌ها ساختگی‌اند و ذخیره نمی‌شوند.')));
    else if (daysSince === null || daysSince > 7) c.append(h('button', { class: 'alert', onclick: () => ctx.navigate('settings') }, icon('warn'),
      h('div', { class: 'main' }, h('b', null, daysSince === null ? 'هنوز بکاپ نگرفته‌ای' : `${fa(daysSince)} روز از آخرین بکاپ گذشته`), 'برای امنیت داده‌ها همین حالا بکاپ بگیر.'), icon('chevron')));
    if (nw.missing?.length) c.append(h('button', { class: 'alert', onclick: () => ctx.navigate('accounts') }, icon('warn'),
      h('div', { class: 'main' }, h('b', null, 'نرخ ارز ثبت نشده'), 'برای ' + nw.missing.join('، ') + ' نرخ وارد کن تا در جمع حساب شود.'), icon('chevron')));
    c.append(...planAlerts(ctx), ...pfAlerts(ctx));

    // Hero — liquid cash
    const accs = liq.accounts.filter((x) => x.toman !== 0).sort((a, b) => b.toman - a.toman);
    const delta30 = fc.projectedLiquid - liq.liquidToman;
    c.append(h('section', { class: 'hero', 'aria-label': 'نقد در دسترس' },
      h('div', { class: 'label' }, h('span', { class: 'dot' }), 'نقد در دسترس الان'),
      h('div', { class: 'big num sens' }, toman(liq.liquidToman), h('small', null, 'تومان')),
      h('div', { class: 'words sens' }, compact(liq.liquidToman) + ' تومان'),
      accs.length > 0 && h('div', { class: 'hero-row' }, accs.map((x) => h('button', { class: 'pill', onclick: () => ctx.navigate('account/' + x.accountId) },
        h('span', null, ctx.accountName(x.accountId)), h('b', { class: 'num sens' }, compact(x.toman))))),
      h('div', { class: 'hero-foot' },
        h('span', null, 'پیش‌بینی ۳۰ روز بعد'),
        h('span', { style: { textAlign: 'end' } }, h('b', { class: 'num sens' }, compact(fc.projectedLiquid)),
          delta30 !== 0 && h('span', { class: 'num sens', style: { marginInlineStart: '8px', color: delta30 > 0 ? '#7FD6AE' : '#F29A86' } }, (delta30 > 0 ? '+' : '−') + compact(Math.abs(delta30)))))));

    // Net worth
    const nwCard = h('section', { class: 'card', 'aria-label': 'خالص دارایی' },
      h('div', { class: 'nw-top' },
        h('div', null, h('div', { class: 'label' }, 'خالص دارایی'),
          h('div', { class: 'nw-val num sens' }, compact(nw.toman), h('small', null, 'تومان')),
          h('div', { class: 'nw-usd num sens' }, usd(nw.usd))),
        change != null && h('span', { class: 'delta' + (change < 0 ? ' down' : ''), title: 'نسبت به پایان ماه قبل' }, pct(change))),
      trend.length > 2 ? h('div', { class: 'sens' }, trendChart(trend)) : h('div', { class: 'faint', style: { fontSize: '13px', margin: '10px 0 0' } }, 'نمودار روند از ماه بعد شکل می‌گیرد.'),
      h('div', { class: 'split' },
        h('div', null, h('span', { class: 'label' }, 'دارایی‌ها'), h('b', { class: 'num sens' }, compact(nw.assets))),
        h('div', null, h('span', { class: 'label' }, 'بدهی‌ها'), h('b', { class: 'num sens neg' }, compact(nw.liabilities)))));
    c.append(nwCard);
    c.append(planTiles(ctx), pfTiles(ctx));

    // Next 30 days
    c.append(h('div', { class: 'section-title' }, h('span', null, '۳۰ روز آینده'), h('a', { class: 'link', href: '#/plan' }, 'برنامه‌ریزی')));
    const tl = h('div', { class: 'card' });
    if (!fc.items.length) tl.append(h('div', { class: 'empty', style: { padding: '8px' } }, 'ورودی یا خروجی برنامه‌ریزی‌شده‌ای نداری.'),
      h('button', { class: 'btn sm block', onclick: () => ctx.navigate('add?planned=1') }, '+ افزودن ورودی/خروجی آینده'));
    else {
      tl.append(h('div', { class: 'tl' }, fc.items.slice(0, 6).map((it) => {
        const d = dayParts(it.date); const overdue = it.overdue;
        const label = it.label || (it.kind === 'planned' ? txTitleSafe(ctx, it.refId) : '') || (it.kind === 'due' ? 'سررسید' : 'برنامه');
        return h('button', { class: 'tl-item', style: { width: '100%', textAlign: 'start' }, onclick: () => {
          if (it.kind === 'planned') { const t = ctx.store.get('transactions', it.refId); if (t) txSheet(ctx, t); }
          else if (it.src === 'dues') ctx.navigate('dues');
          else if (it.kind === 'due') ctx.navigate('account/' + it.refId);
          else ctx.navigate('plan');
        } },
          h('div', { class: 'tl-date' }, h('b', { class: 'num' }, d.day), h('span', null, d.month)),
          h('div', { class: 'main' }, h('div', { class: 't', style: { fontWeight: 600 } }, label),
            h('div', { class: 's faint', style: { fontSize: '12.5px' } }, { planned: 'برنامه‌ریزی‌شده', recurring: 'ماهانه', due: 'سررسید طلب/بدهی' }[it.kind] || '', overdue && h('span', { class: 'badge neg', style: { marginInlineStart: '6px' } }, 'عقب افتاده'))),
          h('div', { class: 'amt num sens ' + (it.sign > 0 ? 'pos' : 'neg'), style: { fontWeight: 700 } }, (it.sign > 0 ? '+' : '−') + compact(it.toman)));
      })),
      h('div', { class: 'tl-end' }, h('span', { class: 'muted' }, 'نقد پیش‌بینی‌شده تا ' + fdate(fc.end, { withYear: false })), h('b', { class: 'num sens' + (fc.projectedLiquid < 0 ? ' neg' : '') }, toman(fc.projectedLiquid))));
    }
    c.append(tl);

    // Recent
    const recent = ctx.store.list('transactions').filter((t) => t.status === 'posted').sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 5);
    c.append(h('div', { class: 'section-title' }, h('span', null, 'تراکنش‌های اخیر'), h('a', { class: 'link', href: '#/tx' }, 'همه')));
    c.append(recent.length ? h('div', { class: 'list' }, recent.map((t) => txRow(ctx, t, { showDate: true })))
      : h('div', { class: 'card empty' }, 'هنوز تراکنشی ثبت نشده. دکمه‌ی + پایین صفحه را بزن.'));
  },
};
function txTitleSafe(ctx, id) { const t = ctx.store.get('transactions', id); if (!t) return ''; return t.note || ctx.categoryName(t.categoryId) || ctx.sourceName(t.sourceId) || ''; }
