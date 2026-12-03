/**
 * Canvas renderer: background, the chosen shape, a soft bloom ("Glow") and
 * optional labels. `drawScene` is pure with respect to the 2D context, so the
 * same code paints the live stage and the 1080×1920 video frame.
 *
 * @module renderer
 */

import { buildLUT } from './gradients.js';
import { geometryFor, getShape } from './shapes.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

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

const scratch = new Map();

function scratchCanvas(createCanvas, name, w, h) {
  let c = scratch.get(name);
  if (!c) {
    c = createCanvas(w, h);
    if (!c) return null;
    scratch.set(name, c);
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

function bloom(ctx, w, h, dpr, draw, glow, bg, createCanvas) {
  const pw = Math.round(w * dpr);
  const ph = Math.round(h * dpr);
  const scale = 0.5 * dpr;
  const bw = Math.max(2, Math.round(pw * 0.5));
  const bh = Math.max(2, Math.round(ph * 0.5));
  const a = scratchCanvas(createCanvas, 'bloom', bw, bh);
  if (!a) return;
  const c = a.getContext('2d');
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'source-over';
  c.clearRect(0, 0, bw, bh);
  c.setTransform(scale, 0, 0, scale, 0, 0);
  draw(c);

  let src = a;
  const canFilter = 'filter' in ctx;
  if (!canFilter) {
    // no canvas filter: blur by resampling down and back up
    const qw = Math.max(2, Math.round(bw / 4));
    const qh = Math.max(2, Math.round(bh / 4));
    const q = scratchCanvas(createCanvas, 'bloom-small', qw, qh);
    if (q) {
      const qc = q.getContext('2d');
      qc.clearRect(0, 0, qw, qh);
      qc.drawImage(a, 0, 0, qw, qh);
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, bw, bh);
      c.drawImage(q, 0, 0, bw, bh);
    }
  }

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = bg.light ? 'source-over' : 'lighter';
  ctx.globalAlpha = bg.light ? 0.2 + 0.5 * glow : 0.3 + 0.6 * glow;
  if (canFilter) {
    const px = ((3 + 20 * glow) * (Math.min(w, h) / 800) * dpr) / 1;
    ctx.filter = `blur(${Math.max(1, px).toFixed(1)}px)`;
  }
  ctx.drawImage(src, 0, 0, pw, ph);
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* labels                                                              */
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

/**
 * Paint one frame.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} w  width in CSS pixels
 * @param {number} h  height in CSS pixels
 * @param {object} view
 * @param {string} view.shape    shape id
 * @param {number} view.n        number of elements
 * @param {number[]} view.values current array
 * @param {string[]} view.css    colour per value (see `makeColors`)
 * @param {Uint8Array} view.done final-position mask
 * @param {Uint8Array} view.hiMask highlight mask
 * @param {object} view.bg       background (see `BACKGROUNDS`)
 * @param {number} [view.glow]   0..100
 * @param {number} [view.size]   20..200 (%)
 * @param {number} [view.angle]  rotation in radians
 * @param {object} [view.photo]  picture tiles
 * @param {object} [view.labels] `{ title, subtitle, lines }`
 * @param {object} [opts]
 * @param {number} [opts.dpr]            device pixel ratio of `ctx`
 * @param {boolean} [opts.background]    paint the background (default true)
 * @param {(w: number, h: number) => HTMLCanvasElement} [opts.createCanvas]
 */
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
  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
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
    drawScene(ctx, this.w, this.h, view, { dpr: this.dpr });
  }
}
