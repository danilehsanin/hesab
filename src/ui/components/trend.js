// Lightweight SVG area chart for the 12-month net-worth trend (home). Colors from CSS vars.
import { h } from '../dom.js';
import { JALALI_MONTHS } from '../../core/jalali.js';
import { compact } from '../fmt.js';

export function trendChart(points, { key = 'toman' } = {}) {
  const wrap = h('div');
  const box = h('div', { class: 'trend' });
  const vals = points.map((p) => p[key] ?? 0);
  const W = 320, H = 120, pad = 6;
  const min = Math.min(...vals), max = Math.max(...vals);
  const span = max - min || Math.abs(max) || 1;
  const x = (i) => (points.length === 1 ? W / 2 : (W - 2 * pad) * (1 - i / (points.length - 1)) + pad); // RTL: newest at left
  const y = (v) => H - pad - ((v - min) / span) * (H - 2 * pad - 14);
  const pts = vals.map((v, i) => [x(i), y(v)]);
  const line = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  const area = line + ` L ${pts.at(-1)[0].toFixed(1)} ${H} L ${pts[0][0].toFixed(1)} ${H} Z`;
  const id = 'g' + Math.random().toString(36).slice(2, 7);
  const svg = h('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': 'روند خالص دارایی ۱۲ ماه' });
  svg.innerHTML = `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".28"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>
    <path d="${area}" fill="url(#${id})"/>
    <path d="${line}" fill="none" stroke="var(--accent)" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`;
  const last = pts.at(-1);
  const dot = h('div', { style: { position: 'absolute', width: '10px', height: '10px', borderRadius: '50%', background: 'var(--accent)', boxShadow: '0 0 0 4px var(--accent-soft)',
    left: `calc(${(last[0] / W) * 100}% - 5px)`, top: `calc(${(last[1] / H) * 100}% - 5px)` } });
  box.append(svg, dot);
  const tip = h('div', { class: 'faint', style: { fontSize: '12px', minHeight: '18px', textAlign: 'center' } });
  box.addEventListener('pointermove', (e) => {
    const r = box.getBoundingClientRect(); const rx = ((e.clientX - r.left) / r.width) * W;
    let bi = 0, bd = 1e9; pts.forEach((p, i) => { const d = Math.abs(p[0] - rx); if (d < bd) { bd = d; bi = i; } });
    const p = points[bi]; const mk = p.monthKey.split('-');
    tip.textContent = `${JALALI_MONTHS[+mk[1] - 1]}: ${compact(vals[bi])}${key === 'toman' ? ' تومان' : ''}`;
    dot.style.left = `calc(${(pts[bi][0] / W) * 100}% - 5px)`; dot.style.top = `calc(${(pts[bi][1] / H) * 100}% - 5px)`;
  });
  box.addEventListener('pointerleave', () => { tip.textContent = ''; dot.style.left = `calc(${(last[0] / W) * 100}% - 5px)`; dot.style.top = `calc(${(last[1] / H) * 100}% - 5px)`; });
  const m = (p) => JALALI_MONTHS[+p.monthKey.split('-')[1] - 1];
  const axis = h('div', { class: 'trend-axis' }, h('span', null, m(points[0])), h('span', null, m(points[Math.floor(points.length / 2)])), h('span', null, m(points.at(-1))));
  wrap.append(box, axis, tip);
  return wrap;
}
