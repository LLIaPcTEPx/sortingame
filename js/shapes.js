/**
 * The shapes. Every shape knows how to lay out `n` elements inside a
 * `w × h` box (`geometry`, in CSS pixels, cached) and how to paint the current
 * array (`draw`). Position always comes from the index, the value is encoded
 * by length, radius or colour, depending on the shape.
 *
 * The scene passed to `draw`:
 *   values   number[]     current array (values 1..n)
 *   css      string[]     colour of every value: css[v]
 *   done     Uint8Array   1 where the element reached its final position
 *   hiMask   Uint8Array   1 for the elements touched by the current operation
 *   hiColor  string       colour of highlighted elements
 *   dim      number       opacity of elements that are not final yet
 *   k        number       element size multiplier (Size %)
 *   angle    number       rotation in radians (Spin)
 *   glyph    string       how an element looks: a GLYPHS id (default "circle")
 *   photo    null | { canvas, cols, rows, tw, th }   picture tiles (Tiles only)
 *
 * @module shapes
 */

const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

/* ------------------------------------------------------------------ */
/* element glyphs                                                      */
/* ------------------------------------------------------------------ */

/**
 * How the elements themselves look. Every layout made of dots or of bars
 * draws this glyph; layouts whose elements are tiles, cells or wedges
 * (tiles, sunburst, rose, hex) keep their own shape.
 */
export const GLYPHS = [
  { id: 'circle', name: { ru: 'Круг', en: 'Circle' } },
  { id: 'square', name: { ru: 'Квадрат', en: 'Square' } },
  { id: 'triangle', name: { ru: 'Треугольник', en: 'Triangle' } },
  { id: 'diamond', name: { ru: 'Ромб', en: 'Diamond' } },
  { id: 'star', name: { ru: 'Звезда', en: 'Star' } },
  { id: 'hexagon', name: { ru: 'Шестиугольник', en: 'Hexagon' } },
];

export const DEFAULT_GLYPH = 'circle';

export const GLYPH_BY_ID = Object.fromEntries(GLYPHS.map((g) => [g.id, g]));

const outline = (pts) => {
  const vs = pts.map((p) => p[1]);
  return { pts, top: Math.min(...vs), bottom: Math.max(...vs) };
};

const corners = (count, radius = 1, start = -Math.PI / 2) =>
  Array.from({ length: count }, (_, k) => {
    const a = start + (k * TAU) / count;
    return [Math.cos(a) * radius, Math.sin(a) * radius];
  });

function starPoints() {
  const pts = [];
  for (let k = 0; k < 5; k++) {
    const a = -Math.PI / 2 + (k * TAU) / 5;
    pts.push([Math.cos(a) * 1.05, Math.sin(a) * 1.05 + 0.1]);
    pts.push([Math.cos(a + TAU / 10) * 0.5, Math.sin(a + TAU / 10) * 0.5 + 0.1]);
  }
  return pts;
}

/**
 * The polygonal glyphs as outlines that fit in the box [-1, 1]² — the
 * bounding box of a round dot of radius 1. A glyph therefore never reaches
 * further than a circle would, in any layout and at any size.
 */
const POLY = {
  square: outline([
    [-0.9, -0.9],
    [0.9, -0.9],
    [0.9, 0.9],
    [-0.9, 0.9],
  ]),
  triangle: outline([
    [0, -1],
    [1, 1],
    [-1, 1],
  ]),
  diamond: outline(corners(4)),
  star: outline(starPoints()),
  hexagon: outline(corners(6)),
};

/** A dot at `x, y` that a circle of radius `r` would fill. */
function fillDot(ctx, glyph, x, y, r) {
  const g = POLY[glyph];
  ctx.beginPath();
  if (!g) {
    ctx.arc(x, y, r, 0, TAU);
  } else {
    const pts = g.pts;
    ctx.moveTo(x + pts[0][0] * r, y + pts[0][1] * r);
    for (let q = 1; q < pts.length; q++) ctx.lineTo(x + pts[q][0] * r, y + pts[q][1] * r);
    ctx.closePath();
  }
  ctx.fill();
}

/**
 * The glyph stretched over a box with half-sizes `rx`, `ry` around `x, y`.
 * `c` / `sn` turn it: the local x axis then points along (c, sn).
 */
function fillBox(ctx, glyph, x, y, rx, ry, c = 1, sn = 0) {
  const pts = (POLY[glyph] || POLY.square).pts;
  ctx.beginPath();
  for (let q = 0; q < pts.length; q++) {
    const lx = pts[q][0] * rx;
    const ly = pts[q][1] * ry;
    const px = x + lx * c - ly * sn;
    const py = y + lx * sn + ly * c;
    if (q) ctx.lineTo(px, py);
    else ctx.moveTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

export const SHAPES = [
  { id: 'wheel', circular: true, name: { ru: 'Колесо', en: 'Wheel' } },
  { id: 'spiral', circular: true, name: { ru: 'Спираль', en: 'Spiral' } },
  { id: 'bars', circular: false, name: { ru: 'Столбики', en: 'Bars' } },
  { id: 'scatter', circular: false, name: { ru: 'Точки', en: 'Scatter' } },
  { id: 'ring', circular: true, name: { ru: 'Кольцо', en: 'Ring' } },
  { id: 'sunburst', circular: true, name: { ru: 'Солнце', en: 'Sunburst' } },
  { id: 'tiles', circular: false, name: { ru: 'Плитки', en: 'Tiles' } },
  { id: 'pyramid', circular: false, name: { ru: 'Пирамида', en: 'Pyramid' } },
  { id: 'diagonal', circular: false, name: { ru: 'Диагональ', en: 'Diagonal' } },
  { id: 'spectrum', circular: false, name: { ru: 'Спектр', en: 'Spectrum' } },
  { id: 'snail', circular: true, name: { ru: 'Улитка', en: 'Snail' } },
  { id: 'rose', circular: true, name: { ru: 'Роза', en: 'Rose' } },
  { id: 'heart', circular: true, name: { ru: 'Сердце', en: 'Heart' } },
  { id: 'tree', circular: false, name: { ru: 'Дерево', en: 'Tree' } },
  { id: 'hex', circular: false, name: { ru: 'Соты', en: 'Honeycomb' } },
  { id: 'star', circular: true, name: { ru: 'Звезда', en: 'Star' } },
  { id: 'infinity', circular: true, name: { ru: 'Бесконечность', en: 'Infinity' } },
  { id: 'butterfly', circular: true, name: { ru: 'Бабочка', en: 'Butterfly' } },
  { id: 'lissajous', circular: true, name: { ru: 'Лиссажу', en: 'Lissajous' } },
  { id: 'snowflake', circular: true, name: { ru: 'Снежинка', en: 'Snowflake' } },
  { id: 'donut', circular: true, name: { ru: 'Пончик', en: 'Donut' } },
  { id: 'wave', circular: false, name: { ru: 'Волна', en: 'Wave' } },
  { id: 'helix', circular: false, name: { ru: 'ДНК', en: 'DNA' } },
  { id: 'hilbert', circular: false, name: { ru: 'Гильберт', en: 'Hilbert' } },
  { id: 'hourglass', circular: false, name: { ru: 'Песочные часы', en: 'Hourglass' } },
];

export const SHAPE_BY_ID = Object.fromEntries(SHAPES.map((s) => [s.id, s]));

export function getShape(id) {
  return SHAPE_BY_ID[id] || SHAPE_BY_ID.wheel;
}

/** Columns × rows for a grid of `n` cells in a `w × h` box. */
export function gridDims(n, w, h, square = false) {
  w = Math.max(1, w);
  h = Math.max(1, h);
  const cols = square ? Math.max(1, Math.ceil(Math.sqrt(n))) : Math.max(1, Math.ceil(Math.sqrt((n * w) / h)));
  const rows = Math.max(1, Math.ceil(n / cols));
  return { cols, rows };
}

/** True when `ctx` can draw rounded rectangles with per-corner radii. */
function hasRoundRect(ctx) {
  if (typeof ctx.roundRect !== 'function') return false;
  try {
    ctx.roundRect(0, 0, 1, 1, [1, 1, 0, 0]);
    return true;
  } catch {
    return false;
  }
}

function gridGeometry(n, w, h, square) {
  const m = Math.min(w, h) * 0.03;
  const { cols, rows } = gridDims(n, w - 2 * m, h - 2 * m, square);
  const cell = Math.min((w - 2 * m) / cols, (h - 2 * m) / rows);
  return {
    n,
    cols,
    rows,
    cell,
    x0: (w - cell * cols) / 2,
    y0: (h - cell * rows) / 2,
  };
}

/**
 * Dots along a closed curve given as dense samples `px`/`py` with the running
 * length `len`: `n` points at equal steps, centred on the curve's bounding box.
 * Returns the points in curve units and how far the farthest one is from the
 * centre.
 */
function walkCurve(px, py, len, n) {
  const M = px.length - 1;
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (let j = 0; j <= M; j++) {
    if (px[j] < x0) x0 = px[j];
    if (px[j] > x1) x1 = px[j];
    if (py[j] < y0) y0 = py[j];
    if (py[j] > y1) y1 = py[j];
  }
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  const total = len[M];
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const target = ((i + 0.5) / n) * total;
    while (j < M - 1 && len[j + 1] < target) j++;
    const seg = len[j + 1] - len[j];
    const f = seg > 0 ? clamp((target - len[j]) / seg, 0, 1) : 0;
    xs[i] = px[j] + (px[j + 1] - px[j]) * f - mx;
    ys[i] = py[j] + (py[j + 1] - py[j]) * f - my;
  }
  let far = 0;
  for (let i = 0; i < n; i++) far = Math.max(far, Math.hypot(xs[i], ys[i]));
  return { xs, ys, far, total };
}

/** A round dot for a shape that lays its dots out in advance; `spin` turns the layout around its centre. */
function drawDots(ctx, g, s, kMax, spin = true) {
  const { n, cx, cy, xs, ys } = g;
  const c = spin ? Math.cos(s.angle) : 1;
  const sn = spin ? Math.sin(s.angle) : 0;
  const kk = clamp(s.k, 0.3, kMax);
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - cx;
    const dy = ys[i] - cy;
    const hi = s.hiMask[i];
    const base = g.dot * (0.72 + (0.5 * s.values[i]) / n) * kk;
    ctx.globalAlpha = hi || s.done[i] ? 1 : s.dim;
    ctx.fillStyle = hi ? s.hiColor : s.css[s.values[i]];
    fillDot(ctx, s.glyph, cx + dx * c - dy * sn, cy + dx * sn + dy * c, hi ? Math.max(base * 1.35, base + 1) : base);
  }
}

/**
 * A closed curve as dense samples `px`/`py` with the running length `len`:
 * `fn(t)` gives the point at `t` in [0, turns · 2π).
 */
function sampleCurve(fn, M, turns = 1) {
  const px = new Float64Array(M + 1);
  const py = new Float64Array(M + 1);
  const len = new Float64Array(M + 1);
  for (let j = 0; j <= M; j++) {
    const [x, y] = fn((j / M) * TAU * turns);
    px[j] = x;
    py[j] = y;
    if (j) len[j] = len[j - 1] + Math.hypot(px[j] - px[j - 1], py[j] - py[j - 1]);
  }
  return { px, py, len };
}

/**
 * Dots along such a curve, fitted into a circle around the centre of the box
 * so that the whole curve can be spun. `kMax` is the largest Size factor the
 * layout may use.
 */
function curveGeometry(curve, n, w, h, kMax = 1.4) {
  const walked = walkCurve(curve.px, curve.py, curve.len, n);
  const room = Math.max(4, Math.min(w, h) / 2 - Math.max(2, Math.min(w, h) * 0.04));
  // dot radius per unit of scale; the largest dot (Size 200 %, highlighted) is 1.22 × 1.35 × kMax of them
  const big = 1.647 * kMax;
  const perDot = (0.46 * walked.total) / n;
  let scale = (room - 1) / (walked.far + big * perDot);
  let dot = perDot * scale;
  if (dot > room * 0.16) {
    dot = room * 0.16;
    scale = walked.far > 0 ? (room - 1 - big * dot) / walked.far : 1;
  }
  const cx = w / 2;
  const cy = h / 2;
  const xs = walked.xs;
  const ys = walked.ys;
  for (let i = 0; i < n; i++) {
    xs[i] = cx + xs[i] * scale;
    ys[i] = cy + ys[i] * scale;
  }
  return { n, cx, cy, xs, ys, dot, scale };
}

/**
 * Where the `d`-th point of a Hilbert curve of the given order sits: the
 * cells of a 2^order × 2^order grid, every step one cell along the curve.
 */
function hilbertPoint(d, order) {
  let x = 0;
  let y = 0;
  for (let s = 1, t = d; s < 2 ** order; s <<= 1) {
    const rx = 1 & (t >> 1);
    const ry = 1 & (t ^ rx);
    if (ry === 0) {
      if (rx === 1) {
        x = s - 1 - x;
        y = s - 1 - y;
      }
      [x, y] = [y, x];
    }
    x += s * rx;
    y += s * ry;
    t >>= 2;
  }
  return [x, y];
}

const defs = {
  /* ---------------------------------------------------------------- */
  bars: {
    geometry(n, w, h) {
      const m = Math.min(w, h) * 0.045;
      const slot = (w - 2 * m) / n;
      return { n, x0: m, base: h - m, slot, maxH: h - 2 * m };
    },
    draw(ctx, g, s) {
      const { n, x0, base, slot, maxH } = g;
      const bw = Math.max(1, slot * clamp(0.84 * s.k, 0.15, 1));
      const off = (slot - bw) / 2;
      const r = Math.min(bw / 2, 7);
      const round = r >= 1.5 && hasRoundRect(ctx);
      const poly = POLY[s.glyph];
      for (let i = 0; i < n; i++) {
        const v = s.values[i];
        const hh = (maxH * v) / n;
        const x = x0 + i * slot + off;
        const hi = s.hiMask[i];
        ctx.globalAlpha = hi || s.done[i] ? 1 : s.dim;
        ctx.fillStyle = hi ? s.hiColor : s.css[v];
        if (poly) {
          // the glyph stands on the base line and reaches the top of the bar
          const ry = hh / (poly.bottom - poly.top);
          fillBox(ctx, s.glyph, x + bw / 2, base - poly.bottom * ry, bw / 2, ry);
        } else if (round) {
          ctx.beginPath();
          ctx.roundRect(x, base - hh, bw, hh, [r, r, 0, 0]);
          ctx.fill();
        } else {
          ctx.fillRect(x, base - hh, bw, hh);
        }
      }
    },
  },

  /* ---------------------------------------------------------------- */
  scatter: {
    geometry(n, w, h, opts) {
      return gridGeometry(n, w, h, opts && opts.square);
    },
    draw(ctx, g, s) {
      const { n, cols, cell, x0, y0 } = g;
      const r = Math.max(0.6, cell * 0.5 * clamp(0.86 * s.k, 0.2, 1));
      const rh = Math.max(r * 1.3, r + 1);
      for (let i = 0; i < n; i++) {
        const cx = x0 + ((i % cols) + 0.5) * cell;
        const cy = y0 + (Math.floor(i / cols) + 0.5) * cell;
        const hi = s.hiMask[i];
        ctx.globalAlpha = hi || s.done[i] ? 1 : s.dim;
        ctx.fillStyle = hi ? s.hiColor : s.css[s.values[i]];
        fillDot(ctx, s.glyph, cx, cy, hi ? rh : r);
      }
    },
  },

  /* ---------------------------------------------------------------- */
  tiles: {
    geometry(n, w, h, opts) {
      return gridGeometry(n, w, h, opts && opts.square);
    },
    draw(ctx, g, s) {
      const { n, cols, cell, x0, y0 } = g;
      const side = cell * clamp(0.9 * s.k, 0.2, 1);
      const off = (cell - side) / 2;
      const r = side * 0.16;
      const round = r >= 0.8 && hasRoundRect(ctx);
      const photo = s.photo;
      for (let i = 0; i < n; i++) {
        const v = s.values[i];
        const x = x0 + (i % cols) * cell + off;
        const y = y0 + Math.floor(i / cols) * cell + off;
        const hi = s.hiMask[i];
        if (photo) {
          const piece = v - 1;
          const sx = (piece % photo.cols) * photo.tw;
          const sy = Math.floor(piece / photo.cols) * photo.th;
          ctx.globalAlpha = 1;
          ctx.drawImage(photo.canvas, sx, sy, photo.tw, photo.th, x, y, side, side);
          if (hi) {
            ctx.globalAlpha = 0.6;
            ctx.fillStyle = s.hiColor;
            ctx.fillRect(x, y, side, side);
          }
          continue;
        }
        ctx.globalAlpha = hi || s.done[i] ? 1 : s.dim;
        ctx.fillStyle = hi ? s.hiColor : s.css[v];
        if (round) {
          ctx.beginPath();
          ctx.roundRect(x, y, side, side, r);
          ctx.fill();
        } else {
          ctx.fillRect(x, y, side, side);
        }
      }
    },
  },

  /* ---------------------------------------------------------------- */
  wheel: {
    geometry(n, w, h) {
      const m = Math.min(w, h) * 0.05;
      const R = Math.min(w, h) / 2 - m;
      const step = TAU / n;
      return {
        n,
        cx: w / 2,
        cy: h / 2,
        R,
        r0: R * 0.07,
        step,
        lw0: Math.min(((TAU * R) / n) * 0.82, R * 0.1),
      };
    },
    draw(ctx, g, s) {
      const { n, cx, cy, R, r0, step } = g;
      const lw = Math.max(0.75, g.lw0 * clamp(s.k, 0.25, 2));
      const lh = Math.max(lw * 1.25, lw + 1.5);
      const span = R - r0;
      const a0 = -Math.PI / 2 + s.angle;
      const poly = POLY[s.glyph];
      if (poly) {
        for (let i = 0; i < n; i++) {
          const a = a0 + i * step;
          const c = Math.cos(a);
          const sn = Math.sin(a);
          const r1 = r0 + (span * s.values[i]) / n;
          const hi = s.hiMask[i];
          ctx.globalAlpha = hi || s.done[i] ? 1 : s.dim;
          ctx.fillStyle = hi ? s.hiColor : s.css[s.values[i]];
          // the glyph is turned so that its top points outwards
          const ry = (r1 - r0) / (poly.bottom - poly.top);
          const rm = r1 + poly.top * ry;
          fillBox(ctx, s.glyph, cx + c * rm, cy + sn * rm, (hi ? lh : lw) / 2, ry, -sn, c);
        }
        return;
      }
      ctx.lineCap = lw >= 3 ? 'round' : 'butt';
      for (let i = 0; i < n; i++) {
        const a = a0 + i * step;
        const c = Math.cos(a);
        const sn = Math.sin(a);
        const r1 = r0 + (span * s.values[i]) / n;
        const hi = s.hiMask[i];
        ctx.globalAlpha = hi || s.done[i] ? 1 : s.dim;
        ctx.strokeStyle = hi ? s.hiColor : s.css[s.values[i]];
        ctx.lineWidth = hi ? lh : lw;
        ctx.beginPath();
        ctx.moveTo(cx + c * r0, cy + sn * r0);
        ctx.lineTo(cx + c * r1, cy + sn * r1);
        ctx.stroke();
      }
    },
  },

  /* ---------------------------------------------------------------- */
  ring: {
    geometry(n, w, h) {
      const m = Math.min(w, h) * 0.04;
      const outer = Math.min(w, h) / 2 - m;
      // the largest dot (Size 200 %, highlighted) must still fit inside the box
      const big = Math.min(((Math.PI * outer) / n) * 0.92, outer * 0.22);
      const R = outer - big * 2.2;
      return { n, cx: w / 2, cy: h / 2, R, r0: R * 0.24, step: TAU / n };
    },
    draw(ctx, g, s) {
      const { n, cx, cy, R, r0, step } = g;
      const span = R - r0;
      const a0 = -Math.PI / 2 + s.angle;
      const kk = clamp(s.k, 0.3, 1.7);
      for (let i = 0; i < n; i++) {
        const a = a0 + i * step;
        const r = r0 + (span * s.values[i]) / n;
        const hi = s.hiMask[i];
        const rad = Math.max(0.6, Math.min(((Math.PI * r) / n) * 0.92, R * 0.22) * kk);
        ctx.globalAlpha = hi || s.done[i] ? 1 : s.dim;
        ctx.fillStyle = hi ? s.hiColor : s.css[s.values[i]];
        fillDot(ctx, s.glyph, cx + Math.cos(a) * r, cy + Math.sin(a) * r, hi ? Math.max(rad * 1.3, rad + 1) : rad);
      }
    },
  },

  /* ---------------------------------------------------------------- */
  spiral: {
    geometry(n, w, h) {
      const m = Math.min(w, h) * 0.04;
      const R = Math.min(w, h) / 2 - m;
      const cx = w / 2;
      const cy = h / 2;
      const turns = clamp(0.0206 * n, 3, 140);
      const th1 = turns * TAU;
      const xs = new Float64Array(n);
      const ys = new Float64Array(n);
      let spacing = 0;
      for (let i = 0; i < n; i++) {
        // uniform area density: r² grows linearly with the angle
        const t = th1 * Math.sqrt((i + 0.5) / n);
        const r = R * Math.sqrt(t / th1);
        xs[i] = cx + r * Math.cos(t);
        ys[i] = cy + r * Math.sin(t);
        if (i) spacing += Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]);
      }
      let dot = n > 1 ? (spacing / (n - 1)) * 0.46 : R * 0.3;
      // shrink the whole spiral when the largest dot would leave the box
      const room = Math.min(w, h) / 2 - 2;
      dot = Math.min(dot, room * 0.18);
      const need = R + dot * 1.9;
      if (need > room) {
        const k = (room - dot * 1.9) / R;
        for (let i = 0; i < n; i++) {
          xs[i] = cx + (xs[i] - cx) * k;
          ys[i] = cy + (ys[i] - cy) * k;
        }
        dot *= k;
      }
      return { n, cx, cy, R, xs, ys, dot };
    },
    draw(ctx, g, s) {
      const { n, cx, cy, xs, ys } = g;
      const c = Math.cos(s.angle);
      const sn = Math.sin(s.angle);
      const kk = clamp(s.k, 0.3, 1.8);
      for (let i = 0; i < n; i++) {
        const dx = xs[i] - cx;
        const dy = ys[i] - cy;
        const hi = s.hiMask[i];
        const base = g.dot * (0.72 + (0.5 * s.values[i]) / n) * kk;
        ctx.globalAlpha = hi || s.done[i] ? 1 : s.dim;
        ctx.fillStyle = hi ? s.hiColor : s.css[s.values[i]];
        fillDot(ctx, s.glyph, cx + dx * c - dy * sn, cy + dx * sn + dy * c, hi ? Math.max(base * 1.35, base + 1) : base);
      }
    },
  },

  /* ---------------------------------------------------------------- */
  sunburst: {
    geometry(n, w, h) {
      const m = Math.min(w, h) * 0.05;
      const R = Math.min(w, h) / 2 - m;
      const L = clamp(Math.round(Math.sqrt(n) / 1.6), 1, 64);
      const rings = [];
      for (let j = 0; j < L; j++) {
        const start = Math.floor((n * j) / L);
        const end = Math.floor((n * (j + 1)) / L);
        const count = end - start;
        if (count <= 0) continue;
        rings.push({
          start,
          count,
          r0: R * Math.sqrt(j / L),
          r1: R * Math.sqrt((j + 1) / L),
          off: (j % 2) * 0.5 + j * 0.13,
        });
      }
      return { n, cx: w / 2, cy: h / 2, R, rings };
    },
    draw(ctx, g, s) {
      const { n, cx, cy, rings } = g;
      const a0 = -Math.PI / 2 + s.angle;
      const fill = clamp(s.k, 0.25, 1);
      for (const ring of rings) {
        const w = TAU / ring.count;
        const gap = ring.count > 1 ? w * 0.07 : 0;
        const thick = (ring.r1 - ring.r0) * fill;
        const r1 = ring.r0 + thick;
        for (let q = 0; q < ring.count; q++) {
          const i = ring.start + q;
          const hi = s.hiMask[i];
          const start = a0 + (q + ring.off) * w + gap / 2;
          const end = start + w - gap;
          ctx.globalAlpha = hi || s.done[i] ? 1 : s.dim;
          ctx.fillStyle = hi ? s.hiColor : s.css[s.values[i]];
          ctx.beginPath();
          if (ring.r0 > 0.5) {
            ctx.arc(cx, cy, r1, start, end);
            ctx.arc(cx, cy, ring.r0, end, start, true);
          } else {
            ctx.moveTo(cx, cy);
            ctx.arc(cx, cy, r1, start, end);
          }
          ctx.closePath();
          ctx.fill();
        }
      }
    },
  },

  /* ---------------------------------------------------------------- */
  pyramid: {
    geometry(n, w, h) {
      const m = Math.max(2, Math.min(w, h) * 0.03);
      // rows of 1, 2, 3 … dots
      const rows = Math.ceil((Math.sqrt(8 * n + 1) - 1) / 2);
      // the cell leaves room for the largest dot (Size 200 %, highlighted) on the outer rows
      const cell = Math.max(0.5, Math.min((w - 2 * m - 2) / (rows + 0.3), (h - 2 * m - 2) / (0.9 * rows + 0.4)));
      const rowH = cell * 0.9;
      const top = h / 2 - ((rows - 1) * rowH) / 2;
      const xs = new Float64Array(n);
      const ys = new Float64Array(n);
      let i = 0;
      for (let j = 0; j < rows && i < n; j++) {
        const count = Math.min(j + 1, n - i);
        for (let q = 0; q < count; q++, i++) {
          xs[i] = w / 2 + (q - (count - 1) / 2) * cell;
          ys[i] = top + j * rowH;
        }
      }
      return { n, rows, cell, xs, ys };
    },
    draw(ctx, g, s) {
      const { n, cell, xs, ys } = g;
      const kk = clamp(0.9 * s.k, 0.2, 1);
      for (let i = 0; i < n; i++) {
        const v = s.values[i];
        const hi = s.hiMask[i];
        const r = Math.max(0.6, cell * 0.5 * (0.45 + (0.55 * v) / n) * kk);
        ctx.globalAlpha = hi || s.done[i] ? 1 : s.dim;
        ctx.fillStyle = hi ? s.hiColor : s.css[v];
        fillDot(ctx, s.glyph, xs[i], ys[i], hi ? Math.max(r * 1.3, r + 1) : r);
      }
    },
  },

  /* ---------------------------------------------------------------- */
  diagonal: {
    geometry(n, w, h) {
      const m = Math.min(w, h) * 0.045;
      return { n, x0: m, base: h - m, slot: (w - 2 * m) / n, step: (h - 2 * m) / n };
    },
    draw(ctx, g, s) {
      const { n, x0, base, slot, step } = g;
      const r = Math.max(0.6, Math.min(slot, step) * 0.5 * clamp(0.9 * s.k, 0.2, 1));
      for (let i = 0; i < n; i++) {
        const v = s.values[i];
        const hi = s.hiMask[i];
        ctx.globalAlpha = hi || s.done[i] ? 1 : s.dim;
        ctx.fillStyle = hi ? s.hiColor : s.css[v];
        fillDot(ctx, s.glyph, x0 + (i + 0.5) * slot, base - (v - 0.5) * step, hi ? Math.max(r * 1.3, r + 1) : r);
      }
    },
  },

  /* ---------------------------------------------------------------- */
  spectrum: {
    geometry(n, w, h) {
      const m = Math.min(w, h) * 0.045;
      const slot = (w - 2 * m) / n;
      return { n, x0: m, mid: h / 2, slot, maxH: h - 2 * m };
    },
    draw(ctx, g, s) {
      const { n, x0, mid, slot, maxH } = g;
      const bw = Math.max(1, slot * clamp(0.84 * s.k, 0.15, 1));
      const off = (slot - bw) / 2;
      const r = Math.min(bw / 2, 7);
      const round = r >= 1.5 && hasRoundRect(ctx);
      const poly = POLY[s.glyph];
      for (let i = 0; i < n; i++) {
        const v = s.values[i];
        const hh = (maxH * v) / n;
        const x = x0 + i * slot + off;
        const hi = s.hiMask[i];
        ctx.globalAlpha = hi || s.done[i] ? 1 : s.dim;
        ctx.fillStyle = hi ? s.hiColor : s.css[v];
        if (poly) {
          // the glyph is centred on the middle line and fills the bar
          const ry = hh / (poly.bottom - poly.top);
          fillBox(ctx, s.glyph, x + bw / 2, mid - ((poly.top + poly.bottom) / 2) * ry, bw / 2, ry);
        } else if (round) {
          ctx.beginPath();
          ctx.roundRect(x, mid - hh / 2, bw, hh, r);
          ctx.fill();
        } else {
          ctx.fillRect(x, mid - hh / 2, bw, hh);
        }
      }
    },
  },

  /* ---------------------------------------------------------------- */
  snail: {
    geometry(n, w, h) {
      // grid units: right 1, up 1, left 2, down 2, right 3, up 3 …
      const xs = new Float64Array(n);
      const ys = new Float64Array(n);
      let x = 0;
      let y = 0;
      let i = 1;
      for (let len = 1; i < n; len += 2) {
        for (let side = 0; side < 4 && i < n; side++) {
          const steps = side < 2 ? len : len + 1;
          const dx = side === 0 ? 1 : side === 2 ? -1 : 0;
          const dy = side === 1 ? -1 : side === 3 ? 1 : 0;
          for (let q = 0; q < steps && i < n; q++, i++) {
            x += dx;
            y += dy;
            xs[i] = x;
            ys[i] = y;
          }
        }
      }
      let x0 = Infinity;
      let x1 = -Infinity;
      let y0 = Infinity;
      let y1 = -Infinity;
      for (let k = 0; k < n; k++) {
        if (xs[k] < x0) x0 = xs[k];
        if (xs[k] > x1) x1 = xs[k];
        if (ys[k] < y0) y0 = ys[k];
        if (ys[k] > y1) y1 = ys[k];
      }
      const mx = (x0 + x1) / 2;
      const my = (y0 + y1) / 2;
      const half = Math.max(x1 - x0, y1 - y0) / 2;
      // the spiral is spun around its centre, so it has to fit in a circle
      const room = Math.max(4, Math.min(w, h) / 2 - Math.max(2, Math.min(w, h) * 0.04));
      // the largest dot (Size 200 %, highlighted) adds one step to the radius
      const step = Math.max(0.5, (room - 1) / (half * Math.SQRT2 + 1));
      const cx = w / 2;
      const cy = h / 2;
      for (let k = 0; k < n; k++) {
        xs[k] = cx + (xs[k] - mx) * step;
        ys[k] = cy + (ys[k] - my) * step;
      }
      return { n, cx, cy, xs, ys, dot: step * 0.5 };
    },
    draw(ctx, g, s) {
      drawDots(ctx, g, s, 1.2);
    },
  },

  /* ---------------------------------------------------------------- */
  rose: {
    geometry(n, w, h) {
      const m = Math.min(w, h) * 0.05;
      const R = Math.min(w, h) / 2 - m;
      return { n, cx: w / 2, cy: h / 2, R, r0: R * 0.06, step: TAU / n };
    },
    draw(ctx, g, s) {
      const { n, cx, cy, R, r0, step } = g;
      const span = R - r0;
      const a0 = -Math.PI / 2 + s.angle;
      // Size narrows the wedge; a small gap always stays
      const wedge = step * 0.93 * clamp(s.k, 0.25, 1);
      for (let i = 0; i < n; i++) {
        const v = s.values[i];
        const hi = s.hiMask[i];
        const start = a0 + (i + 0.5) * step - wedge / 2;
        ctx.globalAlpha = hi || s.done[i] ? 1 : s.dim;
        ctx.fillStyle = hi ? s.hiColor : s.css[v];
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, r0 + (span * v) / n, start, start + wedge);
        ctx.closePath();
        ctx.fill();
      }
    },
  },

  /* ---------------------------------------------------------------- */
  heart: {
    geometry(n, w, h) {
      // x = 16 sin³ t, y = 13 cos t − 5 cos 2t − 2 cos 3t − cos 4t (y points up)
      const M = 720;
      const px = new Float64Array(M + 1);
      const py = new Float64Array(M + 1);
      const len = new Float64Array(M + 1);
      for (let j = 0; j <= M; j++) {
        const t = (j / M) * TAU;
        const sn = Math.sin(t);
        px[j] = 16 * sn * sn * sn;
        py[j] = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
        if (j) len[j] = len[j - 1] + Math.hypot(px[j] - px[j - 1], py[j] - py[j - 1]);
      }
      const curve = walkCurve(px, py, len, n);
      // the heart is spun around its centre, so the whole curve has to fit in a circle
      const room = Math.max(4, Math.min(w, h) / 2 - Math.max(2, Math.min(w, h) * 0.04));
      // dot radius per unit of scale; the largest dot (Size 200 %, highlighted) is 2.31 of them
      const perDot = (0.46 * curve.total) / n;
      let scale = (room - 1) / (curve.far + 2.31 * perDot);
      let dot = perDot * scale;
      if (dot > room * 0.16) {
        dot = room * 0.16;
        scale = (room - 1 - 2.31 * dot) / curve.far;
      }
      const cx = w / 2;
      const cy = h / 2;
      const xs = curve.xs;
      const ys = curve.ys;
      for (let i = 0; i < n; i++) {
        xs[i] = cx + xs[i] * scale;
        ys[i] = cy + ys[i] * scale;
      }
      return { n, cx, cy, xs, ys, dot, scale };
    },
    draw(ctx, g, s) {
      drawDots(ctx, g, s, 1.4);
    },
  },

  /* ---------------------------------------------------------------- */
  tree: {
    geometry(n, w, h) {
      const m = Math.max(2, Math.min(w, h) * 0.04);
      const levels = Math.floor(Math.log2(n)) + 1;
      const last = 2 ** (levels - 1);
      // the cell leaves room for the largest dot (Size 200 %, highlighted) on the outer levels
      const cell = Math.max(0.5, Math.min((w - 2 * m - 2) / (last + 0.3), (h - 2 * m - 2) / (levels + 0.3)));
      // the levels are spread over the height, as far apart as the leaves allow
      const rowH = clamp((h - 2 * m - 2) / (levels + 0.3), cell, cell * 5);
      const xs = new Float64Array(n);
      const ys = new Float64Array(n);
      const rs = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        const depth = Math.floor(Math.log2(i + 1));
        const slots = 2 ** depth;
        // every level is half as wide as the one below it, so a node sits above its two children
        const pitch = (cell * last) / slots;
        xs[i] = w / 2 + (i + 1 - slots + 0.5 - slots / 2) * pitch;
        ys[i] = h / 2 + (depth + 0.5 - levels / 2) * rowH;
        // the root has the whole level to itself, a leaf shares it with its neighbours
        rs[i] = Math.min(pitch, rowH) * 0.5;
      }
      return { n, levels, cell, xs, ys, rs };
    },
    draw(ctx, g, s) {
      const { n, xs, ys, rs } = g;
      const kk = clamp(0.9 * s.k, 0.2, 1);
      for (let i = 0; i < n; i++) {
        const v = s.values[i];
        const hi = s.hiMask[i];
        const r = Math.max(0.6, rs[i] * (0.5 + (0.5 * v) / n) * kk);
        ctx.globalAlpha = hi || s.done[i] ? 1 : s.dim;
        ctx.fillStyle = hi ? s.hiColor : s.css[v];
        fillDot(ctx, s.glyph, xs[i], ys[i], hi ? Math.max(r * 1.3, r + 1) : r);
      }
    },
  },

  /* ---------------------------------------------------------------- */
  hex: {
    geometry(n, w, h) {
      const m = Math.max(2, Math.min(w, h) * 0.03);
      const W = Math.max(1, w - 2 * m);
      const H = Math.max(1, h - 2 * m);
      // pointy-top hexagons: odd rows are shifted by half a cell
      let best = { R: 0, cols: 1, rows: n };
      for (let cols = 1; cols <= n; cols++) {
        const rows = Math.ceil(n / cols);
        const R = Math.min(W / (Math.sqrt(3) * (cols + 0.5)), H / (1.5 * rows + 0.5));
        if (R > best.R) best = { R, cols, rows };
      }
      const { R, cols, rows } = best;
      const dx = Math.sqrt(3) * R;
      const gw = dx * (cols + 0.5);
      const gh = R * (1.5 * rows + 0.5);
      return { n, R, cols, rows, dx, x0: (w - gw) / 2 + dx / 2, y0: (h - gh) / 2 + R };
    },
    draw(ctx, g, s) {
      const { n, R, cols, dx, x0, y0 } = g;
      const r = R * clamp(0.94 * s.k, 0.2, 1);
      for (let i = 0; i < n; i++) {
        const row = Math.floor(i / cols);
        const cx = x0 + (i % cols) * dx + (row % 2) * dx * 0.5;
        const cy = y0 + row * 1.5 * R;
        const hi = s.hiMask[i];
        ctx.globalAlpha = hi || s.done[i] ? 1 : s.dim;
        ctx.fillStyle = hi ? s.hiColor : s.css[s.values[i]];
        ctx.beginPath();
        for (let c = 0; c < 6; c++) {
          const a = -Math.PI / 2 + (c * TAU) / 6;
          const x = cx + r * Math.cos(a);
          const y = cy + r * Math.sin(a);
          if (c) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        }
        ctx.closePath();
        ctx.fill();
      }
    },
  },
  /* ---------------------------------------------------------------- */
  star: {
    geometry(n, w, h) {
      // ten corners: outer radius 1, inner 0.42
      const corners = [];
      for (let k = 0; k < 10; k++) {
        const a = -Math.PI / 2 + (k * Math.PI) / 5;
        const r = k % 2 ? 0.42 : 1;
        corners.push([r * Math.cos(a), r * Math.sin(a)]);
      }
      const curve = sampleCurve((t) => {
        const u = (t / TAU) * 10;
        const k = Math.min(9, Math.floor(u));
        const f = u - k;
        const p = corners[k];
        const q = corners[(k + 1) % 10];
        return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
      }, 400);
      return curveGeometry(curve, n, w, h);
    },
    draw(ctx, g, s) {
      drawDots(ctx, g, s, 1.4);
    },
  },

  /* ---------------------------------------------------------------- */
  infinity: {
    geometry(n, w, h) {
      // the lemniscate of Bernoulli: x = cos t / (1 + sin² t), y = sin t · cos t / (1 + sin² t).
      // It starts a quarter-turn late: two dots would otherwise both sit in the crossing in the middle.
      const curve = sampleCurve((t) => {
        const d = 1 + Math.sin(t + Math.PI / 4) ** 2;
        return [Math.cos(t + Math.PI / 4) / d, (Math.sin(t + Math.PI / 4) * Math.cos(t + Math.PI / 4)) / d];
      }, 720);
      return curveGeometry(curve, n, w, h);
    },
    draw(ctx, g, s) {
      drawDots(ctx, g, s, 1.4);
    },
  },

  /* ---------------------------------------------------------------- */
  butterfly: {
    geometry(n, w, h) {
      // the butterfly curve: r = e^cos t − 2 cos 4t, four wings around a narrow waist
      const curve = sampleCurve((t) => {
        const r = Math.exp(Math.cos(t)) - 2 * Math.cos(4 * t);
        return [r * Math.sin(t), -r * Math.cos(t)];
      }, 1440);
      return curveGeometry(curve, n, w, h);
    },
    draw(ctx, g, s) {
      drawDots(ctx, g, s, 1.4);
    },
  },

  /* ---------------------------------------------------------------- */
  lissajous: {
    geometry(n, w, h) {
      // x = cos 3t, y = sin 2t, a twelfth of a turn late so that two dots do not share a crossing
      const curve = sampleCurve((t) => [Math.cos(3 * (t + Math.PI / 12)), Math.sin(2 * (t + Math.PI / 12))], 1440);
      return curveGeometry(curve, n, w, h);
    },
    draw(ctx, g, s) {
      drawDots(ctx, g, s, 1.4);
    },
  },

  /* ---------------------------------------------------------------- */
  snowflake: {
    geometry(n, w, h) {
      const m = Math.min(w, h) * 0.05;
      const R = Math.min(w, h) / 2 - m;
      const perArm = Math.ceil(n / 6);
      // dots one step apart along an arm; at the usual size the dots never touch,
      // neither along an arm nor in the first ring of six
      const step = Math.max(0.5, (R - 1) / (perArm + 1));
      return { n, cx: w / 2, cy: h / 2, step, r0: step * 0.8, dot: step * 0.3, perArm };
    },
    draw(ctx, g, s) {
      const { n, cx, cy, step, r0 } = g;
      const kk = clamp(s.k, 0.3, 1.4);
      const a0 = -Math.PI / 2 + s.angle;
      for (let i = 0; i < n; i++) {
        const a = a0 + ((i % 6) * Math.PI) / 3;
        const r = r0 + (Math.floor(i / 6) + 0.5) * step;
        const hi = s.hiMask[i];
        const base = g.dot * (0.72 + (0.5 * s.values[i]) / n) * kk;
        ctx.globalAlpha = hi || s.done[i] ? 1 : s.dim;
        ctx.fillStyle = hi ? s.hiColor : s.css[s.values[i]];
        fillDot(ctx, s.glyph, cx + r * Math.cos(a), cy + r * Math.sin(a), hi ? Math.max(base * 1.35, base + 1) : base);
      }
    },
  },

  /* ---------------------------------------------------------------- */
  donut: {
    geometry(n, w, h) {
      const m = Math.min(w, h) * 0.05;
      const R = Math.min(w, h) / 2 - m;
      return { n, cx: w / 2, cy: h / 2, R, r0: R * 0.3, step: TAU / n };
    },
    draw(ctx, g, s) {
      const { n, cx, cy, R, r0, step } = g;
      const span = R - r0;
      const a0 = -Math.PI / 2 + s.angle;
      // Size narrows the segment; a small gap always stays
      const wedge = step * 0.93 * clamp(s.k, 0.25, 1);
      for (let i = 0; i < n; i++) {
        const v = s.values[i];
        const hi = s.hiMask[i];
        const start = a0 + (i + 0.5) * step - wedge / 2;
        ctx.globalAlpha = hi || s.done[i] ? 1 : s.dim;
        ctx.fillStyle = hi ? s.hiColor : s.css[v];
        ctx.beginPath();
        // a piece of the ring: from the edge of the hole out to the value
        ctx.arc(cx, cy, r0, start, start + wedge);
        ctx.arc(cx, cy, r0 + (span * v) / n, start + wedge, start, true);
        ctx.closePath();
        ctx.fill();
      }
    },
  },

  /* ---------------------------------------------------------------- */
  wave: {
    geometry(n, w, h) {
      const m = Math.max(2, Math.min(w, h) * 0.05);
      const span = Math.max(1, w - 2 * m);
      const slot = span / n;
      const room = Math.max(1, h / 2 - m);
      const dot = Math.min(slot * 0.46, room * 0.18);
      // the largest dot (Size 200 %, highlighted) stays inside the box
      const A = Math.max(0, room - 2.31 * dot - 1);
      const turns = clamp(n / 28, 1, 5);
      const xs = new Float64Array(n);
      const ys = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        xs[i] = m + t * span;
        ys[i] = h / 2 - A * Math.sin(TAU * turns * t);
      }
      return { n, cx: w / 2, cy: h / 2, xs, ys, dot, A, turns };
    },
    draw(ctx, g, s) {
      drawDots(ctx, g, s, 1.4, false);
    },
  },

  /* ---------------------------------------------------------------- */
  helix: {
    geometry(n, w, h) {
      const m = Math.max(2, Math.min(w, h) * 0.05);
      const span = Math.max(1, w - 2 * m);
      const slot = span / n;
      const room = Math.max(1, h / 2 - m);
      const dot = Math.min(slot * 0.46, room * 0.18);
      const A = Math.max(0, room - 2.31 * dot - 1);
      const turns = clamp(n / 20, 1, 8);
      const xs = new Float64Array(n);
      const ys = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        // two strands a half-turn apart; every other element belongs to the other one
        xs[i] = m + t * span;
        ys[i] = h / 2 + (i % 2 ? -1 : 1) * A * Math.cos(TAU * turns * t);
      }
      return { n, cx: w / 2, cy: h / 2, xs, ys, dot, A, turns };
    },
    draw(ctx, g, s) {
      drawDots(ctx, g, s, 1.4, false);
    },
  },

  /* ---------------------------------------------------------------- */
  hilbert: {
    geometry(n, w, h) {
      const m = Math.max(2, Math.min(w, h) * 0.04);
      const room = Math.max(1, Math.min(w, h) / 2 - m);
      const side = room * 2;
      const order = n <= 1 ? 0 : Math.ceil(Math.log2(n) / 2);
      const size = 2 ** order;
      const cell = side / size;
      const xs = new Float64Array(n);
      const ys = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        const [gx, gy] = hilbertPoint(i, order);
        xs[i] = w / 2 - side / 2 + (gx + 0.5) * cell;
        ys[i] = h / 2 - side / 2 + (gy + 0.5) * cell;
      }
      return { n, cx: w / 2, cy: h / 2, xs, ys, order, size, cell, dot: Math.min(cell * 0.46, room * 0.16) };
    },
    draw(ctx, g, s) {
      drawDots(ctx, g, s, 1.4, false);
    },
  },

  /* ---------------------------------------------------------------- */
  hourglass: {
    geometry(n, w, h) {
      const m = Math.max(2, Math.min(w, h) * 0.03);
      const rows = clamp(Math.round(Math.sqrt(1.4 * n)), 1, n);
      // wide at the top and at the bottom, narrow in the middle
      const widths = [];
      for (let j = 0; j < rows; j++) {
        const u = rows > 1 ? Math.abs((2 * j) / (rows - 1) - 1) : 1;
        widths.push(0.3 + 0.7 * u);
      }
      const sum = widths.reduce((a, b) => a + b, 0);
      const counts = widths.map((x) => Math.max(1, Math.floor((n * x) / sum)));
      let left = n - counts.reduce((a, b) => a + b, 0);
      // what is left goes to the outer rows, two at a time, so that both halves stay alike
      if (left % 2 === 1) {
        counts[rows >> 1]++;
        left--;
      }
      for (let a = 0; left > 0 && a < rows; a++) {
        const b = rows - 1 - a;
        if (a === b) break;
        counts[a]++;
        counts[b]++;
        left -= 2;
      }
      for (let j = 0; left < 0; j = (j + 1) % rows) {
        if (counts[j] > 1) {
          counts[j]--;
          left++;
        }
      }
      const widest = Math.max(...counts);
      // the cell leaves room for the largest dot (Size 200 %, highlighted)
      const cell = Math.max(0.5, Math.min((w - 2 * m - 2) / (widest + 0.3), (h - 2 * m - 2) / (0.9 * rows + 0.4)));
      const rowH = cell * 0.9;
      const top = h / 2 - ((rows - 1) * rowH) / 2;
      const xs = new Float64Array(n);
      const ys = new Float64Array(n);
      let i = 0;
      for (let j = 0; j < rows; j++) {
        for (let q = 0; q < counts[j]; q++, i++) {
          xs[i] = w / 2 + (q - (counts[j] - 1) / 2) * cell;
          ys[i] = top + j * rowH;
        }
      }
      return { n, rows, cell, counts, xs, ys };
    },
    draw(ctx, g, s) {
      const { n, cell, xs, ys } = g;
      const kk = clamp(0.9 * s.k, 0.2, 1);
      for (let i = 0; i < n; i++) {
        const v = s.values[i];
        const hi = s.hiMask[i];
        const r = Math.max(0.6, cell * 0.5 * (0.45 + (0.55 * v) / n) * kk);
        ctx.globalAlpha = hi || s.done[i] ? 1 : s.dim;
        ctx.fillStyle = hi ? s.hiColor : s.css[v];
        fillDot(ctx, s.glyph, xs[i], ys[i], hi ? Math.max(r * 1.3, r + 1) : r);
      }
    },
  },
};

for (const shape of SHAPES) {
  shape.geometry = defs[shape.id].geometry;
  shape.draw = defs[shape.id].draw;
}

/* ------------------------------------------------------------------ */
/* geometry cache                                                      */
/* ------------------------------------------------------------------ */

const cache = new Map();

/** Cached layout of `shape` for `n` elements in a `w × h` box (CSS pixels). */
export function geometryFor(shape, n, w, h, opts) {
  const id = typeof shape === 'string' ? shape : shape.id;
  const square = !!(opts && opts.square);
  const key = `${id}|${n}|${Math.round(w)}|${Math.round(h)}|${square ? 1 : 0}`;
  let g = cache.get(key);
  if (!g) {
    const def = SHAPE_BY_ID[id] || SHAPE_BY_ID.wheel;
    g = def.geometry(n, Math.max(1, w), Math.max(1, h), { square });
    if (cache.size > 32) cache.clear();
    cache.set(key, g);
  }
  return g;
}
