import { h } from '../dom.js';
import { APP_VERSION, BUILT_AT } from '../../core/version.js';
import { archivedItems, restoreArchived } from '../../core/restore.js';
import { icon } from '../icons.js';
import { date as fdate, fa } from '../fmt.js';
import { openSheet, toast, confirmSheet } from '../components/sheet.js';
import { field, textInput, select, seg } from '../components/forms.js';
import { saveFile } from '../components/save-file.js';
import { daysBetween } from '../fmt.js';

const row = (ic, title, sub, onclick, end) => h('button', { class: 'row', onclick }, h('div', { class: 'ico' }, icon(ic)),
  h('div', { class: 'main' }, h('div', { class: 't' }, title), sub && h('div', { class: 's' }, sub)), end || icon('chevron'));

export const settingsScreen = {
  id: 'settings', title: 'تنظیمات',
  render(c, ctx) {
    const s = ctx.settings(); const today = ctx.today();
    const days = s.lastBackupAt ? daysBetween(s.lastBackupAt.slice(0, 10), today) : null;
    c.append(h('div', { class: 'topbar' }, h('button', { class: 'icon-btn back-btn', 'aria-label': 'بازگشت', onclick: () => ctx.back('home') }, icon('back')), h('h1', { style: { flex: 1 } }, 'تنظیمات')));
    if (ctx.mode === 'demo') c.append(h('div', { class: 'alert info' }, icon('shield'), h('div', { class: 'main' }, h('b', null, 'نسخه‌ی نمایشی'), 'بکاپ و رمزگذاری در نسخه‌ی اصلی فعال است.')));

    c.append(h('div', { class: 'card flat' },
      h('div', { class: 'kv' }, h('span', { class: 'muted' }, 'نسخه‌ی اپ'), h('b', { class: 'num', dir: 'ltr' }, APP_VERSION)),
      BUILT_AT && h('div', { class: 'kv' }, h('span', { class: 'muted' }, 'ساخته‌شده'), h('b', { class: 'num' }, fdate(BUILT_AT.slice(0, 10)))),
      h('button', { class: 'btn sm', style: { marginTop: '8px' }, onclick: async () => {
        // Force-refresh the app files only (data in IndexedDB is not touched).
        try {
          for (const r of await (navigator.serviceWorker?.getRegistrations?.() || [])) await r.unregister();
          for (const k of await (globalThis.caches?.keys?.() || [])) await caches.delete(k);
        } catch {}
        location.reload();
      } }, 'به‌روزرسانی اجباری اپ (داده‌ها دست‌نخورده)')));
    c.append(h('div', { class: 'section-title' }, 'بکاپ'));
    c.append(h('div', { class: 'list' },
      row('download', 'گرفتن بکاپ رمزگذاری‌شده', days === null ? 'هنوز بکاپی گرفته نشده' : 'آخرین بکاپ: ' + fdate(s.lastBackupAt.slice(0, 10)) + (days > 7 ? ` (${fa(days)} روز پیش)` : ''), () => doBackup(ctx),
        days === null || days > 7 ? h('span', { class: 'badge warn' }, 'لازم') : icon('chevron')),
      row('upload', 'بازگردانی از بکاپ', 'جایگزینی داده‌ها با یک فایل بکاپ', () => restoreSheet(ctx)),
      row('list', 'خروجی اکسل (CSV)', 'همه‌ی تراکنش‌ها، قابل باز شدن در Excel', () => exportCsv(ctx))));

    c.append(h('div', { class: 'list' }, row('list', 'حذف‌شده‌ها', fa(archivedItems(ctx.store).length) + ' مورد؛ بازگردانی', () => openSheet('حذف‌شده‌ها', (b, close) => {
      const items = archivedItems(ctx.store);
      if (!items.length) b.append(h('div', { class: 'card empty' }, 'چیزی حذف نشده.'));
      else b.append(h('div', { class: 'list' }, items.map((x) => h('div', { class: 'row' }, h('div', { class: 'main' }, h('div', { class: 't' }, x.name), h('div', { class: 's' }, x.label)),
        h('button', { class: 'btn sm', onclick: async () => { await restoreArchived(ctx.store, x.kind, x.id); close(); toast('بازگردانی شد'); } }, 'بازگردانی')))));
    }))));
    c.append(h('div', { class: 'section-title' }, 'دسته‌ها و منابع'));
    c.append(h('div', { class: 'list' },
      row('note', 'دسته‌های خرج و درآمد', fa(ctx.store.list('categories').length) + ' دسته', () => namesSheet(ctx, 'categories')),
      row('equity', 'منبع‌ها (شرکت‌ها، ملک‌ها)', fa(ctx.store.list('sources').length) + ' منبع', () => namesSheet(ctx, 'sources')),
      row('people', 'اشخاص', fa(ctx.store.list('people').length) + ' نفر', () => namesSheet(ctx, 'people'))));

    c.append(h('div', { class: 'section-title' }, 'امنیت و ظاهر'));
    const theme = (() => { try { return localStorage.getItem('hesab.theme') || 'auto'; } catch { return 'auto'; } })();
    c.append(h('div', { class: 'list' },
      row('lock', 'قفل کن', 'همین حالا اپ قفل شود', () => ctx.lockNow()),
      row('shield', 'تغییر رمز', 'رمز ۶ رقمی', () => pinSheet(ctx)),
      row('clock', 'قفل خودکار', `بعد از ${fa(s.autoLockMinutes ?? 2)} دقیقه در پس‌زمینه`, () => autoLockSheet(ctx))));
    c.append(h('div', { class: 'card' }, h('div', { class: 'label', style: { marginBottom: '8px' } }, 'ظاهر'),
      seg([['auto', 'خودکار'], ['light', 'روشن'], ['dark', 'تاریک']], theme, (v) => {
        try { v === 'auto' ? localStorage.removeItem('hesab.theme') : localStorage.setItem('hesab.theme', v); } catch {}
        if (v === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = v;
      })));
    c.append(h('p', { class: 'faint', style: { textAlign: 'center', fontSize: '12px', margin: '24px 0 0' } },
      'حساب · نسخه‌ی ۱ · داده‌ها فقط روی همین دستگاه و رمزگذاری‌شده‌اند.'));
  },
};

async function doBackup(ctx) {
  if (!ctx.backup?.exportEncrypted) { toast('بکاپ در نسخه‌ی نمایشی فعال نیست'); return; }
  try {
    const r = await ctx.backup.exportEncrypted(ctx.store, { markDone: false });
    const how = await saveFile(r.filename, r.blob || r.json, 'application/json', { copyText: r.text });
    if (['shared', 'downloaded', 'copied'].includes(how)) { await ctx.backup.markBackupDone(ctx.store); toast('بکاپ گرفته شد'); }
  } catch (e) { console.error(e); toast('بکاپ ناموفق: ' + (e.message || '')); }
}

async function exportCsv(ctx) {
  try {
    const m = await import('../../report/csv.js');
    const text = m.toCsv(ctx.snap());
    await saveFile(m.csvFileName ? m.csvFileName() : 'hesab.csv', text, 'text/csv;charset=utf-8');
  } catch (e) { console.error(e); toast('خروجی CSV هنوز آماده نیست'); }
}

/** Restore flow. Also used from the lock screen on a fresh device (onDone gets called after commit). */
export function restoreSheet(ctx, { onDone } = {}) {
  if (!ctx.backup?.prepareRestore) { toast('بازگردانی در نسخه‌ی نمایشی فعال نیست'); return; }
  openSheet('بازگردانی از بکاپ', (b, close) => {
    let file = null;
    const fileInp = h('input', { type: 'file', accept: '.hesab,application/json,text/plain', class: 'hidden' });
    const fileBtn = h('button', { class: 'btn block', onclick: () => fileInp.click() }, icon('upload'), 'انتخاب فایل بکاپ');
    fileInp.onchange = () => { file = fileInp.files?.[0] || null; fileBtn.lastChild.textContent = file ? file.name : 'انتخاب فایل بکاپ'; };
    const txt = h('textarea', { class: 'input', placeholder: 'یا متن بکاپ (HESAB1:…) را اینجا بچسبان', style: { direction: 'ltr', fontSize: '12px' } });
    const pin = h('input', { class: 'input num', inputmode: 'numeric', type: 'password', maxLength: 6, placeholder: '••••••', autocomplete: 'off' });
    const out = h('div');
    b.append(h('p', { class: 'muted', style: { margin: '0 4px 14px', fontSize: '14px' } }, 'همه‌ی داده‌های فعلی با داده‌ی بکاپ جایگزین می‌شود. قبلش از داده‌ی فعلی یک بکاپ ایمنی می‌گیریم.'),
      fileInp, fileBtn, h('div', { style: { height: '10px' } }), txt, h('div', { style: { height: '12px' } }),
      field('رمز زمان گرفتن آن بکاپ', pin), out,
      h('button', { class: 'btn primary block', onclick: async (e) => {
        const input = file || txt.value.trim(); if (!input) { toast('فایل یا متن بکاپ را بده'); return; }
        if (!pin.value) { toast('رمز را وارد کن'); return; }
        e.currentTarget.disabled = true; const btn = e.currentTarget;
        const r = await ctx.backup.prepareRestore(ctx.store, input, pin.value);
        btn.disabled = false;
        if (!r.ok) { toast(r.error); return; }
        btn.remove();
        const counts = r.info.counts ? Object.entries(r.info.counts).filter(([, n]) => n).map(([k, n]) => `${fa(n)} ${({ transactions: 'تراکنش', accounts: 'حساب' })[k] || k}`).slice(0, 3).join('، ') : '';
        const commitBtn = h('button', { class: 'btn primary block', disabled: !!r.safetyBackup, onclick: async () => {
          if (!(await confirmSheet('جایگزینی داده‌ها', 'داده‌های فعلی با بکاپ جایگزین شود؟', 'جایگزین کن', true))) return;
          try { await r.commit(); close(); toast('بازگردانی شد'); ctx.invalidate?.(); onDone?.(); } catch (er) { toast(er.message || 'خطا'); }
        } }, 'جایگزین کن');
        out.append(h('div', { class: 'card flat' }, h('b', null, 'بکاپ معتبر است'), h('div', { class: 'muted', style: { fontSize: '13px' } }, 'تاریخ: ' + fdate(r.info.createdAt.slice(0, 10)) + (counts ? ' · ' + counts : ''))));
        if (r.safetyBackup) {
          out.append(h('button', { class: 'btn block', style: { marginBottom: '10px' }, onclick: async () => {
            const sb = r.safetyBackup; const how = await saveFile(sb.filename.replace('.hesab', '-before-restore.hesab'), sb.blob || sb.json, 'application/json', { copyText: sb.text });
            if (['shared', 'downloaded', 'copied'].includes(how)) { commitBtn.disabled = false; toast('بکاپ ایمنی ذخیره شد'); }
          } }, icon('download'), '۱. ذخیره‌ی بکاپ ایمنی از داده‌ی فعلی'));
          commitBtn.textContent = '۲. جایگزین کن';
        }
        out.append(commitBtn);
      } }, 'بررسی بکاپ'));
  });
}

function pinSheet(ctx) {
  openSheet('تغییر رمز', (b, close) => {
    const mk = (ph) => h('input', { class: 'input num', inputmode: 'numeric', type: 'password', maxLength: 6, placeholder: ph, autocomplete: 'off' });
    const o = mk('رمز فعلی'), n1 = mk('رمز جدید ۶ رقمی'), n2 = mk('تکرار رمز جدید');
    b.append(field('رمز فعلی', o), field('رمز جدید', n1), field('تکرار', n2),
      h('p', { class: 'hint', style: { marginBottom: '12px' } }, 'بکاپ‌های قبلی همچنان با رمز قبلی باز می‌شوند.'),
      h('button', { class: 'btn primary block', onclick: async () => {
        if (!/^[0-9۰-۹]{6}$/.test(n1.value)) { toast('رمز جدید باید ۶ رقم باشد'); return; }
        if (n1.value !== n2.value) { toast('تکرار رمز یکی نیست'); return; }
        try { const ok = await ctx.store.changePin(o.value, n1.value); if (!ok) { toast('رمز فعلی درست نیست'); return; } close(); toast('رمز عوض شد'); } catch (e) { toast(e.message); }
      } }, 'ذخیره'));
  });
}
function autoLockSheet(ctx) {
  openSheet('قفل خودکار', (b, close) => {
    const cur = ctx.settings().autoLockMinutes ?? 2;
    const sel = select([1, 2, 5, 15].map((m) => [String(m), fa(m) + ' دقیقه']), String(cur));
    b.append(field('بعد از چند دقیقه در پس‌زمینه', sel), h('button', { class: 'btn primary block', onclick: async () => { await ctx.store.setSettings({ autoLockMinutes: Number(sel.value) }); close(); toast('ذخیره شد'); } }, 'ذخیره'));
  });
}

const NAMES = { categories: 'دسته‌ها', sources: 'منبع‌ها', people: 'اشخاص' };
function namesSheet(ctx, kind) {
  openSheet(NAMES[kind], (b) => {
    const listEl = h('div', { class: 'list' });
    let ctype = 'expense';
    const paint = () => {
      let items = ctx.store.list(kind); if (kind === 'categories') items = items.filter((x) => x.type === ctype);
      listEl.replaceChildren(...(items.length ? items.map((x) => h('button', { class: 'row', onclick: () => editName(x) },
        h('div', { class: 'main' }, h('div', { class: 't' }, x.name)), icon('chevron'))) : [h('div', { class: 'empty' }, 'خالی')]));
    };
    const editName = (x) => openSheet('ویرایش', (bb, close) => {
      const inp = textInput(x.name);
      bb.append(field('نام', inp), h('div', { class: 'btn-row' },
        h('button', { class: 'btn danger', onclick: async () => { await ctx.store.remove(kind, x.id); close(); paint(); toast('آرشیو شد'); } }, 'حذف'),
        h('button', { class: 'btn primary', onclick: async () => { const n = inp.value.trim(); if (!n) return; await ctx.store.put(kind, { ...x, name: n }); close(); paint(); } }, 'ذخیره')));
    });
    const inp = textInput('', 'نام جدید');
    const typeSel = kind === 'categories' ? seg([['expense', 'خرج'], ['income', 'درآمد']], ctype, (v) => { ctype = v; paint(); }) : null;
    const kindSel = kind === 'sources' ? select([['company', 'شرکت / واحد'], ['property', 'ملک'], ['job', 'شغل'], ['other', 'سایر']], 'company') : null;
    b.append(typeSel && h('div', { class: 'field' }, typeSel), listEl, h('div', { style: { height: '14px' } }),
      h('div', { style: { display: 'flex', gap: '8px' } }, inp, h('button', { class: 'btn primary', onclick: async () => {
        const n = inp.value.trim(); if (!n) return;
        const obj = { name: n }; if (kind === 'categories') obj.type = ctype; if (kind === 'sources') obj.kind = kindSel.value;
        try { await ctx.store.put(kind, obj); inp.value = ''; paint(); } catch (e) { toast(e.message); }
      } }, 'افزودن')), kindSel && h('div', { style: { marginTop: '8px' } }, kindSel));
    paint();
  });
}
