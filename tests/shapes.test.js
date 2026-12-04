import test from 'node:test';
import assert from 'node:assert/strict';

import { SHAPES, SHAPE_BY_ID, GLYPHS, GLYPH_BY_ID, DEFAULT_GLYPH, getShape, gridDims, geometryFor } from '../js/shapes.js';
import { makeValues } from '../js/algorithms.js';
import { mockContext, mulberry32 } from './helpers.js';

const PRIMITIVES = new Set(['fill', 'stroke', 'fillRect', 'drawImage']);
const SIZES = [1, 2, 3, 5, 8, 64, 257, 1024];
const BOXES = [
  [800, 600],
  [300, 300],
  [1920, 1080],
  [360, 640],
];

function scene(n, over = {}) {
  return {
    values: makeValues(n, 'shuffle', mulberry32(n + 1)),
    css: Array.from({ length: n + 1 }, (_, v) => `rgb(${v % 256},0,0)`),
    done: new Uint8Array(n),
    hiMask: new Uint8Array(n),
    hiColor: '#ffffff',
    dim: 0.5,
    k: 1,
    angle: 0,
    photo: null,
    ...over,
  };
}

const primitives = (ctx) => ctx.calls.filter((c) => PRIMITIVES.has(c.op));

function allFinite(value, path = 'geom') {
  if (typeof value === 'number') assert.ok(Number.isFinite(value), `${path} is finite`);
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) allFinite(v, `${path}.${k}`);
  }
}

test('twenty-five shapes with names in both languages', () => {
  assert.deepEqual(
    SHAPES.map((s) => s.id),
    [
      'wheel',
      'spiral',
      'bars',
      'scatter',
      'ring',
      'sunburst',
      'tiles',
      'pyramid',
      'diagonal',
      'spectrum',
      'snail',
      'rose',
      'heart',
      'tree',
      'hex',
      'star',
      'infinity',
      'butterfly',
      'lissajous',
      'snowflake',
      'donut',
      'wave',
      'helix',
      'hilbert',
      'hourglass',
    ],
  );
  assert.equal(new Set(SHAPES.map((s) => s.id)).size, SHAPES.length, 'every id is unique');
  assert.equal(new Set(SHAPES.map((s) => s.name.en)).size, SHAPES.length, 'every name is unique');
  for (const s of SHAPES) {
    assert.ok(s.name.ru && s.name.en, `${s.id} is translated`);
    assert.equal(typeof s.draw, 'function');
    assert.equal(typeof s.geometry, 'function');
    assert.equal(getShape(s.id), s);
    assert.equal(SHAPE_BY_ID[s.id], s);
  }
  assert.equal(getShape('nope'), SHAPE_BY_ID.wheel);
});

test('gridDims covers every element', () => {
  for (const n of [1, 2, 7, 64, 128, 1000]) {
    for (const [w, h] of BOXES) {
      const { cols, rows } = gridDims(n, w, h);
      assert.ok(cols >= 1 && rows >= 1);
      assert.ok(cols * rows >= n, `${n} cells in ${w}x${h}`);
      assert.ok(rows <= n);
    }
    const sq = gridDims(n, 800, 300, true);
    assert.equal(sq.cols, Math.ceil(Math.sqrt(n)));
    assert.equal(sq.rows, Math.ceil(n / sq.cols));
  }
  assert.deepEqual(gridDims(10, 0, 0), { cols: 4, rows: 3 }, 'degenerate boxes are treated as 1×1');
});

test('geometry is finite for every shape, size and box', () => {
  for (const shape of SHAPES) {
    for (const n of SIZES) {
      for (const [w, h] of BOXES) {
        allFinite(geometryFor(shape, n, w, h));
      }
    }
  }
  const a = geometryFor('wheel', 64, 800, 600);
  assert.equal(geometryFor('wheel', 64, 800, 600), a, 'cached');
  assert.notEqual(geometryFor('wheel', 32, 800, 600), a);
  assert.notEqual(geometryFor('bars', 64, 800, 600), a);
});

test('every shape draws exactly one primitive per element', () => {
  for (const shape of SHAPES) {
    for (const n of [1, 2, 8, 64, 300]) {
      for (const roundRect of [false, true]) {
        const ctx = mockContext({ roundRect });
        const [w, h] = [800, 600];
        shape.draw(ctx, geometryFor(shape, n, w, h), scene(n));
        assert.equal(primitives(ctx).length, n, `${shape.id} n=${n} roundRect=${roundRect}`);
      }
    }
  }
});

test('drawing stays inside the box, whatever the element glyph', () => {
  const eps = 1;
  for (const glyph of GLYPHS) {
    for (const shape of SHAPES) {
      for (const n of [1, 2, 5, 16, 64, 300]) {
        for (const [w, h] of BOXES) {
          for (const k of [0.2, 0.3, 1, 1.5, 2]) {
            for (const angle of [0, 1.3]) {
              const ctx = mockContext({ roundRect: true });
              shape.draw(ctx, geometryFor(shape, n, w, h), scene(n, { k, angle, glyph: glyph.id }));
              const where = `${glyph.id} ${shape.id} n=${n} ${w}x${h} k=${k}`;
              for (const c of ctx.calls) {
                const a = c.args;
                if (c.op === 'roundRect') {
                  assert.ok(a[0] >= -eps && a[1] >= -eps && a[0] + a[2] <= w + eps && a[1] + a[3] <= h + eps, `${where} roundRect`);
                } else if (c.op === 'moveTo' || c.op === 'lineTo') {
                  assert.ok(a[0] >= -eps && a[0] <= w + eps && a[1] >= -eps && a[1] <= h + eps, `${where} ${c.op}`);
                } else if (c.op === 'arc') {
                  assert.ok(a[0] - a[2] >= -eps && a[0] + a[2] <= w + eps, `${where} arc x`);
                  assert.ok(a[1] - a[2] >= -eps && a[1] + a[2] <= h + eps, `${where} arc y`);
                  assert.ok(a[2] > 0 && Number.isFinite(a[3]) && Number.isFinite(a[4]), `${where} arc radius`);
                } else if (c.op === 'fillRect') {
                  assert.ok(a[0] >= -eps && a[1] >= -eps && a[0] + a[2] <= w + eps && a[1] + a[3] <= h + eps, `${where} rect`);
                }
              }
            }
          }
        }
      }
    }
  }
});

/** The outlines a shape drew, one list of corners per element. */
function outlines(ctx) {
  const polys = [];
  for (const c of ctx.calls) {
    if (c.op === 'moveTo') polys.push([c.args]);
    else if (c.op === 'lineTo') polys[polys.length - 1].push(c.args);
  }
  return polys;
}

const POLYGONS = [
  ['square', 4],
  ['triangle', 3],
  ['diamond', 4],
  ['star', 10],
  ['hexagon', 6],
];

test('six element glyphs, round by default', () => {
  assert.deepEqual(
    GLYPHS.map((g) => g.id),
    ['circle', 'square', 'triangle', 'diamond', 'star', 'hexagon'],
  );
  for (const g of GLYPHS) assert.ok(g.name.ru && g.name.en, `${g.id} is translated`);
  assert.equal(DEFAULT_GLYPH, 'circle');
  assert.equal(GLYPH_BY_ID.circle, GLYPHS[0]);
  assert.equal(GLYPH_BY_ID.nope, undefined);
  // the polygons of the five others; the circle is the plain arc
  assert.equal(POLYGONS.length, GLYPHS.length - 1);
});

test('every glyph draws exactly one primitive per element', () => {
  for (const glyph of GLYPHS) {
    for (const shape of SHAPES) {
      for (const n of [1, 2, 8, 64, 300]) {
        for (const roundRect of [false, true]) {
          const ctx = mockContext({ roundRect });
          shape.draw(ctx, geometryFor(shape, n, 800, 600), scene(n, { glyph: glyph.id }));
          assert.equal(primitives(ctx).length, n, `${glyph.id} ${shape.id} n=${n}`);
        }
      }
    }
  }
});

test('a glyph fits the box of a circle of the same radius', () => {
  const n = 9;
  const g = geometryFor('scatter', n, 800, 600);
  const r = Math.max(0.6, g.cell * 0.5 * 0.86);
  for (const [id, corners] of POLYGONS) {
    const ctx = mockContext();
    scatter.draw(ctx, g, scene(n, { glyph: id, done: new Uint8Array(n).fill(1) }));
    const polys = outlines(ctx);
    assert.equal(polys.length, n, `${id}: one outline per dot`);
    polys.forEach((pts, i) => {
      assert.equal(pts.length, corners, `${id}: corners of dot ${i}`);
      const cx = g.x0 + ((i % g.cols) + 0.5) * g.cell;
      const cy = g.y0 + (Math.floor(i / g.cols) + 0.5) * g.cell;
      for (const [x, y] of pts) {
        assert.ok(Math.abs(x - cx) <= r + 1e-9 && Math.abs(y - cy) <= r + 1e-9, `${id}: dot ${i} stays in the box of its circle`);
      }
      if (id !== 'square') {
        const top = pts.reduce((a, b) => (b[1] < a[1] ? b : a));
        assert.ok(Math.abs(top[0] - cx) < 1e-9, `${id}: dot ${i} points up`);
      }
    });
  }
  // the triangle really is a triangle: a wide base below, the apex above
  const ctx = mockContext();
  scatter.draw(ctx, g, scene(n, { glyph: 'triangle', done: new Uint8Array(n).fill(1) }));
  const pts = outlines(ctx)[0];
  const lowest = Math.max(...pts.map((q) => q[1]));
  const base = pts.filter((p) => p[1] === lowest);
  assert.equal(base.length, 2, 'two corners on the base line');
  const mid = g.x0 + 0.5 * g.cell;
  assert.ok(base[0][0] > mid && base[1][0] < mid, 'one corner on each side of the centre');
  assert.ok(pts[0][1] < lowest, 'the apex is above the base');
});

test('bars stretch the glyph from the base line to the top of the bar', () => {
  const n = 8;
  const g = geometryFor('bars', n, 800, 600);
  const s = scene(n);
  const bw = Math.max(1, g.slot * 0.84);
  for (const [id] of POLYGONS) {
    const ctx = mockContext();
    bars.draw(ctx, g, scene(n, { glyph: id, done: new Uint8Array(n).fill(1) }));
    const polys = outlines(ctx);
    assert.equal(polys.length, n, `${id}: one bar per element`);
    polys.forEach((pts, i) => {
      const hh = (g.maxH * s.values[i]) / n;
      const mid = g.x0 + (i + 0.5) * g.slot;
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      assert.ok(Math.abs(Math.max(...ys) - g.base) < 1e-9, `${id}: bar ${i} stands on the base line`);
      assert.ok(Math.abs(g.base - hh - Math.min(...ys)) < 1e-9, `${id}: bar ${i} is as tall as its value`);
      assert.ok(Math.min(...xs) >= mid - bw / 2 - 1e-9 && Math.max(...xs) <= mid + bw / 2 + 1e-9, `${id}: bar ${i} stays in its slot`);
    });
  }
});

test('the spectrum centres the glyph on the middle line', () => {
  const n = 8;
  const g = geometryFor('spectrum', n, 800, 600);
  const s = scene(n);
  for (const [id] of POLYGONS) {
    const ctx = mockContext();
    spectrum.draw(ctx, g, scene(n, { glyph: id, done: new Uint8Array(n).fill(1) }));
    const polys = outlines(ctx);
    assert.equal(polys.length, n, `${id}: one bar per element`);
    polys.forEach((pts, i) => {
      const hh = (g.maxH * s.values[i]) / n;
      const ys = pts.map((p) => p[1]);
      assert.ok(Math.abs(Math.min(...ys) - (g.mid - hh / 2)) < 1e-9, `${id}: bar ${i} top`);
      assert.ok(Math.abs(Math.max(...ys) - (g.mid + hh / 2)) < 1e-9, `${id}: bar ${i} bottom`);
    });
  }
});

test('the wheel turns the glyph along the spoke', () => {
  const n = 8;
  const g = geometryFor('wheel', n, 800, 600);
  const s = scene(n);
  const lw = Math.max(0.75, g.lw0);
  for (const [id] of POLYGONS) {
    const ctx = mockContext();
    wheel.draw(ctx, g, scene(n, { glyph: id, done: new Uint8Array(n).fill(1) }));
    const polys = outlines(ctx);
    assert.equal(polys.length, n, `${id}: one spoke per element`);
    polys.forEach((pts, i) => {
      const a = -Math.PI / 2 + i * g.step;
      const r1 = g.r0 + ((g.R - g.r0) * s.values[i]) / n;
      for (const [x, y] of pts) {
        const dx = x - g.cx;
        const dy = y - g.cy;
        const along = dx * Math.cos(a) + dy * Math.sin(a);
        const across = Math.abs(-dx * Math.sin(a) + dy * Math.cos(a));
        assert.ok(along >= g.r0 - 1e-9 && along <= r1 + 1e-9, `${id}: spoke ${i} runs from the hub to its end`);
        assert.ok(across <= lw / 2 + 1e-9, `${id}: spoke ${i} is no wider than its line`);
      }
    });
  }
  // the tip of a triangle spoke points outwards
  const ctx = mockContext();
  wheel.draw(ctx, g, scene(n, { glyph: 'triangle', done: new Uint8Array(n).fill(1) }));
  const first = outlines(ctx)[0];
  const far = (p) => Math.hypot(p[0] - g.cx, p[1] - g.cy);
  const apex = first.reduce((a, b) => (far(b) > far(a) ? b : a));
  assert.ok(Math.abs(apex[0] - g.cx) < 1e-9 && apex[1] < g.cy, 'the apex of the first spoke is straight up, at the outer end');
});

test('tiles, sunburst, rose and honeycomb keep their own shape', () => {
  const n = 12;
  const own = { tiles: 'roundRect', sunburst: 'arc', rose: 'arc', hex: 'lineTo' };
  for (const [shapeId, op] of Object.entries(own)) {
    for (const glyph of GLYPHS) {
      const ctx = mockContext({ roundRect: true });
      SHAPE_BY_ID[shapeId].draw(ctx, geometryFor(shapeId, n, 800, 600), scene(n, { glyph: glyph.id }));
      assert.ok(ctx.calls.some((c) => c.op === op), `${shapeId} with ${glyph.id} still draws ${op}`);
      assert.equal(primitives(ctx).length, n, `${shapeId} with ${glyph.id}`);
    }
  }
});

test('highlighted elements use the highlight colour; the rest is dimmed', () => {
  for (const shape of SHAPES) {
    const n = 32;
    const ctx = mockContext();
    const s = scene(n);
    s.hiMask[5] = 1;
    s.done[7] = 1;
    shape.draw(ctx, geometryFor(shape, n, 800, 600), s);
    const prims = primitives(ctx);
    const hi = prims.filter((c) => c.fill === s.hiColor || c.stroke === s.hiColor);
    assert.ok(hi.length >= 1, `${shape.id} draws the highlight`);
    assert.ok(hi.every((c) => c.alpha === 1), `${shape.id}: highlight is fully opaque`);
    assert.equal(prims.filter((c) => c.alpha === s.dim).length, n - 2, `${shape.id}: unfinished elements are dimmed`);
    assert.equal(prims.filter((c) => c.alpha === 1).length, 2, `${shape.id}: highlighted and final elements are opaque`);
  }
});

test('bars grow with the value and with the Size setting', () => {
  const ctx = mockContext();
  const n = 16;
  const s = scene(n, { done: new Uint8Array(n).fill(1) });
  bars.draw(ctx, geometryFor('bars', n, 800, 600), s);
  const heights = ctx.calls.filter((c) => c.op === 'fillRect').map((c) => c.args[3]);
  for (let i = 0; i < n; i++) {
    assert.ok(Math.abs(heights[i] - (600 * 0.91 * s.values[i]) / n) < 1e-6, `bar ${i}`);
  }
  const wide = mockContext();
  bars.draw(wide, geometryFor('bars', n, 800, 600), scene(n, { k: 2 }));
  const widths = wide.calls.filter((c) => c.op === 'fillRect').map((c) => c.args[2]);
  assert.ok(widths.every((x) => x === widths[0]));
  const base = geometryFor('bars', n, 800, 600).slot;
  assert.ok(widths[0] <= base + 1e-9, 'bars never overlap');
});

test('tiles draw the pieces of a picture', () => {
  const n = 12;
  const photo = { canvas: { id: 'photo' }, cols: 4, rows: 3, tw: 10, th: 10 };
  const ctx = mockContext();
  const s = scene(n, { photo });
  s.hiMask[0] = 1;
  tiles.draw(ctx, geometryFor('tiles', n, 800, 600, { square: true }), s);
  const draws = ctx.calls.filter((c) => c.op === 'drawImage');
  assert.equal(draws.length, n);
  const pieces = new Set();
  for (const d of draws) {
    const [img, sx, sy, sw, sh, dx, dy, dw, dh] = d.args;
    assert.equal(img, photo.canvas);
    assert.deepEqual([sw, sh], [10, 10]);
    assert.ok(sx >= 0 && sx <= 30 && sy >= 0 && sy <= 20, 'source inside the picture');
    assert.ok(dx >= 0 && dy >= 0 && dx + dw <= 800 && dy + dh <= 600, 'destination inside the box');
    assert.equal(d.alpha, 1);
    pieces.add(`${sx / 10},${sy / 10}`);
  }
  assert.equal(pieces.size, n, 'every piece is used once');
  assert.equal(ctx.calls.filter((c) => c.op === 'fillRect').length, 1, 'one highlight overlay');
});

test('pyramid stacks rows of 1, 2, 3 … dots', () => {
  const g = geometryFor('pyramid', 6, 800, 600);
  assert.equal(g.rows, 3);
  assert.equal(geometryFor('pyramid', 7, 800, 600).rows, 4, 'one more dot needs a new row');
  assert.equal(geometryFor('pyramid', 1, 800, 600).rows, 1);
  const dotsOf = (n) => {
    const ctx = mockContext();
    pyramid.draw(ctx, geometryFor('pyramid', n, 800, 600), scene(n, { done: new Uint8Array(n).fill(1) }));
    return ctx.calls.filter((c) => c.op === 'arc').map((c) => c.args);
  };
  const d = dotsOf(6);
  assert.ok(Math.abs(d[0][0] - 400) < 1e-9, 'the apex is centred');
  assert.ok(Math.abs(d[1][1] - d[2][1]) < 1e-9, 'two dots in the second row');
  assert.ok(Math.abs(d[2][0] - d[1][0] - g.cell) < 1e-9, 'one cell apart');
  assert.ok(Math.abs(d[3][1] - d[4][1]) < 1e-9 && Math.abs(d[4][1] - d[5][1]) < 1e-9, 'three dots in the third row');
  assert.ok(Math.abs(d[5][0] - d[3][0] - 2 * g.cell) < 1e-9, 'one cell apart');
  assert.ok(d[1][1] > d[0][1] && d[3][1] > d[1][1], 'rows go down');
  // the last row is centred even when it is not full
  const part = dotsOf(4);
  assert.ok(Math.abs(part[3][0] - 400) < 1e-9, 'a single dot of the last row sits in the middle');
});

test('diagonal puts every dot at its value: sorted values form a rising line', () => {
  const n = 16;
  const ctx = mockContext();
  diagonal.draw(ctx, geometryFor('diagonal', n, 800, 600), scene(n, { values: makeValues(n, 'sorted') }));
  const dots = ctx.calls.filter((c) => c.op === 'arc').map((c) => c.args);
  assert.equal(dots.length, n);
  const g = geometryFor('diagonal', n, 800, 600);
  for (let i = 1; i < n; i++) {
    assert.ok(dots[i][0] > dots[i - 1][0], 'x follows the index');
    assert.ok(dots[i][1] < dots[i - 1][1], 'y follows the value');
    const slope = (dots[i][1] - dots[i - 1][1]) / (dots[i][0] - dots[i - 1][0]);
    assert.ok(Math.abs(slope + g.step / g.slot) < 1e-9, 'a straight line through the whole box');
  }
  // a shuffled array is all over the box
  const mixed = mockContext();
  diagonal.draw(mixed, g, scene(n));
  const ys = mixed.calls.filter((c) => c.op === 'arc').map((c) => c.args[1]);
  assert.ok(Math.max(...ys) - Math.min(...ys) > 0.9 * (600 - 2 * g.base + 2 * g.base - 54), 'the dots use the height');
});

test('spectrum mirrors the bars around the middle', () => {
  const n = 16;
  const ctx = mockContext();
  spectrum.draw(ctx, geometryFor('spectrum', n, 800, 600), scene(n, { done: new Uint8Array(n).fill(1) }));
  const rects = ctx.calls.filter((c) => c.op === 'fillRect').map((c) => c.args);
  const s = scene(n);
  for (let i = 0; i < n; i++) {
    const [x, y, w, h] = rects[i];
    assert.ok(Math.abs(y + h / 2 - 300) < 1e-9, `bar ${i} is centred`);
    assert.ok(Math.abs(h - (600 * 0.91 * s.values[i]) / n) < 1e-6, `bar ${i} grows with the value`);
    assert.ok(x >= 0 && x + w <= 800);
  }
});

test('snail walks a square spiral with equal steps', () => {
  for (const n of [1, 2, 5, 16, 64, 300]) {
    const g = geometryFor('snail', n, 800, 600);
    const step = g.dot * 2;
    for (let i = 1; i < n; i++) {
      const d = Math.hypot(g.xs[i] - g.xs[i - 1], g.ys[i] - g.ys[i - 1]);
      assert.ok(Math.abs(d - step) < 1e-6, `n=${n}: dot ${i} is one step away`);
    }
    // every dot stays in the circle the shape is spun in
    for (let i = 0; i < n; i++) assert.ok(Math.hypot(g.xs[i] - g.cx, g.ys[i] - g.cy) <= 288, `n=${n}: dot ${i}`);
  }
  const g = geometryFor('snail', 16, 800, 600);
  // right, up, left, left, down: the first two sides have one step, the next two have two
  const turns = [0, 1, 2, 3, 4].map((i) => [g.xs[i + 1] - g.xs[i], g.ys[i + 1] - g.ys[i]]);
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  assert.ok(near(turns[0][0], g.dot * 2) && near(turns[0][1], 0), 'right');
  assert.ok(near(turns[1][1], -g.dot * 2) && near(turns[1][0], 0), 'up');
  assert.ok(near(turns[2][0], -g.dot * 2) && near(turns[2][1], 0), 'left');
  assert.ok(near(turns[3][0], -g.dot * 2) && near(turns[3][1], 0), 'left again');
  assert.ok(near(turns[4][1], g.dot * 2) && near(turns[4][0], 0), 'down');
});

test('rose draws wedges whose radius grows with the value', () => {
  const n = 24;
  const ctx = mockContext();
  rose.draw(ctx, geometryFor('rose', n, 800, 600), scene(n, { done: new Uint8Array(n).fill(1) }));
  const s = scene(n);
  const g = geometryFor('rose', n, 800, 600);
  const wedges = ctx.calls.filter((c) => c.op === 'arc').map((c) => c.args);
  assert.equal(wedges.length, n);
  for (let i = 0; i < n; i++) {
    assert.ok(Math.abs(wedges[i][2] - (g.r0 + ((g.R - g.r0) * s.values[i]) / n)) < 1e-6, `wedge ${i}`);
    assert.ok(wedges[i][4] > wedges[i][3], 'a positive sweep');
    assert.ok(wedges[i][4] - wedges[i][3] < (Math.PI * 2) / n, 'narrower than its slot');
  }
});

// the heart curve itself, densely sampled and centred on its bounding box
function heartCurve() {
  const pts = [];
  for (let j = 0; j < 3600; j++) {
    const t = (j / 3600) * Math.PI * 2;
    const sn = Math.sin(t);
    pts.push([16 * sn ** 3, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))]);
  }
  const xs = pts.map((q) => q[0]);
  const ys = pts.map((q) => q[1]);
  const mx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const my = (Math.min(...ys) + Math.max(...ys)) / 2;
  return pts.map(([x, y]) => [x - mx, y - my]);
}

test('heart lays its dots evenly along the curve', () => {
  const curve = heartCurve();
  for (const n of [1, 2, 5, 16, 64, 300]) {
    const g = geometryFor('heart', n, 800, 600);
    // every dot lies on the curve …
    for (let i = 0; i < n; i++) {
      const u = (g.xs[i] - g.cx) / g.scale;
      const v = (g.ys[i] - g.cy) / g.scale;
      let best = Infinity;
      for (const [x, y] of curve) best = Math.min(best, Math.hypot(x - u, y - v));
      assert.ok(best < 0.2, `n=${n}: dot ${i} is ${best} away from the curve`);
      assert.ok(Math.hypot(g.xs[i] - g.cx, g.ys[i] - g.cy) <= 288, `n=${n}: dot ${i}`);
    }
    // … and no stretch of the curve is left empty
    if (n > 1) {
      const gaps = [];
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        gaps.push(Math.hypot(g.xs[i] - g.xs[j], g.ys[i] - g.ys[j]));
      }
      const mean = gaps.reduce((a, b) => a + b, 0) / n;
      assert.ok(Math.max(...gaps) < 1.25 * mean, `n=${n}: the longest gap is ${Math.max(...gaps)} against a mean of ${mean}`);
    }
  }
  const g = geometryFor('heart', 64, 800, 600);
  const left = Math.min(...g.xs);
  const right = Math.max(...g.xs);
  const lowest = Math.max(...g.ys);
  const highest = Math.min(...g.ys);
  const tip = g.ys.indexOf(lowest);
  const width = right - left;
  assert.ok(Math.abs(g.xs[tip] - g.cx) < 0.05 * width, 'the tip is on the axis, at the bottom');
  // the two lobes rise on both sides of the dip in the middle
  const lobes = Array.from(g.ys, (y, i) => [y, g.xs[i]]).filter(([y]) => y < highest + 0.1 * (lowest - highest));
  assert.ok(lobes.length >= 2, 'several dots at the top');
  assert.ok(lobes.every(([, x]) => Math.abs(x - g.cx) > 0.05 * width), 'the top is two lobes, not one peak');
  assert.ok(lobes.some(([, x]) => x < g.cx) && lobes.some(([, x]) => x > g.cx), 'one lobe on each side');
  assert.ok(Math.abs(g.cx - left - (right - g.cx)) < 1e-6, 'left and right are symmetric');
});

test('tree puts every node above its children', () => {
  const n = 15;
  const g = geometryFor('tree', n, 800, 600);
  assert.equal(g.levels, 4);
  assert.ok(Math.abs(g.xs[0] - 400) < 1e-9, 'the root is centred');
  for (let i = 0; i < n; i++) {
    for (const c of [2 * i + 1, 2 * i + 2]) {
      if (c >= n) continue;
      assert.ok(g.ys[c] > g.ys[i], `node ${c} is below ${i}`);
      const side = c === 2 * i + 1 ? -1 : 1;
      assert.ok((g.xs[c] - g.xs[i]) * side > 0, `node ${c} is on the ${side < 0 ? 'left' : 'right'} of ${i}`);
    }
    if (2 * i + 2 < n) {
      assert.ok(Math.abs((g.xs[2 * i + 1] + g.xs[2 * i + 2]) / 2 - g.xs[i]) < 1e-9, `node ${i} is above the middle of its children`);
    }
  }
  // the last level is one cell wide, every level above it twice as wide as the one below
  assert.ok(Math.abs(g.xs[14] - g.xs[13] - g.cell) < 1e-9, 'the last level is one cell wide');
  assert.ok(Math.abs(g.xs[1] - g.xs[0] + g.cell * 2) < 1e-9, 'the first level is four cells wide');
  assert.ok(Math.abs((g.xs[7] + g.xs[14]) / 2 - g.xs[0]) < 1e-9, 'the last level is centred on the root');
  // a dot may fill its level: the root is larger than a leaf
  const sizes = mockContext();
  tree.draw(sizes, g, scene(n, { done: new Uint8Array(n).fill(1) }));
  const radii = sizes.calls.filter((c) => c.op === 'arc').map((c) => c.args[2]);
  assert.ok(radii[0] > radii[14] && radii[1] > radii[13], 'the upper levels have bigger dots');
  assert.ok(radii[13] <= g.cell / 2 + 1e-9, 'leaves never touch');
  const big = mockContext();
  tree.draw(big, geometryFor('tree', n, 800, 600), scene(n, { k: 2, done: new Uint8Array(n).fill(1) }));
  const widest = big.calls.filter((c) => c.op === 'arc').map((c) => c.args[2]);
  assert.ok(widest[0] <= (g.ys[1] - g.ys[0]) / 2 + 1e-9, 'and never grow into the next level');
  assert.ok(geometryFor('tree', 16, 800, 600).levels === 5);
  assert.ok(geometryFor('tree', 1, 800, 600).levels === 1);
});

test('hex packs regular hexagons in shifted rows', () => {
  for (const n of [1, 2, 7, 64, 300]) {
    const g = geometryFor('hex', n, 800, 600);
    const ctx = mockContext();
    hex.draw(ctx, g, scene(n, { done: new Uint8Array(n).fill(1) }));
    const cells = [];
    for (const c of ctx.calls) {
      if (c.op !== 'moveTo' && c.op !== 'lineTo') continue;
      if (!cells.length || c.op === 'moveTo') cells.push([]);
      cells[cells.length - 1].push(c.args);
    }
    assert.equal(cells.length, n);
    for (const pts of cells) {
      assert.equal(pts.length, 6, 'six corners');
      const cx = pts.reduce((a, q) => a + q[0], 0) / 6;
      const cy = pts.reduce((a, q) => a + q[1], 0) / 6;
      for (const q of pts) assert.ok(Math.abs(Math.hypot(q[0] - cx, q[1] - cy) - g.R * 0.94) < 1e-6, 'same distance from the centre');
      for (let k = 0; k < 6; k++) {
        const a = pts[k];
        const b = pts[(k + 1) % 6];
        assert.ok(Math.abs(Math.hypot(a[0] - b[0], a[1] - b[1]) - g.R * 0.94) < 1e-6, 'equal sides');
      }
    }
    // neighbours are at least one cell apart, so the hexagons never overlap
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const d = Math.hypot(cells[i][0][0] - cells[j][0][0], cells[i][0][1] - cells[j][0][1]);
        assert.ok(d >= g.dx * 0.94 - 1e-6, `n=${n}: cells ${i} and ${j} are ${d} apart`);
      }
    }
  }
  const g = geometryFor('hex', 64, 800, 600);
  assert.equal(g.cols * g.rows >= 64, true);
  assert.ok(g.cols * g.rows < 64 + g.cols, 'no empty row');
});

const { bars, scatter, tiles, wheel, pyramid, diagonal, spectrum, rose, tree, hex } = SHAPE_BY_ID;

const { star, infinity, butterfly, lissajous, snowflake, donut, wave, helix, hilbert, hourglass } = SHAPE_BY_ID;

/**
 * How far every dot of `g` is from its curve, in units of the curve's own
 * size: the distance to the nearest sample taken within `slack` of the place
 * along the curve where the dot is expected. The curve is sampled again here,
 * the way the shape samples it: `fn(t)`, t in [0, turns · 2π].
 */
function distanceToCurve(g, fn, M, turns, slack) {
  const pts = [];
  const len = [0];
  for (let j = 0; j <= M; j++) {
    const [x, y] = fn((j / M) * Math.PI * 2 * turns);
    pts.push([x, y]);
    if (j) len.push(len[j - 1] + Math.hypot(x - pts[j - 1][0], y - pts[j - 1][1]));
  }
  const xs = pts.map((q) => q[0]);
  const ys = pts.map((q) => q[1]);
  const mx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const my = (Math.min(...ys) + Math.max(...ys)) / 2;
  const extent = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const n = g.xs.length;
  return Array.from(g.xs, (x, i) => {
    const u = (x - g.cx) / g.scale;
    const v = (g.ys[i] - g.cy) / g.scale;
    const want = (i + 0.5) / n;
    let best = Infinity;
    for (let j = 0; j <= M; j++) {
      if (Math.abs(len[j] / len[M] - want) > slack) continue;
      best = Math.min(best, Math.hypot(pts[j][0] - mx - u, pts[j][1] - my - v));
    }
    return best / extent;
  });
}

const CURVES = {
  star: {
    fn: (t) => {
      const u = (t / (Math.PI * 2)) * 10;
      const k = Math.min(9, Math.floor(u));
      const f = u - k;
      const corner = (c) => {
        const a = -Math.PI / 2 + (c * Math.PI) / 5;
        const r = c % 2 ? 0.42 : 1;
        return [r * Math.cos(a), r * Math.sin(a)];
      };
      const p = corner(k);
      const q = corner((k + 1) % 10);
      return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
    },
    M: 400,
    turns: 1,
    slack: 0.003,
  },
  infinity: {
    fn: (t) => {
      const d = 1 + Math.sin(t + Math.PI / 4) ** 2;
      return [Math.cos(t + Math.PI / 4) / d, (Math.sin(t + Math.PI / 4) * Math.cos(t + Math.PI / 4)) / d];
    },
    M: 720,
    turns: 1,
    slack: 0.004,
  },
  butterfly: {
    fn: (t) => {
      const r = Math.exp(Math.cos(t)) - 2 * Math.cos(4 * t);
      return [r * Math.sin(t), -r * Math.cos(t)];
    },
    // sampled four times finer than the shape does it
    M: 5760,
    turns: 1,
    slack: 0.003,
  },
  lissajous: {
    fn: (t) => [Math.cos(3 * (t + Math.PI / 12)), Math.sin(2 * (t + Math.PI / 12))],
    M: 1440,
    turns: 1,
    slack: 0.004,
  },
};

test('the star, the infinity sign, the butterfly and the Lissajous curve lay their dots evenly along a closed curve', () => {
  for (const shape of [star, infinity, butterfly, lissajous]) {
    const { fn, M, turns, slack } = CURVES[shape.id];
    for (const n of [1, 2, 5, 16, 64, 300]) {
      const g = geometryFor(shape, n, 800, 600);
      // every dot stays in the circle the shape is spun in
      for (let i = 0; i < n; i++) {
        assert.ok(Math.hypot(g.xs[i] - g.cx, g.ys[i] - g.cy) <= 276, `${shape.id} n=${n}: dot ${i}`);
      }
      // every dot lies on the curve, each one half a step further along than the one before
      const away = distanceToCurve(g, fn, M, turns, slack);
      for (let i = 0; i < n; i++) {
        assert.ok(away[i] < 0.01, `${shape.id} n=${n}: dot ${i} is ${away[i]} of the curve's size away from where it belongs`);
        for (let j = 0; j < i; j++) {
          assert.ok(Math.hypot(g.xs[i] - g.xs[j], g.ys[i] - g.ys[j]) > 1e-6, `${shape.id} n=${n}: dots ${i} and ${j} share a place`);
        }
      }
    }
  }
  // the star really has five points: going round it, the dots move outwards five times and inwards five times
  const g = geometryFor('star', 50, 800, 600);
  const far = Array.from(g.xs, (x, i) => Math.hypot(x - g.cx, g.ys[i] - g.cy));
  const widest = Math.max(...far);
  const narrowest = Math.min(...far);
  assert.ok(widest > 0.8 * 276 && narrowest < 0.5 * widest, `outer ${widest}, inner ${narrowest}`);
  const tips = far.filter((r, i) => r > far[(i + far.length - 1) % far.length] && r >= far[(i + 1) % far.length]).length;
  const hollows = far.filter((r, i) => r < far[(i + far.length - 1) % far.length] && r <= far[(i + 1) % far.length]).length;
  assert.equal(tips, 5, 'five points');
  assert.equal(hollows, 5, 'five hollows');
  // the infinity sign is twice as wide as it is high, the Lissajous curve fills its square
  const inf = geometryFor('infinity', 64, 800, 600);
  const width = Math.max(...inf.xs) - Math.min(...inf.xs);
  const height = Math.max(...inf.ys) - Math.min(...inf.ys);
  assert.ok(width > 2.5 * height, `infinity: ${width} × ${height}`);
  const lis = geometryFor('lissajous', 64, 800, 600);
  assert.ok(Math.abs(Math.max(...lis.xs) - Math.min(...lis.xs) - (Math.max(...lis.ys) - Math.min(...lis.ys))) < 1, 'lissajous is as wide as it is high');
});

test('the snowflake puts six dots in every ring, each ring further out', () => {
  const n = 20;
  const g = geometryFor('snowflake', n, 800, 600);
  assert.equal(g.perArm, 4);
  const ctx = mockContext();
  snowflake.draw(ctx, g, scene(n, { done: new Uint8Array(n).fill(1) }));
  const dots = ctx.calls.filter((c) => c.op === 'arc').map((c) => c.args);
  assert.equal(dots.length, n);
  for (let i = 0; i < n; i++) {
    const ring = Math.floor(i / 6);
    const a = -Math.PI / 2 + ((i % 6) * Math.PI) / 3;
    const r = g.r0 + (ring + 0.5) * g.step;
    assert.ok(Math.abs(dots[i][0] - (g.cx + r * Math.cos(a))) < 1e-6, `dot ${i} x`);
    assert.ok(Math.abs(dots[i][1] - (g.cy + r * Math.sin(a))) < 1e-6, `dot ${i} y`);
    if (i >= 6) assert.ok(Math.hypot(dots[i][0] - g.cx, dots[i][1] - g.cy) > Math.hypot(dots[i - 6][0] - g.cx, dots[i - 6][1] - g.cy), `ring of dot ${i}`);
  }
  // highlighted dots at the usual size do not touch each other
  const big = mockContext();
  const s = scene(n);
  s.hiMask.fill(1);
  snowflake.draw(big, g, s);
  const spots = big.calls.filter((c) => c.op === 'arc').map((c) => c.args);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const d = Math.hypot(spots[i][0] - spots[j][0], spots[i][1] - spots[j][1]);
      assert.ok(d >= spots[i][2] + spots[j][2] - 1e-6, `dots ${i} and ${j} are ${d} apart`);
    }
  }
  // and the largest ones (Size 200 %, highlighted) stay in the box
  const huge = mockContext();
  const t = scene(n, { k: 2 });
  t.hiMask.fill(1);
  snowflake.draw(huge, g, t);
  for (const c of huge.calls.filter((q) => q.op === 'arc')) {
    assert.ok(Math.hypot(c.args[0] - g.cx, c.args[1] - g.cy) + c.args[2] <= 300, 'dot stays in the box');
  }
  // Spin turns the whole snowflake
  const turned = mockContext();
  snowflake.draw(turned, g, scene(n, { angle: Math.PI / 6, done: new Uint8Array(n).fill(1) }));
  const first = turned.calls.find((c) => c.op === 'arc').args;
  assert.ok(Math.abs(first[0] - (g.cx + (g.r0 + 0.5 * g.step) * Math.cos(-Math.PI / 3))) < 1e-6, 'the first dot has moved');
});

test('the donut draws a ring of segments whose outer radius grows with the value', () => {
  for (const n of [1, 6, 24, 64]) {
    const g = geometryFor('donut', n, 800, 600);
    const s = scene(n);
    const ctx = mockContext();
    donut.draw(ctx, g, scene(n, { done: new Uint8Array(n).fill(1) }));
    const arcs = ctx.calls.filter((c) => c.op === 'arc').map((c) => c.args);
    assert.equal(ctx.calls.filter((c) => c.op === 'fill').length, n, `n=${n}: one filled segment per element`);
    assert.equal(arcs.length, 2 * n, `n=${n}: an inner and an outer edge`);
    assert.ok(g.r0 >= 0.25 * g.R, 'the hole takes a quarter of the radius');
    for (let i = 0; i < n; i++) {
      const inner = arcs[2 * i];
      const outer = arcs[2 * i + 1];
      assert.ok(Math.abs(inner[2] - g.r0) < 1e-9, `n=${n}: segment ${i} starts at the edge of the hole`);
      assert.ok(Math.abs(outer[2] - (g.r0 + ((g.R - g.r0) * s.values[i]) / n)) < 1e-6, `n=${n}: segment ${i} reaches its value`);
      assert.ok(inner[4] - inner[3] > 0 && inner[4] - inner[3] <= g.step, 'the inner edge runs forwards, no wider than its slot');
      assert.ok(outer[4] - outer[3] < 0 && outer[3] - outer[4] <= g.step, 'the outer edge runs back and closes the segment');
      assert.ok(Math.abs(inner[3] - outer[4]) < 1e-9 && Math.abs(inner[4] - outer[3]) < 1e-9, 'both edges span the same angle');
      assert.ok(outer[2] <= 300, `n=${n}: segment ${i} stays in the box`);
    }
  }
  // a highlighted segment uses the highlight colour, Size narrows the segments
  const g = geometryFor('donut', 12, 800, 600);
  const s = scene(12);
  s.hiMask[3] = 1;
  const ctx = mockContext();
  donut.draw(ctx, g, s);
  const fills = ctx.calls.filter((c) => c.op === 'fill');
  assert.equal(fills[3].fill, s.hiColor);
  const narrow = mockContext();
  donut.draw(narrow, g, scene(12, { k: 0.5 }));
  const sweep = (c) => c.calls.filter((q) => q.op === 'arc').map((q) => Math.abs(q.args[4] - q.args[3]));
  assert.ok(sweep(narrow)[0] < sweep(ctx)[0], 'a smaller Size leaves more room between the segments');
  assert.ok(sweep(narrow)[0] > 0.2 * g.step, 'but they never vanish');
});

test('the wave and the DNA strand run from left to right', () => {
  for (const shape of [wave, helix]) {
    for (const n of [1, 2, 9, 64, 300]) {
      const g = geometryFor(shape, n, 800, 600);
      for (let i = 0; i < n; i++) {
        if (i) assert.ok(g.xs[i] > g.xs[i - 1], `${shape.id} n=${n}: dot ${i} is to the right of dot ${i - 1}`);
        assert.ok(Math.abs(g.ys[i] - 300) <= g.A + 1e-9, `${shape.id} n=${n}: dot ${i} is within the amplitude`);
        assert.ok(g.A + 2.31 * g.dot + 1 <= 300, `${shape.id} n=${n}: the largest dot stays in the box`);
      }
    }
  }
  // the wave is one sine
  const w = geometryFor('wave', 64, 800, 600);
  const ctx = mockContext();
  wave.draw(ctx, w, scene(64, { done: new Uint8Array(64).fill(1) }));
  const dots = ctx.calls.filter((c) => c.op === 'arc').map((c) => c.args);
  for (let i = 0; i < 64; i++) {
    const t = (i + 0.5) / 64;
    assert.ok(Math.abs(dots[i][1] - (300 - w.A * Math.sin(2 * Math.PI * w.turns * t))) < 1e-6, `dot ${i}`);
  }
  assert.ok(Math.max(...dots.map((d) => d[1])) - Math.min(...dots.map((d) => d[1])) > 0.9 * 2 * w.A, 'the wave uses the height');
  // the DNA has two strands: neighbours are on opposite sides of the middle line
  const h = geometryFor('helix', 64, 800, 600);
  const dna = mockContext();
  helix.draw(dna, h, scene(64, { done: new Uint8Array(64).fill(1) }));
  const spots = dna.calls.filter((c) => c.op === 'arc').map((c) => c.args);
  for (let i = 0; i < 64; i++) {
    // every other element belongs to the other strand
    const t = (i + 0.5) / 64;
    const y = 300 + (i % 2 ? -1 : 1) * h.A * Math.cos(2 * Math.PI * h.turns * t);
    assert.ok(Math.abs(spots[i][1] - y) < 1e-6, `dot ${i} of the DNA`);
  }
  assert.ok(h.turns >= 2, 'the strands cross a few times');
  const above = spots.filter((d) => d[1] > 300).length;
  assert.ok(above >= 20 && above <= 44, `${above} dots above the middle line`);
});

test('the Hilbert curve walks through neighbouring cells', () => {
  const one = geometryFor('hilbert', 1, 800, 600);
  assert.equal(one.order, 0);
  assert.ok(Math.abs(one.xs[0] - 400) < 1e-9 && Math.abs(one.ys[0] - 300) < 1e-9, 'a single dot in the middle');
  for (const n of [4, 5, 16, 17, 64, 300]) {
    const g = geometryFor('hilbert', n, 800, 600);
    assert.equal(g.size * g.size >= n && g.size * g.size < 4 * n, true, `n=${n}: the grid is just big enough`);
    const cells = new Set();
    for (let i = 0; i < n; i++) {
      const gx = Math.floor((g.xs[i] - (400 - g.cell * g.size / 2)) / g.cell);
      const gy = Math.floor((g.ys[i] - (300 - g.cell * g.size / 2)) / g.cell);
      assert.ok(Math.abs(g.xs[i] - (400 - (g.cell * g.size) / 2 + (gx + 0.5) * g.cell)) < 1e-6, 'in the middle of its cell');
      assert.ok(Math.abs(g.ys[i] - (300 - (g.cell * g.size) / 2 + (gy + 0.5) * g.cell)) < 1e-6, 'in the middle of its cell');
      cells.add(`${gx},${gy}`);
      if (i) {
        const dx = Math.abs(g.xs[i] - g.xs[i - 1]);
        const dy = Math.abs(g.ys[i] - g.ys[i - 1]);
        assert.ok(Math.abs(dx + dy - g.cell) < 1e-6, `n=${n}: dots ${i - 1} and ${i} are one cell apart`);
      }
    }
    assert.equal(cells.size, n, 'every cell is used once');
  }
  // Spin does not turn the curve: it would leave the box
  const g = geometryFor('hilbert', 16, 800, 600);
  const still = mockContext();
  hilbert.draw(still, g, scene(16, { angle: 1.3, done: new Uint8Array(16).fill(1) }));
  const turned = mockContext();
  hilbert.draw(turned, g, scene(16, { done: new Uint8Array(16).fill(1) }));
  assert.deepEqual(
    still.calls.filter((c) => c.op === 'arc').map((c) => c.args),
    turned.calls.filter((c) => c.op === 'arc').map((c) => c.args),
  );
});

test('the hourglass is wide at both ends and narrow in the middle', () => {
  for (const n of [1, 2, 3, 5, 8, 12, 30, 64, 300]) {
    const g = geometryFor('hourglass', n, 800, 600);
    assert.equal(g.counts.reduce((a, b) => a + b, 0), n, `n=${n}: every element has a dot`);
    assert.equal(g.counts.length, g.rows);
    assert.ok(g.counts.every((c) => c >= 1), `n=${n}: no empty row`);
    if (g.rows >= 3) {
      assert.equal(g.counts[0], g.counts[g.rows - 1], `n=${n}: the top and the bottom are alike`);
      assert.ok(g.counts[0] >= g.counts[1] && g.counts[0] > g.counts[g.rows >> 1], `n=${n}: the ends are wider than the middle`);
      for (let j = 1; j <= (g.rows - 1) / 2; j++) assert.ok(g.counts[j] <= g.counts[j - 1], `n=${n}: the rows narrow towards the middle`);
      for (let j = 1; j < g.rows - j; j++) assert.equal(g.counts[j], g.counts[g.rows - 1 - j], `n=${n}: both halves are alike`);
    }
    // rows are centred, dots one cell apart, rows one below the other
    let i = 0;
    for (let j = 0; j < g.rows; j++) {
      for (let q = 0; q < g.counts[j]; q++, i++) {
        assert.ok(Math.abs(g.xs[i] - (400 + (q - (g.counts[j] - 1) / 2) * g.cell)) < 1e-9, `n=${n}: dot ${i}`);
        assert.ok(Math.abs(g.ys[i] - (g.ys[0] + j * g.cell * 0.9)) < 1e-9, `n=${n}: dot ${i}`);
      }
    }
    assert.ok(g.xs.every((x) => x - g.cell / 2 >= 18 - 1e-9 && x + g.cell / 2 <= 782 + 1e-9), `n=${n}: inside the box`);
  }
  assert.deepEqual(geometryFor('hourglass', 64, 800, 600).counts, [11, 9, 6, 4, 4, 4, 6, 9, 11]);
  assert.deepEqual(geometryFor('hourglass', 1, 800, 600).counts, [1]);
});
