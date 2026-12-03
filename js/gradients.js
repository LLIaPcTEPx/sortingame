/**
 * Colour gradients: ready-made presets, user-defined gradients and the colour
 * maths used to interpolate between stops (OKLab, so the transitions stay
 * perceptually even and do not go grey in the middle).
 *
 * A gradient is a list of stops `{ c: '#rrggbb', p: 0..1 }` sorted by `p`.
 *
 * @module gradients
 */

export const CUSTOM_ID = 'custom';
export const MAX_STOPS = 8;
export const MIN_STOPS = 2;

/** The ten ready-made gradients (all free). */
export const GRADIENT_PRESETS = [
  {
    id: 'rainbow',
    name: { ru: 'Радуга', en: 'Rainbow' },
    stops: [
      { c: '#ff3b30', p: 0 },
      { c: '#ff9500', p: 0.17 },
      { c: '#ffcc00', p: 0.33 },
      { c: '#34c759', p: 0.5 },
      { c: '#32ade6', p: 0.67 },
      { c: '#5856d6', p: 0.83 },
      { c: '#af52de', p: 1 },
    ],
  },
  {
    id: 'sunset',
    name: { ru: 'Закат', en: 'Sunset' },
    stops: [
      { c: '#2b1055', p: 0 },
      { c: '#a83279', p: 0.35 },
      { c: '#f7506e', p: 0.6 },
      { c: '#ff9a44', p: 0.82 },
      { c: '#ffe07a', p: 1 },
    ],
  },
  {
    id: 'ocean',
    name: { ru: 'Океан', en: 'Ocean' },
    stops: [
      { c: '#02234a', p: 0 },
      { c: '#0b5fa5', p: 0.4 },
      { c: '#1fa2d6', p: 0.72 },
      { c: '#8fe3ff', p: 1 },
    ],
  },
  {
    id: 'neon',
    name: { ru: 'Неон', en: 'Neon' },
    stops: [
      { c: '#ff2bd6', p: 0 },
      { c: '#7a5cff', p: 0.27 },
      { c: '#00e5ff', p: 0.55 },
      { c: '#39ff88', p: 0.78 },
      { c: '#fffb3d', p: 1 },
    ],
  },
  {
    id: 'fire',
    name: { ru: 'Огонь', en: 'Fire' },
    stops: [
      { c: '#3b0000', p: 0 },
      { c: '#a10a00', p: 0.3 },
      { c: '#ff4d00', p: 0.6 },
      { c: '#ffb300', p: 0.85 },
      { c: '#fff3a0', p: 1 },
    ],
  },
  {
    id: 'aurora',
    name: { ru: 'Сияние', en: 'Aurora' },
    stops: [
      { c: '#00ff9d', p: 0 },
      { c: '#00c2ff', p: 0.38 },
      { c: '#6a5cff', p: 0.72 },
      { c: '#c65cff', p: 1 },
    ],
  },
  {
    id: 'candy',
    name: { ru: 'Леденцы', en: 'Candy' },
    stops: [
      { c: '#ff9ec4', p: 0 },
      { c: '#ffc6a8', p: 0.2 },
      { c: '#fff3b0', p: 0.4 },
      { c: '#b8f2c8', p: 0.6 },
      { c: '#a9d8ff', p: 0.8 },
      { c: '#d2b5ff', p: 1 },
    ],
  },
  {
    id: 'forest',
    name: { ru: 'Лес', en: 'Forest' },
    stops: [
      { c: '#0b2a14', p: 0 },
      { c: '#1f5d2e', p: 0.3 },
      { c: '#4f9a3d', p: 0.6 },
      { c: '#a8d672', p: 0.85 },
      { c: '#e9f5b0', p: 1 },
    ],
  },
  {
    id: 'ice',
    name: { ru: 'Лёд', en: 'Ice' },
    stops: [
      { c: '#e8fbff', p: 0 },
      { c: '#bfe9ff', p: 0.25 },
      { c: '#8fd0ff', p: 0.5 },
      { c: '#5aa9f0', p: 0.75 },
      { c: '#2f6fd0', p: 1 },
    ],
  },
  {
    id: 'mono',
    name: { ru: 'Моно', en: 'Mono' },
    stops: [
      { c: '#f2f2f2', p: 0 },
      { c: '#8c8c8c', p: 1 },
    ],
  },
];

export const GRADIENT_BY_ID = Object.fromEntries(GRADIENT_PRESETS.map((g) => [g.id, g]));

/** The gradient used when the user has not customised anything yet. */
export const DEFAULT_CUSTOM = Object.freeze({
  stops: [
    { c: '#00d2ff', p: 0 },
    { c: '#7a5cff', p: 0.5 },
    { c: '#ff5cc8', p: 1 },
  ],
  reverse: false,
});

/* ------------------------------------------------------------------ */
/* colour maths                                                        */
/* ------------------------------------------------------------------ */

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

/** `'#rrggbb'`, `'#rgb'` or the same without `#` → `[r, g, b]` (0..255) or `null`. */
export function hexToRgb(hex) {
  if (typeof hex !== 'string') return null;
  let s = hex.trim().replace(/^#/, '');
  if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
  if (!/^[0-9a-fA-F]{6}$/.test(s)) return null;
  const n = parseInt(s, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(r, g, b) {
  const c = (x) => clamp(Math.round(x), 0, 255).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

export function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360;
  s = clamp(s, 0, 100) / 100;
  l = clamp(l, 0, 100) / 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

export const hslToHex = (h, s, l) => rgbToHex(...hslToRgb(h, s, l));

const toLinear = (c) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};
const toGamma = (v) => {
  const c = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(Math.max(v, 0), 1 / 2.4) - 0.055;
  return c * 255;
};

/** sRGB (0..255) → OKLab `[L, a, b]`. */
export function rgbToOklab([r, g, b]) {
  const R = toLinear(r);
  const G = toLinear(g);
  const B = toLinear(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** OKLab → sRGB (0..255, not clamped). */
export function oklabToRgb([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    toGamma(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    toGamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    toGamma(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

/* ------------------------------------------------------------------ */
/* stops                                                               */
/* ------------------------------------------------------------------ */

/**
 * Validate a list of stops: colours are normalised to `#rrggbb`, positions
 * are clamped to 0..1, the list is sorted and trimmed to `max` entries.
 * @returns {{c: string, p: number}[] | null} `null` when fewer than `min`
 *   valid stops remain.
 */
export function normalizeStops(stops, { min = MIN_STOPS, max = MAX_STOPS } = {}) {
  if (!Array.isArray(stops)) return null;
  const out = [];
  for (const s of stops) {
    if (!s || typeof s !== 'object') continue;
    const rgb = hexToRgb(s.c);
    if (!rgb) continue;
    let p = Number(s.p);
    if (!Number.isFinite(p)) continue;
    p = clamp(p, 0, 1);
    out.push({ c: rgbToHex(...rgb), p: Math.round(p * 1000) / 1000 });
  }
  if (out.length < min) return null;
  out.sort((a, b) => a.p - b.p);
  return out.slice(0, max);
}

/** True when `stops` is a usable gradient. */
export const isValidStops = (stops) => normalizeStops(stops) !== null;

/** Stops with their OKLab coordinates precomputed. */
export function prepareStops(stops) {
  const norm = normalizeStops(stops);
  if (!norm) return null;
  return norm.map((s) => ({ p: s.p, rgb: hexToRgb(s.c), lab: rgbToOklab(hexToRgb(s.c)) }));
}

function samplePrepared(prep, t) {
  if (t <= prep[0].p) return prep[0].rgb;
  const last = prep[prep.length - 1];
  if (t >= last.p) return last.rgb;
  for (let k = 1; k < prep.length; k++) {
    const b = prep[k];
    if (t <= b.p) {
      const a = prep[k - 1];
      const span = b.p - a.p;
      const u = span <= 0 ? 0 : (t - a.p) / span;
      return oklabToRgb([
        a.lab[0] + (b.lab[0] - a.lab[0]) * u,
        a.lab[1] + (b.lab[1] - a.lab[1]) * u,
        a.lab[2] + (b.lab[2] - a.lab[2]) * u,
      ]);
    }
  }
  return last.rgb;
}

/** Colour of the gradient at `t` (0..1) as `[r, g, b]`. */
export function sampleGradient(stops, t) {
  const prep = prepareStops(stops);
  if (!prep) return [255, 255, 255];
  const rgb = samplePrepared(prep, clamp(Number(t) || 0, 0, 1));
  // `|| 0` also turns -0 and NaN into a plain 0
  return rgb.map((x) => clamp(Math.round(x) || 0, 0, 255));
}

/** Hex colour of the gradient at `t`. */
export const sampleGradientHex = (stops, t) => rgbToHex(...sampleGradient(stops, t));

/**
 * Build a lookup table of `size` RGB triples (0..255) for the gradient.
 * With `reverse` the gradient runs from the last stop to the first.
 * @returns {Uint8ClampedArray}
 */
export function buildLUT(stops, size = 512, reverse = false) {
  const prep = prepareStops(stops);
  const lut = new Uint8ClampedArray(size * 3);
  if (!prep) {
    lut.fill(255);
    return lut;
  }
  for (let i = 0; i < size; i++) {
    const t = size === 1 ? 0 : i / (size - 1);
    const rgb = samplePrepared(prep, reverse ? 1 - t : t);
    lut[i * 3] = rgb[0];
    lut[i * 3 + 1] = rgb[1];
    lut[i * 3 + 2] = rgb[2];
  }
  return lut;
}

/** CSS `linear-gradient(...)` for previews. */
export function gradientCSS(stops, { reverse = false, angle = 90 } = {}) {
  const prep = prepareStops(stops);
  if (!prep) return 'linear-gradient(90deg, #fff, #fff)';
  const parts = prep.map(
    (s) => `${rgbToHex(...s.rgb)} ${(s.p * 100).toFixed(1).replace(/\.0$/, '')}%`,
  );
  if (reverse) parts.reverse();
  return `linear-gradient(${angle}deg, ${parts.join(', ')})`;
}

/* ------------------------------------------------------------------ */
/* text form (share links)                                             */
/* ------------------------------------------------------------------ */

/** `ff0000@0,00ff00@0.5,0000ff@1` → stops, or `null` when malformed. */
export function parseStops(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  const stops = [];
  for (const part of text.split(',')) {
    const m = /^\s*#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})\s*@\s*(-?[\d.]+)\s*$/.exec(part);
    if (!m) return null;
    const p = Number(m[2]);
    if (!Number.isFinite(p)) return null;
    stops.push({ c: m[1], p });
  }
  return normalizeStops(stops);
}

/** Stops → `ff0000@0,00ff00@0.5,0000ff@1`. */
export function serializeStops(stops) {
  const norm = normalizeStops(stops);
  if (!norm) return '';
  return norm.map((s) => `${s.c.slice(1)}@${String(s.p)}`).join(',');
}

/* ------------------------------------------------------------------ */
/* generator                                                           */
/* ------------------------------------------------------------------ */

/**
 * A random pleasant gradient: 3–5 stops that walk around a base hue with
 * rising lightness, so it reads well on a dark background.
 * @param {() => number} [rnd]
 */
export function randomGradient(rnd = Math.random) {
  const count = 3 + Math.floor(rnd() * 3);
  const hue0 = rnd() * 360;
  const spread = 50 + rnd() * 150;
  const dir = rnd() < 0.5 ? 1 : -1;
  const stops = [];
  for (let k = 0; k < count; k++) {
    const u = k / (count - 1);
    const h = hue0 + dir * spread * u + (rnd() - 0.5) * 24;
    const s = 62 + rnd() * 33;
    const l = clamp(26 + u * 46 + (rnd() - 0.5) * 10, 16, 86);
    stops.push({ c: hslToHex(h, s, l), p: u });
  }
  return normalizeStops(stops);
}

/**
 * Insert a new stop into the widest gap, coloured like the gradient at that
 * point. Returns a new list (the input is not modified).
 */
export function addStop(stops, color) {
  const norm = normalizeStops(stops) || normalizeStops(DEFAULT_CUSTOM.stops);
  if (norm.length >= MAX_STOPS) return norm;
  let bestGap = -1;
  let at = norm[norm.length - 1].p;
  let prev = norm[0].p;
  for (let k = 1; k < norm.length; k++) {
    const gap = norm[k].p - prev;
    if (gap > bestGap) {
      bestGap = gap;
      at = (norm[k].p + prev) / 2;
    }
    prev = norm[k].p;
  }
  if (bestGap < 0.02) at = clamp(norm[norm.length - 1].p + 0.1, 0, 1);
  const c = color && hexToRgb(color) ? rgbToHex(...hexToRgb(color)) : sampleGradientHex(norm, at);
  return normalizeStops([...norm, { c, p: Math.round(at * 1000) / 1000 }]);
}

/** Drop the stop at `index` (keeps at least two stops). */
export function removeStop(stops, index) {
  const norm = normalizeStops(stops);
  if (!norm || norm.length <= MIN_STOPS) return norm;
  return normalizeStops(norm.filter((_, k) => k !== index));
}
