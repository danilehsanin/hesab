// Small dependency-free SVG charts (thread C). Colors come from CSS custom properties so light/dark just work.
// Every chart function renders into `el`, re-renders on resize, and returns a cleanup function.
// B may import `lineChart` for the home net-worth trend.

const NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}, text) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) n.setAttribute(k, v);
  if (text !== undefined) n.textContent = text;
  return n;
};

const FA = '۰۱۲۳۴۵۶۷۸۹';
const fa = (s) => String(s).replace(/[0-9]/g, (d) => FA[d]).replace(/\./g, '٫');
/** Compact Persian number for axes: 12_500_000 -> '۱۲٫۵ م' ; 1_200_000_000 -> '۱٫۲ میلیارد' */
export function compactFa(n) {
  const a = Math.abs(n), sign = n < 0 ? '−' : '';
  const f = (v) => fa(v >= 100 ? Math.round(v) : Math.round(v * 10) / 10);
  if (a >= 1e9) return sign + f(a / 1e9) + ' میلیارد';
  if (a >= 1e6) return sign + f(a / 1e6) + ' میلیون';
  if (a >= 1e3) return sign + f(a / 1e3) + ' هزار';
  return sign + fa(Math.round(a));
}

/** Nice axis max: 1, 2, 2.5, 5 x 10^k */
function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

function mount(el, draw) {
  let last = -1;
  const run = () => {
    const w = Math.round(el.clientWidth || el.getBoundingClientRect().width || 320);
    if (w === last) return;
    last = w;
    el.replaceChildren(draw(w));
  };
  run();
  if (typeof ResizeObserver === 'undefined') return () => {};
  const ro = new ResizeObserver(() => run());
  ro.observe(el);
  return () => ro.disconnect();
}

/**
 * Vertical grouped column chart.
 * rows: [{label, values:[number,...]}]; opts: {series:[{name, color}], height=180, format=compactFa, highlight?:index}
 */
export function barChart(el, rows, opts = {}) {
  const { series = [{ name: '', color: 'var(--chart-1)' }], height = 180, format = compactFa, highlight } = opts;
  return mount(el, (w) => {
    const padTop = 12, padBottom = 26, axisW = 58;
    const h = height, plotW = Math.max(60, w - axisW), plotH = h - padTop - padBottom;
    const max = niceMax(Math.max(0, ...rows.flatMap((r) => r.values)));
    const svg = svgEl('svg', { width: w, height: h, viewBox: `0 0 ${w} ${h}`, role: 'img', class: 'rc-svg', direction: 'ltr',
      'aria-label': opts.ariaLabel || rows.map((r) => `${r.label}: ${r.values.map(format).join(' / ')}`).join('، ') });
    // RTL: axis labels on the right, columns flow right-to-left (oldest at right).
    for (let i = 0; i <= 2; i++) {
      const v = (max * i) / 2, y = padTop + plotH - (plotH * i) / 2;
      svg.append(svgEl('line', { x1: 0, x2: plotW, y1: y, y2: y, class: i === 0 ? 'rc-base' : 'rc-grid' }));
      svg.append(svgEl('text', { x: w - 2, y: y + 4, 'text-anchor': 'start', direction: 'rtl', class: 'rc-axis' }, i === 0 ? '۰' : format(v)));
    }
    const n = rows.length || 1, slot = plotW / n, gap = Math.min(10, slot * 0.25);
    const bw = Math.max(3, Math.min(22, (slot - gap * 2) / series.length - 2));
    rows.forEach((r, i) => {
      const cx = plotW - slot * (i + 0.5);
      const groupW = series.length * bw + (series.length - 1) * 2;
      r.values.forEach((v, j) => {
        const bh = max ? Math.max(v > 0 ? 2 : 0, (plotH * v) / max) : 0;
        const x = cx + groupW / 2 - (j + 1) * bw - j * 2;
        const rect = svgEl('rect', { x, y: padTop + plotH - bh, width: bw, height: bh, rx: Math.min(4, bw / 2),
          fill: series[j]?.color, class: highlight === undefined || highlight === i ? '' : 'rc-dim' });
        rect.append(svgEl('title', {}, `${r.label} · ${series[j]?.name || ''}: ${format(v)}`));
        svg.append(rect);
      });
      svg.append(svgEl('text', { x: cx, y: h - 8, 'text-anchor': 'middle', direction: 'rtl', class: 'rc-label' + (highlight === i ? ' rc-strong' : '') }, r.label));
    });
    return svg;
  });
}

/**
 * Line/area chart. points: [{label, value}] oldest first; opts: {color, height=140, format, showLabels=true}
 * Draws right-to-left (oldest at right) to match RTL reading.
 */
export function lineChart(el, points, opts = {}) {
  const { color = 'var(--chart-1)', height = 140, format = compactFa, showLabels = true } = opts;
  return mount(el, (w) => {
    const padTop = 14, padBottom = showLabels ? 24 : 6, padX = 8;
    const h = height, plotH = h - padTop - padBottom, plotW = w - padX * 2;
    const vals = points.map((p) => p.value);
    let lo = Math.min(0, ...vals), hi = Math.max(...vals, 1);
    if (hi === lo) hi = lo + 1;
    const X = (i) => padX + plotW - (points.length <= 1 ? plotW / 2 : (plotW * i) / (points.length - 1));
    const Y = (v) => padTop + plotH - ((v - lo) / (hi - lo)) * plotH;
    const svg = svgEl('svg', { width: w, height: h, viewBox: `0 0 ${w} ${h}`, role: 'img', class: 'rc-svg', direction: 'ltr',
      'aria-label': opts.ariaLabel || points.map((p) => `${p.label}: ${format(p.value)}`).join('، ') });
    if (lo < 0) svg.append(svgEl('line', { x1: padX, x2: w - padX, y1: Y(0), y2: Y(0), class: 'rc-grid' }));
    if (points.length) {
      const d = points.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(p.value).toFixed(1)}`).join('');
      const base = Y(Math.max(lo, 0));
      svg.append(svgEl('path', { d: `${d}L${X(points.length - 1).toFixed(1)},${base}L${X(0).toFixed(1)},${base}Z`, fill: color, class: 'rc-area' }));
      svg.append(svgEl('path', { d, fill: 'none', stroke: color, 'stroke-width': 2.25, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
      const li = points.length - 1;
      svg.append(svgEl('circle', { cx: X(li), cy: Y(points[li].value), r: 4, fill: color, class: 'rc-dot' }));
      if (showLabels) {
        const step = Math.ceil(points.length / Math.max(2, Math.floor(plotW / 56)));
        points.forEach((p, i) => {
          if ((li - i) % step) return;
          svg.append(svgEl('text', { x: X(i), y: h - 6, 'text-anchor': 'middle', direction: 'rtl', class: 'rc-label' }, p.label));
        });
      }
    }
    return svg;
  });
}

/** Default chart CSS (scoped by class names). Inject once; uses CSS vars with safe fallbacks. */
export const CHART_CSS = `
.rc-svg{display:block;overflow:visible;font-family:inherit}
.rc-grid{stroke:var(--rc-grid,rgba(127,127,127,.18));stroke-width:1}
.rc-base{stroke:var(--rc-grid-strong,rgba(127,127,127,.35));stroke-width:1}
.rc-axis{fill:var(--rc-muted,#8a8f98);font-size:10.5px}
.rc-label{fill:var(--rc-muted,#8a8f98);font-size:11px}
.rc-strong{fill:var(--rc-text,currentColor);font-weight:600}
.rc-dim{opacity:.45}
.rc-area{opacity:.12}
.rc-dot{stroke:var(--rc-bg,#fff);stroke-width:2}
`;
let injected = false;
export function ensureChartStyles(doc = document) {
  if (injected || doc.getElementById('rc-style')) return;
  const s = doc.createElement('style'); s.id = 'rc-style'; s.textContent = CHART_CSS; doc.head.append(s); injected = true;
}
