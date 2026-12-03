import test from 'node:test';
import assert from 'node:assert/strict';

import { SHAPES, SHAPE_BY_ID, getShape, gridDims, geometryFor } from '../js/shapes.js';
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

test('seven shapes with names in both languages', () => {
  assert.deepEqual(
    SHAPES.map((s) => s.id),
    ['wheel', 'spiral', 'bars', 'scatter', 'ring', 'sunburst', 'tiles'],
  );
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

test('drawing stays inside the box', () => {
  const eps = 1;
  for (const shape of SHAPES) {
    for (const n of [1, 2, 5, 16, 64, 300]) {
      for (const [w, h] of BOXES) {
        for (const k of [0.2, 0.3, 1, 1.5, 2]) {
          for (const angle of [0, 1.3]) {
            const ctx = mockContext();
            shape.draw(ctx, geometryFor(shape, n, w, h), scene(n, { k, angle }));
            const where = `${shape.id} n=${n} ${w}x${h} k=${k}`;
            for (const c of ctx.calls) {
              const a = c.args;
              if (c.op === 'moveTo' || c.op === 'lineTo') {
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

const { bars, tiles } = SHAPE_BY_ID;
