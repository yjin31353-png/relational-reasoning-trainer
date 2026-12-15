/**
 * 手写 SVG 图表 —— 不引第三方库，离线可用
 */

const NS = 'http://www.w3.org/2000/svg';

function el(tag, attrs = {}) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

function emptyBox(container, text) {
  container.innerHTML = '';
  const p = document.createElement('div');
  p.className = 'empty';
  p.textContent = text;
  container.appendChild(p);
}

/** 阶梯折线图（等级 / 用时趋势共用） */
export function renderLine(container, options) {
  const {
    values = [],
    color = 'var(--accent)',
    height = 138,
    unit = '',
    decimals = 0,
    minY = null,
    maxY = null,
  } = options;

  if (!values.length) {
    emptyBox(container, '还没有数据，先做几道题吧');
    return;
  }

  container.innerHTML = '';
  const W = 640;
  const H = height;
  const pad = { l: 38, r: 12, t: 14, b: 20 };

  let lo = minY ?? Math.min(...values);
  let hi = maxY ?? Math.max(...values);
  if (hi === lo) {
    hi = lo + 1;
    lo = Math.max(0, lo - 1);
  }
  const span = hi - lo;
  const labelDecimals = decimals || (span / 4 < 1 ? 1 : 0);

  const svg = el('svg', {
    viewBox: `0 0 ${W} ${H}`,
    preserveAspectRatio: 'none',
    role: 'img',
  });
  svg.style.height = `${H}px`;

  const x = (i) =>
    values.length === 1
      ? (pad.l + W - pad.r) / 2
      : pad.l + (i * (W - pad.l - pad.r)) / Math.max(1, values.length - 1);
  const y = (v) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);

  // 网格
  for (let g = 0; g <= 4; g++) {
    const gy = pad.t + ((H - pad.t - pad.b) * g) / 4;
    const val = hi - ((hi - lo) * g) / 4;
    svg.appendChild(
      el('line', {
        x1: pad.l, x2: W - pad.r, y1: gy, y2: gy,
        stroke: 'var(--line)', 'stroke-width': 1, 'stroke-dasharray': g === 4 ? '0' : '3 4',
        opacity: 0.7,
      })
    );
    const t = el('text', {
      x: pad.l - 7, y: gy + 3.5,
      'text-anchor': 'end',
      fill: 'var(--ink-3)',
      'font-size': 9.5,
      'font-family': 'inherit',
    });
    t.textContent = labelDecimals ? val.toFixed(labelDecimals) : String(Math.round(val));
    svg.appendChild(t);
  }

  // 折线
  const pts = values.map((v, i) => [x(i), y(v)]);
  const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');

  if (values.length > 1) {
    const gradId = `g${Math.random().toString(36).slice(2, 8)}`;
    const defs = el('defs');
    const grad = el('linearGradient', { id: gradId, x1: '0', y1: '0', x2: '0', y2: '1' });
    grad.appendChild(el('stop', { offset: '0%', 'stop-color': color, 'stop-opacity': '0.28' }));
    grad.appendChild(el('stop', { offset: '100%', 'stop-color': color, 'stop-opacity': '0' }));
    defs.appendChild(grad);
    svg.appendChild(defs);

    const area = `${d} L${pts[pts.length - 1][0].toFixed(1)},${(H - pad.b).toFixed(1)} L${pts[0][0].toFixed(1)},${(
      H - pad.b
    ).toFixed(1)} Z`;
    svg.appendChild(el('path', { d: area, fill: `url(#${gradId})`, stroke: 'none' }));

    svg.appendChild(
      el('path', {
        d, fill: 'none', stroke: color, 'stroke-width': 2,
        'stroke-linejoin': 'round', 'stroke-linecap': 'round',
      })
    );
  }

  // 端点
  const last = pts[pts.length - 1];
  svg.appendChild(el('circle', { cx: last[0], cy: last[1], r: 3.4, fill: color }));
  svg.appendChild(el('circle', { cx: last[0], cy: last[1], r: 7, fill: color, opacity: 0.18 }));

  // 末值标注
  const label = el('text', {
    x: Math.min(last[0], W - 26),
    y: Math.max(last[1] - 10, 10),
    'text-anchor': 'middle',
    fill: color,
    'font-size': 10,
    'font-family': 'inherit',
    style: 'font-variant-numeric: tabular-nums',
  });
  label.textContent = `${
    labelDecimals ? values[values.length - 1].toFixed(labelDecimals) : Math.round(values[values.length - 1])
  }${unit}`;
  svg.appendChild(label);

  container.appendChild(svg);
}

/**
 * 雷达图，双系列
 * axes: [{ label, primary: 0..1, secondary: 0..1 }]
 */
export function renderRadar(container, axes) {
  if (!axes.length) {
    emptyBox(container, '还没有数据');
    return;
  }
  container.innerHTML = '';

  const size = 300;
  const cx = size / 2;
  const cy = size / 2 + 4;
  const R = size * 0.33;
  const n = axes.length;
  const angle = (i) => (Math.PI * 2 * i) / n - Math.PI / 2;
  const pt = (i, r) => [cx + Math.cos(angle(i)) * R * r, cy + Math.sin(angle(i)) * R * r];

  const svg = el('svg', { viewBox: `0 0 ${size} ${size}` });
  svg.style.maxWidth = '300px';
  svg.style.height = 'auto';

  // 网格圈
  for (let ring = 1; ring <= 3; ring++) {
    const r = ring / 3;
    const pts = axes.map((_, i) => pt(i, r).join(',')).join(' ');
    svg.appendChild(
      el('polygon', {
        points: pts,
        fill: 'none',
        stroke: 'var(--line)',
        'stroke-width': ring === 3 ? 1.2 : 0.7,
        'stroke-dasharray': ring === 3 ? '0' : '3 3',
        opacity: ring === 3 ? 0.9 : 0.6,
      })
    );
  }

  // 轴线
  for (let i = 0; i < n; i++) {
    const [ax, ay] = pt(i, 1);
    svg.appendChild(el('line', { x1: cx, y1: cy, x2: ax, y2: ay, stroke: 'var(--line)', 'stroke-width': 0.7, opacity: 0.55 }));
  }

  // 数据多边形
  const drawSeries = (getter, color, fillOpacity) => {
    const pts = axes.map((a, i) => pt(i, Math.max(0.02, getter(a))).join(',')).join(' ');
    svg.appendChild(el('polygon', { points: pts, fill: color, 'fill-opacity': fillOpacity, stroke: color, 'stroke-width': 1.8, 'stroke-linejoin': 'round' }));
    for (let i = 0; i < n; i++) {
      const [px, py] = pt(i, Math.max(0.02, getter(axes[i])));
      svg.appendChild(el('circle', { cx: px, cy: py, r: 2.6, fill: color }));
    }
  };

  drawSeries((a) => a.secondary, 'var(--accent-2)', 0.12);
  drawSeries((a) => a.primary, 'var(--accent)', 0.18);

  // 轴标签
  for (let i = 0; i < n; i++) {
    const [tx, ty] = pt(i, 1.19);
    const anchor = Math.abs(tx - cx) < 6 ? 'middle' : tx > cx ? 'start' : 'end';
    const t = el('text', {
      x: tx, y: ty + 3,
      'text-anchor': anchor,
      fill: 'var(--ink-2)',
      'font-size': 10.5,
      'font-family': 'inherit',
    });
    t.textContent = axes[i].label;
    svg.appendChild(t);
  }

  container.appendChild(svg);
}

