import { h, clear, haptic } from '../dom.js';
import { icon } from '../icons.js';
import { fa } from '../fmt.js';
import { restoreSheet } from './settings.js';

const LEN = 6;
export function lockScreen(root, ctx, { initialized, onUnlocked }) {
  let pin = '', first = null, busy = false;
  const mode = initialized ? 'unlock' : 'setup';
  const title = h('h1'), msg = h('p');
  const dots = h('div', { class: 'pin-dots', 'aria-hidden': 'true' }, Array.from({ length: LEN }, () => h('i')));
  const setText = () => {
    if (mode === 'unlock') { title.textContent = 'رمز را وارد کن'; }
    else title.textContent = first ? 'دوباره همان رمز را بزن' : 'یک رمز ۶ رقمی بساز';
    if (!msg.dataset.err) msg.textContent = mode === 'setup' ? 'داده‌ها فقط روی همین گوشی و با این رمز قفل می‌شوند.' : '';
  };
  const paint = () => [...dots.children].forEach((d, i) => d.classList.toggle('on', i < pin.length));
  const fail = (text) => { msg.dataset.err = '1'; msg.textContent = text; dots.classList.add('err'); haptic(); setTimeout(() => { dots.classList.remove('err'); pin = ''; paint(); }, 420); };

  async function complete() {
    busy = true;
    try {
      if (mode === 'setup') {
        if (!first) { first = pin; pin = ''; paint(); delete msg.dataset.err; setText(); return; }
        if (first !== pin) { first = null; fail('دو رمز یکی نبودند. دوباره بساز.'); setText(); return; }
        msg.textContent = 'در حال ساخت کلید امن…';
        try { await ctx.store.setupPin(pin); }
        catch (e) { console.error(e); first = null; fail(window.isSecureContext === false ? 'این صفحه امن (https) نیست؛ رمزگذاری کار نمی‌کند.' : 'ساخت رمز ناموفق بود: ' + (e?.message || '')); setText(); return; }
        onUnlocked();
      } else {
        msg.textContent = 'در حال باز کردن…'; delete msg.dataset.err;
        let ok = false;
        try { ok = await ctx.store.unlock(pin); }
        catch (e) { fail(e?.message && /\d/.test(e.message) ? e.message : 'چند لحظه صبر کن و دوباره امتحان کن.'); return; }
        if (ok) { onUnlocked(); return; }
        let wait = 0; try { wait = (await ctx.store.pinStatus?.())?.waitMs || 0; } catch {}
        if (wait > 0) { fail(`تلاش زیاد. ${fa(Math.ceil(wait / 1000))} ثانیه صبر کن.`); countdown(wait); } else fail('رمز درست نیست.');
      }
    } finally { busy = false; }
  }
  let lockedUntil = 0, cdTimer;
  function countdown(ms) {
    lockedUntil = Date.now() + ms; clearInterval(cdTimer);
    cdTimer = setInterval(() => { const left = lockedUntil - Date.now(); if (left <= 0 || !root.contains(pad)) { clearInterval(cdTimer); msg.textContent = ''; delete msg.dataset.err; return; } msg.textContent = `تلاش زیاد. ${fa(Math.ceil(left / 1000))} ثانیه صبر کن.`; }, 500);
  }
  function press(k) {
    if (busy || Date.now() < lockedUntil) return; haptic();
    if (k === 'del') pin = pin.slice(0, -1);
    else if (pin.length < LEN) pin += k;
    paint();
    if (pin.length === LEN) setTimeout(complete, 120);
  }
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'];
  const pad = h('div', { class: 'keypad' }, keys.map((k) => k === ''
    ? h('span')
    : h('button', { class: 'key' + (k === 'del' ? ' fn' : ''), 'aria-label': k === 'del' ? 'پاک کردن' : k, onclick: () => press(k) }, k === 'del' ? icon('del') : fa(k))));
  const onKey = (e) => { if (/^[0-9]$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('del'); };
  document.addEventListener('keydown', onKey);
  const obs = new MutationObserver(() => { if (!root.contains(pad)) { document.removeEventListener('keydown', onKey); obs.disconnect(); } });
  obs.observe(root, { childList: true });

  setText();
  clear(root).append(h('div', { class: 'lock' },
    h('div', { class: 'lock-top' }, h('div', { class: 'brand' }, h('span', null, 'ح')), title, msg,
      ctx.mode === 'demo' && h('div', { class: 'demo-note' }, ctx.envProblem ? 'این مرورگر اجازه‌ی ذخیره‌ی امن نمی‌دهد؛ فقط نسخه‌ی نمایشی با داده‌ی ساختگی باز می‌شود.' : 'نسخه‌ی نمایشی با داده‌ی ساختگی؛ چیزی ذخیره نمی‌شود'),
      dots),
    h('div', { style: { width: '100%' } }, pad,
      mode === 'setup' && ctx.backup?.prepareRestore && h('button', { class: 'link', style: { display: 'block', margin: '18px auto 0', minHeight: '44px' }, onclick: () => restoreSheet(ctx, { onDone: async () => { if (!ctx.store.isUnlocked || ctx.store.isUnlocked()) onUnlocked(); else location.reload(); } }) }, 'بکاپ داری؟ بازگردانی از بکاپ'))));
}
