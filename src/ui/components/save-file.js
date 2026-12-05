// Deliver a file to the user (T5): real download where allowed; otherwise copy-as-text fallback (claude.ai artifact sandbox).
import { h } from '../dom.js';
import { openSheet, toast } from './sheet.js';

function downloadAllowed() {
  try { return window.top === window.self; } catch { return false; } // sandboxed iframes (artifact) block downloads
}
/** data: Blob | string. Opens a sheet with the best available way to save it. */
export async function saveFile(name, data, mime = 'application/octet-stream', { copyText } = {}) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  const text = copyText ?? (typeof data === 'string' ? data : await blob.text());
  // 1) Web Share with files (iOS: "Save to Files") — best on iPhone home-screen app.
  try {
    const file = new File([blob], name, { type: mime });
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: name }); return 'shared'; }
  } catch (e) { if (e?.name === 'AbortError') return 'cancelled'; }
  // 2) Plain download.
  if (downloadAllowed()) {
    const a = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    return 'downloaded';
  }
  // 3) Copy text fallback.
  return new Promise((res) => {
    openSheet('ذخیره‌ی فایل', (b, close) => {
      const ta = h('textarea', { class: 'input', readOnly: true, style: { minHeight: '140px', direction: 'ltr', fontSize: '11px', fontFamily: 'ui-monospace, monospace' } }, text);
      b.append(h('p', { class: 'muted', style: { margin: '0 4px 12px', fontSize: '14px' } },
        'در این محیط دانلود مستقیم بسته است. متن زیر را کپی کن و در Notes یا Files با نام ', h('b', null, name), ' نگه دار.'),
        ta, h('div', { style: { height: '12px' } }),
        h('button', { class: 'btn primary block', onclick: async () => {
          try { await navigator.clipboard.writeText(text); toast('کپی شد'); } catch { ta.select(); document.execCommand?.('copy'); toast('کپی شد'); }
          res('copied'); close();
        } }, 'کپی متن'));
    }, { onClose: () => res('closed') });
  });
}
