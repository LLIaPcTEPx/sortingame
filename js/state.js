/**
 * Application settings: defaults, validation, share links and persistence.
 * The same shape of object is used for the live state, for `localStorage`
 * and for the query string of a share link.
 *
 * @module state
 */

import { ALGORITHMS, ALG_BY_ID, ORDERS, formatSeed, parseSeed, sanitizeList } from './algorithms.js';
import { GRADIENT_BY_ID, CUSTOM_ID, DEFAULT_CUSTOM, normalizeStops, parseStops, serializeStops } from './gradients.js';
import { SHAPE_BY_ID, GLYPH_BY_ID, DEFAULT_GLYPH } from './shapes.js';
import { BACKGROUND_BY_ID } from './renderer.js';
import { VOICE_BY_ID, DEFAULT_SYNTH, sanitizeSynth } from './sound.js';
import { LANGS } from './i18n.js';

/** How many algorithms can take part in a battle (the first one included). */
export const MAX_RACERS = 9;

export const LIMITS = Object.freeze({
  n: [4, 1024],
  glow: [0, 100],
  size: [20, 200],
  spin: [0, 100],
  volume: [0, 100],
  speed: [0, 100],
  maxRivals: MAX_RACERS - 1,
});

/** Selectable video lengths in seconds; 0 means "until the sort is done". */
export const DURATIONS = [5, 10, 20, 0];

export const DEFAULTS = Object.freeze({
  alg: 'quick',
  shape: 'wheel',
  glyph: DEFAULT_GLYPH,
  order: 'shuffle',
  n: 64,
  seed: 0,
  list: Object.freeze([]),
  gradient: 'rainbow',
  custom: DEFAULT_CUSTOM,
  bg: 'midnight',
  glow: 45,
  size: 100,
  spin: 0,
  labels: false,
  voice: 'pure',
  volume: 70,
  sound: false,
  synth: DEFAULT_SYNTH,
  speed: 40,
  battle: false,
  rivals: ['merge'],
  videoDur: 10,
  lang: null,
});

export const STORAGE_KEY = 'sortingame.v1';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

/** Good opponents for a new racer, in the order they are tried. */
const RIVAL_PREFERENCE = [
  'merge',
  'heap',
  'insertion',
  'shell',
  'quick3',
  'dualpivot',
  'bubble',
  'quick',
  'selection',
  'comb',
  'cocktail',
  'gnome',
  'tim',
  'radix',
  'counting',
  'bucket',
  'bottomup',
  'natural',
  'ciura',
  'pratt',
  'binaryinsertion',
  'bingo',
  'pigeonhole',
  'msdradix',
  'shear',
];

/** An algorithm that none of the racers in `taken` uses yet. */
export function nextRival(taken) {
  return (
    RIVAL_PREFERENCE.find((id) => !taken.includes(id)) ||
    // the favourite list is used up: any other algorithm without a cap on the array size
    ALGORITHMS.find((a) => !a.cap && !taken.includes(a.id))?.id ||
    ALGORITHMS.find((a) => !taken.includes(a.id))?.id ||
    RIVAL_PREFERENCE[0]
  );
}

function toBool(v, fallback) {
  if (typeof v === 'boolean') return v;
  if (v === '1' || v === 1 || v === 'true') return true;
  if (v === '0' || v === 0 || v === 'false') return false;
  return fallback;
}

function toInt(v, [lo, hi], fallback) {
  // null, booleans, objects and blank strings mean "not set"
  if (v === null || v === undefined || typeof v === 'boolean' || typeof v === 'object') return fallback;
  if (typeof v === 'string' && v.trim() === '') return fallback;
  const x = Math.round(Number(v));
  return Number.isFinite(x) ? clamp(x, lo, hi) : fallback;
}

/** Return a complete, valid settings object built from `raw`. */
export function sanitize(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const pick = (v, ok, d) => (ok(v) ? v : d);
  const custom = normalizeStops(r.custom && r.custom.stops) || normalizeStops(DEFAULT_CUSTOM.stops);
  const alg = pick(r.alg, (v) => !!ALG_BY_ID[v], DEFAULTS.alg);
  // every racer sorts with its own algorithm: rivals are valid, unique and never the main one
  let rivals = Array.isArray(r.rivals)
    ? r.rivals.filter((id, k, arr) => ALG_BY_ID[id] && id !== alg && arr.indexOf(id) === k).slice(0, LIMITS.maxRivals)
    : DEFAULTS.rivals.filter((id) => id !== alg);
  if (!rivals.length) rivals = [nextRival([alg])];
  return {
    alg,
    shape: pick(r.shape, (v) => !!SHAPE_BY_ID[v], DEFAULTS.shape),
    glyph: pick(r.glyph, (v) => !!GLYPH_BY_ID[v], DEFAULTS.glyph),
    order: pick(r.order, (v) => ORDERS.includes(v), DEFAULTS.order),
    n: toInt(r.n, LIMITS.n, DEFAULTS.n),
    seed: parseSeed(r.seed) ?? DEFAULTS.seed,
    list: sanitizeList(r.list),
    gradient: pick(r.gradient, (v) => v === CUSTOM_ID || !!GRADIENT_BY_ID[v], DEFAULTS.gradient),
    custom: { stops: custom, reverse: toBool(r.custom && r.custom.reverse, false) },
    bg: pick(r.bg, (v) => !!BACKGROUND_BY_ID[v], DEFAULTS.bg),
    glow: toInt(r.glow, LIMITS.glow, DEFAULTS.glow),
    size: toInt(r.size, LIMITS.size, DEFAULTS.size),
    spin: toInt(r.spin, LIMITS.spin, DEFAULTS.spin),
    labels: toBool(r.labels, DEFAULTS.labels),
    voice: pick(r.voice, (v) => !!VOICE_BY_ID[v], DEFAULTS.voice),
    volume: toInt(r.volume, LIMITS.volume, DEFAULTS.volume),
    sound: toBool(r.sound, DEFAULTS.sound),
    synth: sanitizeSynth(r.synth),
    speed: toInt(r.speed, LIMITS.speed, DEFAULTS.speed),
    battle: toBool(r.battle, DEFAULTS.battle),
    rivals,
    videoDur: pick(Number(r.videoDur), (v) => DURATIONS.includes(v), DEFAULTS.videoDur),
    lang: pick(r.lang, (v) => LANGS.includes(v), null),
  };
}

/**
 * Give racer `index` (0 is the main algorithm, 1… are its rivals) another
 * algorithm. Racers never share an algorithm: when the choice is already
 * taken, the two racers swap.
 *
 * @param {object} state
 * @param {number} index
 * @param {string} id
 * @returns {object} a new, complete settings object
 */
export function pickRacer(state, index, id) {
  const s = sanitize(state);
  if (!ALG_BY_ID[id]) return s;
  const ids = [s.alg, ...s.rivals];
  if (!Number.isInteger(index) || index < 0 || index >= ids.length) return s;
  const other = ids.indexOf(id);
  if (other !== -1 && other !== index) ids[other] = ids[index];
  ids[index] = id;
  return sanitize({ ...s, alg: ids[0], rivals: ids.slice(1) });
}

/** Query string with everything that differs from the defaults (may be empty). */
export function toQuery(state) {
  const s = sanitize(state);
  const q = new URLSearchParams();
  const set = (key, value, fallback) => {
    if (value !== fallback) q.set(key, String(value));
  };
  set('alg', s.alg, DEFAULTS.alg);
  set('shape', s.shape, DEFAULTS.shape);
  set('glyph', s.glyph, DEFAULTS.glyph);
  set('order', s.order, DEFAULTS.order);
  set('n', s.n, DEFAULTS.n);
  set('seed', formatSeed(s.seed), formatSeed(DEFAULTS.seed));
  if (s.list.length) q.set('list', s.list.join(','));
  set('grad', s.gradient, DEFAULTS.gradient);
  if (s.gradient === CUSTOM_ID) {
    q.set('cg', serializeStops(s.custom.stops));
    if (s.custom.reverse) q.set('rev', '1');
  }
  set('bg', s.bg, DEFAULTS.bg);
  set('glow', s.glow, DEFAULTS.glow);
  set('size', s.size, DEFAULTS.size);
  set('spin', s.spin, DEFAULTS.spin);
  if (s.labels) q.set('labels', '1');
  set('voice', s.voice, DEFAULTS.voice);
  set('vol', s.volume, DEFAULTS.volume);
  if (s.sound) q.set('sound', '1');
  // a sound of your own travels with the link as JSON
  if (JSON.stringify(s.synth) !== JSON.stringify(sanitizeSynth(DEFAULTS.synth))) {
    q.set('synth', JSON.stringify(s.synth));
  }
  set('speed', s.speed, DEFAULTS.speed);
  if (s.battle) {
    q.set('battle', '1');
    q.set('rivals', s.rivals.join(','));
  }
  set('dur', s.videoDur, DEFAULTS.videoDur);
  set('lang', s.lang, DEFAULTS.lang);
  return q.toString();
}

/** Settings from a query string layered on top of `base`. */
export function fromQuery(search, base = DEFAULTS) {
  const q = new URLSearchParams(search || '');
  const raw = { ...sanitize(base) };
  const str = (key, prop) => {
    if (q.has(key)) raw[prop] = q.get(key);
  };
  str('alg', 'alg');
  str('shape', 'shape');
  str('glyph', 'glyph');
  str('order', 'order');
  str('grad', 'gradient');
  str('bg', 'bg');
  str('voice', 'voice');
  str('lang', 'lang');
  if (q.has('n')) raw.n = Number(q.get('n'));
  if (q.has('seed')) raw.seed = q.get('seed');
  if (q.has('list')) raw.list = q.get('list');
  if (q.has('glow')) raw.glow = Number(q.get('glow'));
  if (q.has('size')) raw.size = Number(q.get('size'));
  if (q.has('spin')) raw.spin = Number(q.get('spin'));
  if (q.has('vol')) raw.volume = Number(q.get('vol'));
  if (q.has('speed')) raw.speed = Number(q.get('speed'));
  if (q.has('dur')) raw.videoDur = Number(q.get('dur'));
  if (q.has('labels')) raw.labels = q.get('labels');
  if (q.has('sound')) raw.sound = q.get('sound');
  if (q.has('battle')) raw.battle = q.get('battle');
  if (q.has('rivals')) raw.rivals = q.get('rivals').split(',').filter(Boolean);
  if (q.has('cg')) {
    const stops = parseStops(q.get('cg'));
    if (stops) raw.custom = { ...raw.custom, stops };
  }
  if (q.has('rev')) raw.custom = { ...raw.custom, reverse: q.get('rev') === '1' };
  if (q.has('synth')) {
    try {
      const synth = JSON.parse(q.get('synth'));
      // anything but an object is not a sound we can read: the one of the base settings stays
      if (synth && typeof synth === 'object' && !Array.isArray(synth)) raw.synth = synth;
    } catch {
      /* not JSON at all */
    }
  }
  return sanitize(raw);
}

/** Saved settings, then the share-link parameters on top. */
export function loadState(storage, search) {
  let stored = {};
  try {
    stored = JSON.parse((storage && storage.getItem(STORAGE_KEY)) || '{}') || {};
  } catch {
    stored = {};
  }
  return fromQuery(search, sanitize({ ...DEFAULTS, ...stored }));
}

/** Whether anything was saved before (a first visit gets a random layout). */
export function hasSavedState(storage) {
  try {
    return !!(storage && storage.getItem(STORAGE_KEY));
  } catch {
    return false;
  }
}

/** Persist the settings (never throws, e.g. in private mode). */
export function saveState(storage, state) {
  try {
    if (storage) storage.setItem(STORAGE_KEY, JSON.stringify(sanitize(state)));
  } catch {
    /* storage unavailable */
  }
}
