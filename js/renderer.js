/**
 * Canvas renderer: background, the chosen shape, a soft bloom ("Glow") and
 * optional labels. `drawScene` is pure with respect to the 2D context, so the
 * same code paints the live stage and the 1080×1920 video frame.
 *
 * @module renderer
 */

import { buildLUT } from './gradients.js';
import { geometryFor, getShape, GLYPH_BY_ID, DEFAULT_GLYPH } from './shapes.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

export const FONT =
  'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
export const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

/** Five backgrounds (all free). `fg` is the highlight colour, `dim` the opacity of unfinished elements. */
export const BACKGROUNDS = [
  {
    id: 'midnight',
    name: { ru: 'Полночь', en: 'Midnight' },
    inner: '#17203b',
    outer: '#06080f',
    fg: '#ffffff',
    dim: 0.5,
  },
  {
    id: 'abyss',
    name: { ru: 'Бездна', en: 'Abyss' },
    inner: '#0b3b52',
    outer: '#020c14',
    fg: '#ffffff',
    dim: 0.5,
  },
  {
    id: 'ember',
    name: { ru: 'Угли', en: 'Ember' },
    inner: '#4b1b12',
    outer: '#120403',
    fg: '#ffffff',
    dim: 0.5,
  },
  {
    id: 'forest',
    name: { ru: 'Лес', en: 'Forest' },
    inner: '#153b27',
    outer: '#04100a',
    fg: '#ffffff',
    dim: 0.5,
  },
  {
    id: 'day',
    name: { ru: 'День', en: 'Daylight' },
    inner: '#fbf8f1',
    outer: '#d5cfc0',
    fg: '#111827',
    dim: 0.45,
    light: true,
  },
];

export const BACKGROUND_BY_ID = Object.fromEntries(BACKGROUNDS.map((b) => [b.id, b]));

export function getBackground(id) {
  return BACKGROUND_BY_ID[id] || BACKGROUNDS[0];
}

/** CSS colour of a background (for the page and swatches). */
export const backgroundCSS = (bg) => `radial-gradient(circle at 50% 45%, ${bg.inner}, ${bg.outer})`;

/**
 * Colours for values 1..n as CSS strings (`css[v]`).
 * With a photo and a non-tile shape, every value takes the average colour of
 * its piece of the picture.
 */
export function makeColors(stops, n, reverse = false, photo = null) {
  const css = new Array(n + 1);
  if (photo && photo.colors && photo.colors.length) {
    for (let v = 1; v <= n; v++) css[v] = photo.colors[(v - 1) % photo.colors.length];
    return css;
  }
  const size = 512;
  const lut = buildLUT(stops, size, reverse);
  for (let v = 1; v <= n; v++) {
    const k = (n === 1 ? 0 : Math.round(((v - 1) / (n - 1)) * (size - 1))) * 3;
    css[v] = `rgb(${lut[k]},${lut[k + 1]},${lut[k + 2]})`;
  }
  return css;
}

export function paintBackground(ctx, w, h, bg) {
  const r = Math.max(w, h) * 0.75;
  const grad = ctx.createRadialGradient(w / 2, h * 0.45, 0, w / 2, h * 0.45, r);
  grad.addColorStop(0, bg.inner);
  grad.addColorStop(1, bg.outer);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
}

/* ------------------------------------------------------------------ */
/* bloom                                                               */
/* ------------------------------------------------------------------ */

/** Scratch canvases, one set per target canvas. */
const scratch = new WeakMap();

function scratchCanvas(owner, createCanvas, name, w, h) {
  let set = scratch.get(owner);
  if (!set) scratch.set(owner, (set = new Map()));
  let c = set.get(name);
  if (!c) {
    c = createCanvas(w, h);
    if (!c) return null;
    set.set(name, c);
  }
  if (c.width !== w) c.width = w;
  if (c.height !== h) c.height = h;
  return c;
}

function defaultCreateCanvas(w, h) {
  if (typeof document !== 'undefined' && document.createElement) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  return null;
}

/** `getContext('2d')` options that keep a canvas in main memory. */
export const CPU_CANVAS = { willReadFrequently: true };

/** Like `defaultCreateCanvas`, but the canvas stays in main memory. */
function createCpuCanvas(w, h) {
  const c = defaultCreateCanvas(w, h);
  // the first getContext call decides where the pixels live
  if (c && typeof c.getContext === 'function') c.getContext('2d', CPU_CANVAS);
  return c;
}

function defaultWebGLContext() {
  if (typeof document === 'undefined' || !document.createElement) return null;
  return document.createElement('canvas').getContext('webgl');
}

/**
 * Whether the browser draws without a GPU (SwiftShader, llvmpipe, the Basic
 * Render Driver…). There a canvas is "accelerated" by a software emulator that
 * is far slower than plain CPU rasterisation: a frame of the stage takes
 * hundreds of milliseconds on it and a few on a CPU-backed canvas. Without
 * WebGL at all we play safe and assume the same.
 *
 * @param {() => (WebGLRenderingContext|null)} [makeContext]
 */
export function isSoftwareRenderer(makeContext = defaultWebGLContext) {
  try {
    const gl = makeContext();
    if (!gl) return true;
    const info = typeof gl.getExtension === 'function' ? gl.getExtension('WEBGL_debug_renderer_info') : null;
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
    // The probe context is not released with WEBGL_lose_context: that call waits
    // for the GPU process, which can stall the whole page for many seconds
    // while it is busy. Nothing else here uses WebGL, so the one context is
    // simply left to the garbage collector.
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
  } catch {
    return false;
  }
}

/** Replace the content of `dst` with a smoothed copy of `src`. */
function copyCanvas(dst, src) {
  const c = dst.getContext('2d');
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'source-over';
  c.clearRect(0, 0, dst.width, dst.height);
  c.drawImage(src, 0, 0, dst.width, dst.height);
}

/**
 * Soft glow around the scene.
 *
 * `ctx.filter = blur(…)` costs hundreds of milliseconds per megapixel on a
 * software canvas (and on the CPU-backed canvas the video recorder reads), so
 * the picture is blurred by resampling instead: it is drawn on a small canvas,
 * halved a few times and scaled back up. Every halving and doubling widens the
 * blur, so the size of the first copy and the depth of the chain set the
 * radius — continuously, which keeps the Glow slider smooth.
 *
 * Measured against `blur(2σ)` on a 800×600 canvas, a chain that halves the
 * picture `level` times in total blurs like σ ≈ √(2^level / 3.6 − ⅓).
 */
function bloom(ctx, w, h, dpr, draw, glow, bg, createCanvas) {
  const pw = Math.round(w * dpr);
  const ph = Math.round(h * dpr);
  const sigma = ((3 + 20 * glow) * (Math.min(w, h) / 800) * dpr) / 2;
  const level = clamp(0.5 * Math.log2(3.6 * (sigma * sigma + 1 / 3)), 0, 5);
  const depth = Math.floor(level);
  // the first copy holds half the picture, less a fractional step of the chain
  const scale = 0.5 * dpr * 2 ** -(level - depth);
  const bw = Math.max(2, Math.round((pw * scale) / dpr));
  const bh = Math.max(2, Math.round((ph * scale) / dpr));
  const owner = ctx.canvas || ctx;
  const first = scratchCanvas(owner, createCanvas, 'bloom', bw, bh);
  if (!first) return;
  const c = first.getContext('2d');
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'source-over';
  c.clearRect(0, 0, bw, bh);
  c.setTransform(scale, 0, 0, scale, 0, 0);
  draw(c);
  c.setTransform(1, 0, 0, 1, 0, 0);

  const chain = [first];
  for (let i = 1; i <= depth; i++) {
    const src = chain[i - 1];
    const dst = scratchCanvas(
      owner,
      createCanvas,
      `bloom-${i}`,
      Math.max(2, Math.round(src.width / 2)),
      Math.max(2, Math.round(src.height / 2)),
    );
    if (!dst) break;
    copyCanvas(dst, src);
    chain.push(dst);
  }
  for (let i = chain.length - 1; i >= 1; i--) copyCanvas(chain[i - 1], chain[i]);

  // Added in CSS pixels under the transform of the caller, so that the glow
  // lands on the scene when the scene is drawn somewhere else than the origin
  // (the video frame puts every racer in its own box).
  ctx.save();
  ctx.globalCompositeOperation = bg.light ? 'source-over' : 'lighter';
  ctx.globalAlpha = bg.light ? 0.2 + 0.5 * glow : 0.3 + 0.6 * glow;
  ctx.drawImage(first, 0, 0, w, h);
  ctx.restore();
}

/* ------------------------------------------------------------------ */

function drawLabels(ctx, w, h, labels, bg) {
  const u = clamp(Math.min(w, h) / 720, 0.55, 3.2);
  const pad = 22 * u;
  ctx.fillStyle = bg.fg;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.globalAlpha = 0.95;
  ctx.font = `700 ${Math.round(30 * u)}px ${FONT}`;
  ctx.fillText(labels.title || '', pad, pad);
  if (labels.subtitle) {
    ctx.globalAlpha = 0.7;
    ctx.font = `500 ${Math.round(17 * u)}px ${FONT}`;
    ctx.fillText(labels.subtitle, pad, pad + 42 * u);
  }
  if (labels.lines && labels.lines.length) {
    ctx.textBaseline = 'bottom';
    ctx.font = `500 ${Math.round(16 * u)}px ${MONO}`;
    ctx.globalAlpha = 0.8;
    const lh = 24 * u;
    const lines = labels.lines;
    for (let k = 0; k < lines.length; k++) {
      ctx.fillText(lines[k], pad, h - pad - (lines.length - 1 - k) * lh);
    }
  }
}

/* ------------------------------------------------------------------ */
/* scene                                                               */
/* ------------------------------------------------------------------ */

export function drawScene(ctx, w, h, view, opts = {}) {
  const bg = view.bg || BACKGROUNDS[0];
  const shape = getShape(view.shape);
  const n = view.n;
  const scene = {
    values: view.values,
    css: view.css,
    done: view.done,
    hiMask: view.hiMask,
    hiColor: view.hiColor || bg.fg,
    dim: view.dim ?? bg.dim,
    k: (view.size ?? 100) / 100,
    angle: view.angle || 0,
    glyph: GLYPH_BY_ID[view.glyph] ? view.glyph : DEFAULT_GLYPH,
    photo: view.photo || null,
  };
  const geom = geometryFor(shape, n, w, h, { square: !!view.photo && shape.id === 'tiles' });
  const draw = (c) => shape.draw(c, geom, scene);
  const dpr = opts.dpr || 1;

  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  if (opts.background !== false) paintBackground(ctx, w, h, bg);
  const glow = clamp((view.glow ?? 0) / 100, 0, 1);
  if (glow > 0.01) {
    bloom(ctx, w, h, dpr, draw, glow, bg, opts.createCanvas || defaultCreateCanvas);
  }
  draw(ctx);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  if (view.labels) drawLabels(ctx, w, h, view.labels, bg);
  ctx.restore();
}

/** A canvas that always paints the same scene (used for the live stage). */
export class Renderer {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} [opts]
   * @param {boolean} [opts.software] the browser has no GPU: keep the canvas in main memory
   */
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.software = !!opts.software;
    this.ctx = canvas.getContext('2d', this.software ? CPU_CANVAS : undefined);
    this.createCanvas = this.software ? createCpuCanvas : defaultCreateCanvas;
    this.w = 1;
    this.h = 1;
    this.dpr = 1;
  }

  /** Match the canvas to its CSS size. */
  resize(cssW, cssH, dpr = 1) {
    this.w = Math.max(1, Math.floor(cssW));
    this.h = Math.max(1, Math.floor(cssH));
    this.dpr = clamp(dpr, 1, 2);
    const pw = Math.round(this.w * this.dpr);
    const ph = Math.round(this.h * this.dpr);
    if (this.canvas.width !== pw) this.canvas.width = pw;
    if (this.canvas.height !== ph) this.canvas.height = ph;
  }

  render(view) {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    drawScene(ctx, this.w, this.h, view, { dpr: this.dpr, createCanvas: this.createCanvas });
  }
}
