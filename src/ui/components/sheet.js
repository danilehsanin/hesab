import { h } from '../dom.js';
import { icon } from '../icons.js';

/** Bottom sheet. Returns {el, body, close}. onClose is called once. */
export function openSheet(title, build, { onClose } = {}) {
  const backdrop = h('div', { class: 'backdrop' });
  const body = h('div');
  const sheet = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'grab' }),
    h('h3', null, title, h('button', { class: 'icon-btn ghost', 'aria-label': 'بستن', onclick: () => close() }, icon('close'))),
    body);
  let closed = false;
  function close() {
    if (closed) return; closed = true;
    sheet.style.transition = 'transform .2s ease'; sheet.style.transform = 'translateY(100%)';
    backdrop.style.transition = 'opacity .2s'; backdrop.style.opacity = '0';
    setTimeout(() => { sheet.remove(); backdrop.remove(); }, 200);
    onClose?.();
  }
  backdrop.addEventListener('click', close);
  document.body.append(backdrop, sheet);
  build(body, close);
  return { el: sheet, body, close };
}

let toastTimer;
export function toast(msg, action) {
  document.querySelector('.toast')?.remove(); clearTimeout(toastTimer);
  const t = h('div', { class: 'toast', role: 'status' }, msg,
    action && h('button', { onclick: () => { t.remove(); action.fn(); } }, action.label));
  document.body.append(t);
  toastTimer = setTimeout(() => t.remove(), action ? 5000 : 2600);
}

/** Confirm sheet; resolves true/false. */
export function confirmSheet(title, text, okLabel = 'تأیید', danger = false) {
  return new Promise((res) => {
    let done = false;
    const s = openSheet(title, (b, close) => {
      b.append(h('p', { class: 'muted', style: { margin: '0 4px 18px' } }, text),
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn', onclick: () => { done = true; res(false); close(); } }, 'انصراف'),
          h('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), onclick: () => { done = true; res(true); close(); } }, okLabel)));
    }, { onClose: () => { if (!done) res(false); } });
    return s;
  });
}
