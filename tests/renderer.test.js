import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BACKGROUNDS,
  BACKGROUND_BY_ID,
  getBackground,
  backgroundCSS,
  makeColors,
  paintBackground,
  drawScene,
  Renderer,
  FONT,
  MONO,
  isSoftwareRenderer,
} from '../js/renderer.js';
import { SHAPES } from '../js/shapes.js';
import { makeValues } from '../js/algorithms.js';
import { mockContext, mockCanvas, mulberry32 } from './helpers.js';

const STOPS = [
  { c: '#ff0000', p: 0 },
  { c: '#0000ff', p: 1 },
];

function view(n, over = {}) {
  return {
    shape: 'bars',
    n,
    values: makeValues(n, 'shuffle', mulberry32(n)),
    css: makeColors(STOPS, n),
    done: new Uint8Array(n),
    hiMask: new Uint8Array(n),
    bg: BACKGROUNDS[0],
    glow: 0,
    size: 100,
    angle: 0,
    ...over,
  };
}

const ops = (ctx, ...names) => ctx.calls.filter((c) => names.includes(c.op));

/** Calls that paint an element: a solid fill or stroke (not the background, not a blit). */
const shapes = (ctx) =>
  ctx.calls.filter((c) => {
    if (c.op === 'stroke') return typeof c.stroke === 'string';
    if (c.op === 'fill' || c.op === 'fillRect') return typeof c.fill === 'string';
    return false;
  });

/** The colour an element was painted with. */
const colour = (call) => (call.op === 'stroke' ? call.stroke : call.fill);

/** Record the context settings at every `drawImage` call. */
function spyOnBlits(ctx) {
  const seen = [];
  const drawImage = ctx.drawImage;
  ctx.drawImage = (...args) => {
    seen.push({ ...ctx.state });
    return drawImage(...args);
  };
  return seen;
}

test('five backgrounds, translated, with a light and a dark one', () => {
  assert.deepEqual(
    BACKGROUNDS.map((b) => b.id),
    ['midnight', 'abyss', 'ember', 'forest', 'day'],
  );
  for (const b of BACKGROUNDS) {
    assert.ok(b.name.ru && b.name.en, `${b.id} is translated`);
    for (const key of ['inner', 'outer', 'fg']) assert.match(b[key], /^#[0-9a-f]{6}$/i, `${b.id}.${key}`);
    assert.ok(b.dim > 0 && b.dim <= 1);
    assert.equal(BACKGROUND_BY_ID[b.id], b);
    assert.equal(getBackground(b.id), b);
    const css = backgroundCSS(b);
    assert.ok(css.startsWith('radial-gradient(') && css.includes(b.inner) && css.includes(b.outer));
  }
  assert.equal(getBackground('nope'), BACKGROUNDS[0]);
  assert.equal(BACKGROUNDS.filter((b) => b.light).length, 1);
  assert.equal(getBackground('day').light, true);
});

test('makeColors maps value 1..n onto the gradient', () => {
  const css = makeColors(STOPS, 5);
  assert.equal(css.length, 6);
  assert.equal(css[0], undefined, 'there is no value 0');
  assert.equal(css[1], 'rgb(255,0,0)');
  assert.equal(css[5], 'rgb(0,0,255)');
  assert.equal(makeColors(STOPS, 1)[1], 'rgb(255,0,0)');

  const rev = makeColors(STOPS, 5, true);
  assert.equal(rev[1], 'rgb(0,0,255)');
  assert.equal(rev[5], 'rgb(255,0,0)');

  const grey = makeColors(
    [
      { c: '#000000', p: 0 },
      { c: '#ffffff', p: 1 },
    ],
    64,
  );
  for (let v = 2; v <= 64; v++) {
    const a = Number(grey[v - 1].match(/\d+/)[0]);
    const b = Number(grey[v].match(/\d+/)[0]);
    assert.ok(b >= a, `value ${v} is not darker than ${v - 1}`);
  }

  const photo = { colors: ['#111111', '#222222', '#333333'] };
  const pc = makeColors(STOPS, 7, false, photo);
  assert.deepEqual(pc.slice(1), ['#111111', '#222222', '#333333', '#111111', '#222222', '#333333', '#111111']);
  assert.deepEqual(makeColors('garbage', 3).slice(1), ['rgb(255,255,255)', 'rgb(255,255,255)', 'rgb(255,255,255)']);
});

test('paintBackground fills the whole box with a radial gradient', () => {
  const ctx = mockContext();
  paintBackground(ctx, 800, 600, getBackground('ember'));
  const [grad] = ops(ctx, 'createRadialGradient');
  assert.deepEqual(grad.args.slice(0, 3), [400, 270, 0]);
  assert.ok(grad.args[5] >= 600, 'the gradient reaches the corners');
  assert.deepEqual(
    ops(ctx, 'addColorStop').map((c) => c.args),
    [
      [0, '#4b1b12'],
      [1, '#120403'],
    ],
  );
  const [rect] = ops(ctx, 'fillRect');
  assert.deepEqual(rect.args, [0, 0, 800, 600]);
  assert.equal(typeof rect.fill, 'object', 'painted with the gradient');
});

test('drawScene paints the background and one primitive per element', () => {
  for (const shape of SHAPES) {
    const n = 40;
    const ctx = mockContext();
    drawScene(ctx, 800, 600, view(n, { shape: shape.id }));
    assert.equal(ops(ctx, 'createRadialGradient').length, 1, `${shape.id}: background`);
    assert.equal(shapes(ctx).length, n, `${shape.id}: one primitive per element`);
    assert.equal(ops(ctx, 'drawImage').length, 0, `${shape.id}: no bloom at glow 0`);
    assert.equal(ctx.state.globalAlpha, 1);
    assert.equal(ctx.state.globalCompositeOperation, 'source-over');
  }
});

test('drawScene draws the chosen element glyph', () => {
  const n = 16;
  const count = (ctx, op) => ctx.calls.filter((c) => c.op === op).length;
  const round = mockContext();
  drawScene(round, 800, 600, view(n, { shape: 'scatter' }), { background: false });
  assert.equal(count(round, 'arc'), n, 'round by default');
  const square = mockContext();
  drawScene(square, 800, 600, view(n, { shape: 'scatter', glyph: 'square' }), { background: false });
  assert.equal(count(square, 'arc'), 0);
  assert.equal(count(square, 'fill'), n);
  assert.equal(count(square, 'lineTo'), 3 * n, 'four corners per square');
  const tri = mockContext();
  drawScene(tri, 800, 600, view(n, { shape: 'bars', glyph: 'triangle' }), { background: false });
  assert.equal(count(tri, 'fill'), n);
  assert.equal(count(tri, 'fillRect'), 0, 'no plain bars any more');
  const unknown = mockContext();
  drawScene(unknown, 800, 600, view(n, { shape: 'scatter', glyph: 'nope' }), { background: false });
  assert.equal(count(unknown, 'arc'), n, 'an unknown glyph falls back to circles');
});

test('drawScene can skip the background', () => {
  const ctx = mockContext();
  drawScene(ctx, 800, 600, view(16), { background: false });
  assert.equal(ops(ctx, 'createRadialGradient').length, 0);
  assert.equal(shapes(ctx).length, 16);
});

test('the bloom is drawn on a smaller canvas and added on top', () => {
  const ctx = mockContext();
  const blits = spyOnBlits(ctx);
  const scratch = [];
  const createCanvas = (w, h) => {
    const c = mockCanvas();
    c.width = w;
    c.height = h;
    scratch.push(c);
    return c;
  };
  drawScene(ctx, 800, 600, view(24, { glow: 60 }), { dpr: 1, createCanvas });

  // the scene goes onto a canvas smaller than half the size, which is halved a few times…
  assert.ok(scratch.length >= 3 && scratch.length <= 5, `a chain of scratch canvases (${scratch.length})`);
  const [big] = scratch;
  assert.ok(big.width >= 200 && big.width <= 400 && big.height >= 150 && big.height <= 300, 'the first copy is smaller than half the size');
  assert.equal(shapes(big.ctx).length, 24, 'the scene is drawn into the bloom canvas');
  const transforms = ops(big.ctx, 'setTransform').map((c) => c.args);
  assert.deepEqual([transforms[0], transforms[2]], [
    [1, 0, 0, 1, 0, 0],
    [1, 0, 0, 1, 0, 0],
  ]);
  assert.ok(transforms[1][0] >= 0.25 && transforms[1][0] <= 0.5 && transforms[1][0] === transforms[1][3], 'scaled to fit');
  for (let i = 1; i < scratch.length; i++) {
    const above = scratch[i - 1];
    assert.deepEqual(
      [scratch[i].width, scratch[i].height],
      [Math.max(2, Math.round(above.width / 2)), Math.max(2, Math.round(above.height / 2))],
      'every level is half the size of the one above',
    );
    assert.deepEqual(ops(scratch[i].ctx, 'drawImage')[0].args, [above, 0, 0, scratch[i].width, scratch[i].height]);
    const cleared = ops(scratch[i].ctx, 'clearRect').length;
    assert.equal(cleared, i === scratch.length - 1 ? 1 : 2, 'every step starts from an empty canvas');
  }
  // …and scaled back up
  for (let i = scratch.length - 1; i >= 1; i--) {
    const below = scratch[i - 1];
    const last = ops(below.ctx, 'drawImage').at(-1);
    assert.deepEqual(last.args, [scratch[i], 0, 0, below.width, below.height]);
  }

  // the result is added on top of the scene, stretched over the whole canvas
  assert.equal(ops(ctx, 'setTransform').length, 0, 'the transform of the caller is kept, so the glow stays on the scene');
  assert.equal(blits.length, 1);
  assert.equal(ops(ctx, 'drawImage')[0].args[0], big);
  assert.deepEqual(ops(ctx, 'drawImage')[0].args.slice(1), [0, 0, 800, 600]);
  assert.equal(blits[0].globalCompositeOperation, 'lighter');
  assert.ok(blits[0].globalAlpha > 0.3 && blits[0].globalAlpha < 0.9);

  // the settings used for the bloom do not leak into the main drawing
  assert.equal(ctx.state.globalCompositeOperation, 'source-over');
  assert.equal(ctx.state.globalAlpha, 1);
  assert.equal(shapes(ctx).length, 24);
});

test('the bloom blurs by resampling, never with a canvas filter', () => {
  const run = (glow, over = {}) => {
    const created = [];
    const createCanvas = (w, h) => {
      const c = mockCanvas();
      c.width = w;
      c.height = h;
      created.push(c);
      return c;
    };
    const ctx = mockContext({ filter: true });
    const blits = spyOnBlits(ctx);
    drawScene(ctx, 800, 600, view(12, { glow, ...over }), { createCanvas });
    return { ctx, blits, created };
  };
  const strong = run(100);
  assert.ok(strong.created.length >= 4, `a strong glow halves the picture several times (${strong.created.length})`);
  assert.equal(strong.blits.length, 1);
  assert.equal(strong.blits[0].filter, 'none', 'a filter would cost hundreds of milliseconds per megapixel');
  assert.equal(strong.blits[0].globalCompositeOperation, 'lighter');
  assert.equal(strong.ctx.state.filter, 'none', 'the filter is reset after the bloom');
  assert.equal(shapes(strong.ctx).length, 12);

  const weak = run(20);
  assert.ok(weak.created.length >= 2 && weak.created.length < strong.created.length, 'a weak glow needs a shorter chain');
  assert.ok(weak.created.at(-1).width > strong.created.at(-1).width, 'and ends on a larger copy');

  const day = run(100, { bg: getBackground('day') });
  assert.equal(day.blits[0].filter, 'none');
  assert.equal(day.blits[0].globalCompositeOperation, 'source-over', 'a light background is not brightened');
  assert.ok(day.blits[0].globalAlpha < strong.blits[0].globalAlpha, 'and gets a weaker bloom');

  // glow below 1 % is skipped entirely
  const off = run(0.5);
  assert.equal(off.blits.length, 0);
  assert.equal(off.created.length, 0);
});

test('every canvas keeps its own scratch canvases', () => {
  let total = 0;
  const createCanvas = (w, h) => {
    total++;
    const c = mockCanvas();
    c.width = w;
    c.height = h;
    return c;
  };
  const a = mockCanvas();
  const b = mockCanvas();
  drawScene(a.ctx, 800, 600, view(12, { glow: 100 }), { createCanvas });
  const perCanvas = total;
  assert.ok(perCanvas >= 4, `a chain of scratch canvases (${perCanvas})`);
  drawScene(b.ctx, 800, 600, view(12, { glow: 100 }), { createCanvas });
  assert.equal(total, perCanvas * 2, 'a second canvas gets its own set');
  drawScene(a.ctx, 800, 600, view(12, { glow: 100 }), { createCanvas });
  assert.equal(total, perCanvas * 2, 'and both reuse them');
});

test('labels are drawn last, in the foreground colour', () => {
  const ctx = mockContext();
  const labels = { title: 'Быстрая', subtitle: 'O(n log n)', lines: ['Сравнений: 12', 'Обменов: 3'] };
  drawScene(ctx, 800, 600, view(8, { labels }));
  const texts = ops(ctx, 'fillText');
  assert.deepEqual(
    texts.map((c) => c.args[0]),
    ['Быстрая', 'O(n log n)', 'Сравнений: 12', 'Обменов: 3'],
  );
  assert.ok(texts.every((c) => c.fill === '#ffffff'));
  assert.match(texts[0].font, /^700 \d+px /);
  assert.ok(texts[0].font.includes(FONT), 'title uses the UI font');
  assert.ok(texts[2].font.includes(MONO), 'stat lines use the monospace font');
  assert.ok(texts[2].args[2] < texts[3].args[2], 'lines are stacked upwards from the bottom');
  // the labels are on top of everything
  const last = ctx.calls.map((c) => c.op).lastIndexOf('fillText');
  const lastShape = ctx.calls.findLastIndex((c) => c.op === 'fillRect');
  assert.ok(last > lastShape);

  const bare = mockContext();
  drawScene(bare, 800, 600, view(8));
  assert.equal(ops(bare, 'fillText').length, 0);
});

test('highlight colour comes from the background unless given', () => {
  const n = 16;
  const withDefault = mockContext();
  const v = view(n, { bg: getBackground('day') });
  v.hiMask[3] = 1;
  drawScene(withDefault, 800, 600, v);
  assert.equal(shapes(withDefault).filter((c) => colour(c) === '#111827').length, 1);

  const custom = mockContext();
  drawScene(custom, 800, 600, view(n, { hiColor: '#00ff00', hiMask: v.hiMask }));
  assert.equal(shapes(custom).filter((c) => colour(c) === '#00ff00').length, 1);

  // the same holds for a shape that strokes instead of filling
  const wheel = mockContext();
  drawScene(wheel, 800, 600, view(n, { shape: 'wheel', hiMask: v.hiMask }));
  assert.equal(shapes(wheel).filter((c) => colour(c) === '#ffffff').length, 1);
});

test('isSoftwareRenderer recognises software GL and plays safe without WebGL', () => {
  const UNMASKED = 0x9246;
  const RENDERER = 0x1f01;
  let lost = false;
  const gl = (name, { debug = true } = {}) => ({
    RENDERER,
    getExtension: (id) => {
      if (id === 'WEBGL_debug_renderer_info' && debug) return { UNMASKED_RENDERER_WEBGL: UNMASKED };
      if (id === 'WEBGL_lose_context') return { loseContext: () => (lost = true) };
      return null;
    },
    getParameter: (p) => (p === UNMASKED ? name : p === RENDERER ? 'WebKit WebGL' : ''),
  });
  assert.equal(isSoftwareRenderer(() => gl('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)')), true);
  assert.equal(isSoftwareRenderer(() => gl('llvmpipe (LLVM 15.0.7, 256 bits)')), true);
  assert.equal(isSoftwareRenderer(() => gl('Microsoft Basic Render Driver')), true);
  assert.equal(isSoftwareRenderer(() => gl('ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0)')), false);
  assert.equal(isSoftwareRenderer(() => gl('Apple GPU')), false);
  assert.equal(isSoftwareRenderer(() => gl('WebKit WebGL', { debug: false })), false, 'falls back to RENDERER');
  assert.equal(lost, false, 'the probe context is left to the garbage collector: releasing it can stall the page');
  assert.equal(isSoftwareRenderer(() => null), true, 'no WebGL at all: play safe');
  assert.equal(
    isSoftwareRenderer(() => {
      throw new Error('blocked');
    }),
    false,
  );
});

test('Renderer can keep its canvas in main memory', () => {
  const seen = [];
  const canvas = {
    width: 0,
    height: 0,
    getContext: (type, opts) => {
      seen.push([type, opts]);
      return mockContext();
    },
  };
  new Renderer(canvas);
  new Renderer(canvas, { software: true });
  assert.deepEqual(seen, [
    ['2d', undefined],
    ['2d', { willReadFrequently: true }],
  ]);
});

test('Renderer matches the canvas to its CSS size and pixel ratio', () => {
  const canvas = mockCanvas();
  const r = new Renderer(canvas);
  assert.equal(r.canvas, canvas);
  assert.equal(r.ctx, canvas.ctx);

  r.resize(800.7, 600.2, 2);
  assert.equal(r.w, 800);
  assert.equal(r.h, 600);
  assert.equal(r.dpr, 2);
  assert.equal(canvas.width, 1600);
  assert.equal(canvas.height, 1200);

  r.resize(100.4, 50.9, 0.5);
  assert.equal(r.dpr, 1, 'the pixel ratio is clamped');
  assert.equal(canvas.width, 100);
  assert.equal(canvas.height, 50);

  r.resize(0, -5, 9);
  assert.equal(r.w, 1);
  assert.equal(r.h, 1);
  assert.equal(r.dpr, 2, 'the pixel ratio is capped at 2');
  assert.equal(canvas.width, 2);
  assert.equal(canvas.height, 2);

  r.resize(400, 300, 1.5);
  r.render(view(10));
  assert.deepEqual(ops(canvas.ctx, 'setTransform')[0].args, [1.5, 0, 0, 1.5, 0, 0]);
  assert.equal(shapes(canvas.ctx).length, 10);
});
