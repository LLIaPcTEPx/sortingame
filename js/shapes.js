/**
 * The seven shapes. Every shape knows how to lay out `n` elements inside a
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
 *   photo    null | { canvas, cols, rows, tw, th }   picture tiles (Tiles only)
 *
 * @module shapes
 */

const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

export const SHAPES = [
  { id: 'wheel', circular: true, name: { ru: 'Колесо', en: 'Wheel' } },
  { id: 'spiral', circular: true, name: { ru: 'Спираль', en: 'Spiral' } },
  { id: 'bars', circular: false, name: { ru: 'Столбики', en: 'Bars' } },
  { id: 'scatter', circular: false, name: { ru: 'Точки', en: 'Scatter' } },
  { id: 'ring', circular: true, name: { ru: 'Кольцо', en: 'Ring' } },
  { id: 'sunburst', circular: true, name: { ru: 'Солнце', en: 'Sunburst' } },
  { id: 'tiles', circular: false, name: { ru: 'Плитки', en: 'Tiles' } },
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
      for (let i = 0; i < n; i++) {
        const v = s.values[i];
        const hh = (maxH * v) / n;
        const x = x0 + i * slot + off;
        const hi = s.hiMask[i];
        ctx.globalAlpha = hi || s.done[i] ? 1 : s.dim;
        ctx.fillStyle = hi ? s.hiColor : s.css[v];
        if (round) {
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
        ctx.beginPath();
        ctx.arc(cx, cy, hi ? rh : r, 0, TAU);
        ctx.fill();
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
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, hi ? Math.max(rad * 1.3, rad + 1) : rad, 0, TAU);
        ctx.fill();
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
        ctx.beginPath();
        ctx.arc(cx + dx * c - dy * sn, cy + dx * sn + dy * c, hi ? Math.max(base * 1.35, base + 1) : base, 0, TAU);
        ctx.fill();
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
