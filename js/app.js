/**
 * sortingame — application wiring: interface, playback loop, sound,
 * custom gradient editor, battles, photo puzzle and video export.
 *
 * @module app
 */

import {
  ALGORITHMS,
  ALG_BY_ID,
  CATEGORIES,
  ORDERS,
  SEEDED_ORDERS,
  SEED_MAX,
  makeValues,
  formatSeed,
  parseSeed,
  seededRandom,
  countInversions,
  parseList,
  listToValues,
  getAlgorithm,
  countOps,
  evI,
  evJ,
} from './algorithms.js';
import {
  GRADIENT_PRESETS,
  GRADIENT_BY_ID,
  CUSTOM_ID,
  normalizeStops,
  randomGradient,
  gradientCSS,
  addStop,
  removeStop,
} from './gradients.js';
import { SHAPES, GLYPHS } from './shapes.js';
import { Run, speedToOps, opsToSpeed, formatOps, formatTime, formatInt } from './engine.js';
import {
  Sound,
  VOICES,
  CUSTOM_VOICE,
  OP_KINDS,
  JINGLE_ROWS,
  JINGLE_STEPS,
  createAudioContext,
  sanitizeSynth,
  noteName,
  finishSeconds,
  SYNTH_PRESETS,
  presetSynth,
} from './sound.js';
import { SAMPLE_KINDS, SAMPLE_LIMITS, getSampleStore, openSampleStore } from './samples.js';
import {
  Renderer,
  BACKGROUNDS,
  FONT,
  MONO,
  getBackground,
  makeColors,
  paintBackground,
  drawScene,
  backgroundCSS,
  isSoftwareRenderer,
  CPU_CANVAS,
} from './renderer.js';
import { makeT, initialLang, orderName, localName } from './i18n.js';
import { placeClass, placeColor, placeKey } from './places.js';
import { LIMITS, DURATIONS, MAX_RACERS, toQuery, loadState, saveState, hasSavedState, pickRacer, nextRival } from './state.js';
import {
  VideoRecorder,
  VIDEO_WIDTH,
  VIDEO_HEIGHT,
  VIDEO_STATS,
  shouldStopRecording,
  fitRate,
  videoRegions,
} from './video.js';

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const nowMs = () => performance.now();
/** A seed of six digits, picked at random. */
const randomSeed = () => Math.floor(Math.random() * (SEED_MAX + 1));

function safeStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Tiny DOM builder: `el('button', { className: 'chip', type: 'button' }, ['text'])`. */
function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'className') node.className = value;
    else if (key === 'html') node.innerHTML = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  for (const child of [].concat(children)) {
    if (child != null) node.append(child);
  }
  return node;
}

const svg = (body, attrs = '') => `<svg viewBox="0 0 24 24" aria-hidden="true" ${attrs}>${body}</svg>`;
const STROKE = 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';

const ICONS = {
  play: svg('<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>'),
  pause: svg('<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/>'),
  close: svg('<path d="M5 5l14 14M19 5 5 19" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>'),
  soundOn: svg(
    '<path d="M4 9.5v5h3.5L12 18V6L7.5 9.5z" fill="currentColor"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  ),
  soundOff: svg(
    '<path d="M4 9.5v5h3.5L12 18V6L7.5 9.5z" fill="currentColor"/><path d="M16 9.5l5 5M21 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  ),
};

/** Icon of a curve: a polyline through 96 points of `fn(t)`, `t` in [0, turns · 2π]. */
function curveIcon(fn, rx = 8.5, ry = rx, turns = 1, cx = 12, cy = 12) {
  const pts = [];
  for (let k = 0; k <= 96; k++) {
    const [x, y] = fn((k / 96) * Math.PI * 2 * turns);
    pts.push(`${(cx + x * rx).toFixed(2)} ${(cy + y * ry).toFixed(2)}`);
  }
  return `<path d="M${pts.join('L')}" ${STROKE}/>`;
}

/** The same curve with the sign of its y flipped. */
const flipped = (fn) => (t) => {
  const [x, y] = fn(t);
  return [x, -y];
};

function spiralPath() {
  const pts = [];
  for (let k = 0; k <= 60; k++) {
    const th = (k / 60) * Math.PI * 5;
    const r = 1.4 + (k / 60) * 8.8;
    pts.push(`${(12 + r * Math.cos(th)).toFixed(2)} ${(12 + r * Math.sin(th)).toFixed(2)}`);
  }
  return `M${pts.join('L')}`;
}

function dots(list, r) {
  return list.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="currentColor"/>`).join('');
}

/** Icon of the rose: wedges around a centre, every one longer than the last. */
function roseIcon() {
  const parts = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 - Math.PI / 2;
    const half = 0.31;
    const r = 4.4 + k * 0.86;
    const p = (ang, rad) => `${(12 + rad * Math.cos(ang)).toFixed(2)} ${(12 + rad * Math.sin(ang)).toFixed(2)}`;
    parts.push(`<path d="M12 12L${p(a - half, r)}L${p(a + half, r)}Z" fill="currentColor"/>`);
  }
  return parts.join('');
}

/** Icon of the honeycomb: one hexagon above two. */
function hexIcon() {
  const cell = (cx, cy, r) => {
    const pts = [];
    for (let k = 0; k < 6; k++) {
      const a = -Math.PI / 2 + (k * Math.PI) / 3;
      pts.push(`${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`);
    }
    return `<path d="M${pts.join('L')}Z" ${STROKE}/>`;
  };
  return cell(12, 7.4, 4.1) + cell(7.9, 14.9, 4.1) + cell(16.1, 14.9, 4.1);
}

const SHAPE_ICONS = {
  wheel: svg(
    `<circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M12 3v6.5M12 14.5V21M3 12h6.5M14.5 12H21M5.6 5.6l4.6 4.6M13.8 13.8l4.6 4.6M18.4 5.6l-4.6 4.6M10.2 13.8l-4.6 4.6" ${STROKE}/>`,
  ),
  spiral: svg(`<path d="${spiralPath()}" ${STROKE}/>`),
  bars: svg(
    '<path d="M5 20v-6M10 20V6M15 20v-9M20 20V9" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>',
  ),
  scatter: svg(dots([[6, 6], [12, 6], [18, 6], [6, 12], [12, 12], [18, 12], [6, 18], [12, 18], [18, 18]], 1.7)),
  ring: svg(
    dots(
      Array.from({ length: 8 }, (_, k) => {
        const a = (k / 8) * Math.PI * 2 - Math.PI / 2;
        return [(12 + 7.6 * Math.cos(a)).toFixed(2), (12 + 7.6 * Math.sin(a)).toFixed(2)];
      }),
      1.9,
    ),
  ),
  sunburst: svg(
    `<circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="12" r="5.2" ${STROKE}/><circle cx="12" cy="12" r="8.8" ${STROKE}/><path d="M12 1.4v1.4M12 21.2v1.4M1.4 12h1.4M21.2 12h1.4" ${STROKE}/>`,
  ),
  tiles: svg(
    `<rect x="4" y="4" width="7" height="7" rx="1.6" ${STROKE}/><rect x="13" y="4" width="7" height="7" rx="1.6" ${STROKE}/><rect x="4" y="13" width="7" height="7" rx="1.6" ${STROKE}/><rect x="13" y="13" width="7" height="7" rx="1.6" ${STROKE}/>`,
  ),
  pyramid: svg(dots([[12, 5], [8, 11.5], [16, 11.5], [4, 18], [12, 18], [20, 18]], 1.9)),
  diagonal: svg(
    dots(
      [
        [4.6, 19.4],
        [8.3, 15.7],
        [12, 12],
        [15.7, 8.3],
        [19.4, 4.6],
      ],
      1.8,
    ),
  ),
  spectrum: svg(
    '<path d="M5 8.5v2.5M5 13v2.5M10 4.5V9M10 15v4.5M15 7.5v3M15 13.5v3M20 9.5v1.5M20 13v1.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>',
  ),
  snail: svg(`<path d="M10.5 12h3V9h-6v6h9V6h-12v12h15" ${STROKE}/>`),
  rose: svg(roseIcon()),
  heart: svg(
    `<path d="M12 20.5C7.2 16.6 4 13.5 4 9.6A4.4 4.4 0 0 1 12 7.3A4.4 4.4 0 0 1 20 9.6C20 13.5 16.8 16.6 12 20.5Z" ${STROKE}/>`,
  ),
  tree: svg(
    dots([[12, 4.8], [7.4, 11.8], [16.6, 11.8], [4.8, 19], [9.8, 19], [14.2, 19], [19.2, 19]], 1.8) +
      `<path d="M12 4.8L7.4 11.8M12 4.8l4.6 7M7.4 11.8 4.8 19M7.4 11.8l2.4 7.2M16.6 11.8l-2.4 7.2M16.6 11.8 19.2 19" fill="none" stroke="currentColor" stroke-width="1" opacity=".55"/>`,
  ),
  hex: svg(hexIcon()),
  star: svg(
    `<path d="M${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
      .map((k) => {
        const a = -Math.PI / 2 + (k * Math.PI) / 5;
        const r = k % 2 ? 3.9 : 9;
        return `${(12 + r * Math.cos(a)).toFixed(2)} ${(12.4 + r * Math.sin(a)).toFixed(2)}`;
      })
      .join('L')}Z" ${STROKE}/>`,
  ),
  infinity: svg(
    curveIcon((t) => {
      const d = 1 + Math.sin(t) ** 2;
      return [Math.cos(t) / d, (Math.sin(t) * Math.cos(t)) / d];
    }, 9, 15),
  ),
  butterfly: svg(
    curveIcon((t) => {
      const r = Math.exp(Math.cos(t)) - 2 * Math.cos(4 * t);
      return [r * Math.sin(t), -r * Math.cos(t)];
    }, 2.3, 2.3),
  ),
  lissajous: svg(curveIcon((t) => [Math.cos(3 * t), Math.sin(2 * t)])),
  snowflake: svg(
    '<path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity=".6"/>' +
      dots([[12, 12], [12, 5], [12, 19], [6.6, 9], [17.4, 15], [17.4, 9], [6.6, 15]], 1.7),
  ),
  donut: svg('<circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="4.4" stroke-dasharray="9.3 1.7"/>'),
  wave: svg(curveIcon((t) => [(t / (Math.PI * 2)) * 2 - 1, -Math.sin(1.5 * t)], 9, 5)),
  helix: svg(
    curveIcon((t) => [(t / (Math.PI * 2)) * 2 - 1, Math.cos(1.5 * t)], 9, 6) +
      curveIcon(flipped((t) => [(t / (Math.PI * 2)) * 2 - 1, Math.cos(1.5 * t)]), 9, 6),
  ),
  hilbert: svg('<path d="M4.5 4.5H9.5V9.5H4.5V19.5H9.5V14.5H14.5V19.5H19.5V9.5H14.5V4.5H19.5" ' + STROKE + '/>'),
  hourglass: svg(
    dots(
      [
        [5, 5],
        [9.5, 5],
        [14.5, 5],
        [19, 5],
        [9.5, 12],
        [14.5, 12],
        [5, 19],
        [9.5, 19],
        [14.5, 19],
        [19, 19],
      ],
      1.6,
    ),
  ),
};

/** Icon of a five-pointed star. */
function starIcon() {
  const pts = [];
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 5;
    const r = k % 2 ? 3.7 : 8.8;
    pts.push(`${(12 + r * Math.cos(a)).toFixed(2)} ${(12.3 + r * Math.sin(a)).toFixed(2)}`);
  }
  return `<path d="M${pts.join('L')}Z" fill="currentColor"/>`;
}

const GLYPH_ICONS = {
  circle: svg('<circle cx="12" cy="12" r="7.6" fill="currentColor"/>'),
  square: svg('<rect x="4.6" y="4.6" width="14.8" height="14.8" rx="1.8" fill="currentColor"/>'),
  triangle: svg('<path d="M12 4.2 20.4 19.4H3.6z" fill="currentColor"/>'),
  diamond: svg('<path d="M12 3.6 20.4 12 12 20.4 3.6 12z" fill="currentColor"/>'),
  star: svg(starIcon()),
  hexagon: svg('<path d="M12 3.8 19.4 8v8L12 20.2 4.6 16V8z" fill="currentColor"/>'),
};

/* ------------------------------------------------------------------ */
/* state                                                               */
/* ------------------------------------------------------------------ */

const storage = safeStorage();
const S = loadState(storage, location.search);
// a first visit starts with a random layout; its seed (Data tab) makes it repeatable
if (!hasSavedState(storage) && !new URLSearchParams(location.search).has('seed')) S.seed = randomSeed();
// English until the visitor picks another language (the RU/EN button or ?lang=ru)
let lang = initialLang(S.lang);
let t = makeT(lang);

let playing = false;
/** Start playing automatically after the data is rebuilt. */
let autoplay = true;
let angle = 0;
let colors = [];
let colorsDirty = true;
let needResize = false;
const resizeObserver =
  typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver(() => {
        needResize = true;
      })
    : null;
/** Bumped whenever something that is painted changes outside the runs. */
let sceneVersion = 0;
/** Key of the scene that is currently on the canvases. */
let drawnKey = '';
let acc = 0;
let hudAt = 0;
let saveTimer = 0;
let toastTimer = 0;
let lastFrame = nowMs();

let photoSource = null;
let photo = null;

let audio = null;
let sound = null;

/** The browser has no GPU: canvases are then kept in main memory, which is much faster. */
const SOFTWARE = isSoftwareRenderer();

/** @type {Racer[]} */
const racers = [];
/**
 * The video export. `auto` / `rate` are the pace of the recording in
 * operations per second: automatic (the sort fills the chosen length) or set
 * by hand, before or while recording.
 */
const video = { active: false, url: null, timer: 0, auto: true, rate: 0, done: false };

const SWEEP_MS = 900;
/** The least time a video keeps running after the last sort, so the final chord rings out. */
const FINISH_TAIL = 1.3;
const N_MIN = LIMITS.n[0];
const N_MAX = LIMITS.n[1];
const QUICK_COUNTS = [8, 16, 32, 64, 128, 256, 512, 1024];
const STAT_KEYS = ['comparisons', 'swaps', 'writes', 'reads', 'ops', 'time'];
const TABS = ['look', 'data', 'battle', 'sound', 'video'];
const RACER_STAT_KEYS = ['ops', 'comparisons', 'swaps', 'writes', 'time'];

const mainStats = {};

const sliderToN = (x) => Math.round(N_MIN * Math.pow(N_MAX / N_MIN, clamp(x, 0, 1000) / 1000));
const nToSlider = (n) => Math.round((1000 * Math.log(clamp(n, N_MIN, N_MAX) / N_MIN)) / Math.log(N_MAX / N_MIN));

function stops() {
  return S.gradient === CUSTOM_ID ? S.custom.stops : GRADIENT_BY_ID[S.gradient].stops;
}

function racerIds() {
  return [S.alg, ...(S.battle ? S.rivals : [])];
}

/** Array size after the per-algorithm caps. */
function effectiveN() {
  let n = S.list.length || S.n;
  for (const id of racerIds()) {
    const cap = getAlgorithm(id).cap;
    if (cap) n = Math.min(n, cap);
  }
  if (photoSource) {
    // the picture is only complete on a square grid
    const side = Math.max(2, Math.floor(Math.sqrt(n)));
    n = side * side;
  }
  return n;
}

/** The array every racer starts with: a list of your own, or the order the seed gives. */
function initialValues(n) {
  if (S.list.length) return listToValues(S.list.slice(0, n));
  return makeValues(n, S.order, seededRandom(S.seed));
}

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveState(safeStorage(), S), 150);
}

function toast(message) {
  const node = $('#toast');
  node.textContent = message;
  node.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove('show'), 2400);
}

/* ------------------------------------------------------------------ */
/* panel rendering                                                     */
/* ------------------------------------------------------------------ */

function renderAlgorithms() {
  const root = $('#alg-groups');
  root.textContent = '';
  for (const cat of CATEGORIES) {
    const list = ALGORITHMS.filter((a) => a.cat === cat);
    const chips = el('div', { className: 'chips' });
    for (const alg of list) {
      const name = localName(alg, lang);
      chips.append(
        el(
          'button',
          {
            type: 'button',
            className: `chip${alg.id === S.alg ? ' active' : ''}`,
            title: `${name} — ${alg.complexity}\n${alg.desc[lang] || alg.desc.en}`,
            dataset: { alg: alg.id },
          },
          [name],
        ),
      );
    }
    root.append(
      el('section', { className: 'alg-group' }, [
        el('h3', {}, [t(`cat_${cat}`), el('span', { className: 'count' }, [String(list.length)])]),
        chips,
      ]),
    );
  }
}

function renderShapes() {
  for (const root of $$('.shape-grid')) {
    root.textContent = '';
    for (const shape of SHAPES) {
      root.append(
        el(
          'button',
          {
            type: 'button',
            className: `shape-btn${shape.id === S.shape ? ' active' : ''}`,
            title: localName(shape, lang),
            'aria-label': localName(shape, lang),
            dataset: { shape: shape.id },
          },
          [el('span', { className: 'ico', html: SHAPE_ICONS[shape.id] }), el('span', {}, [localName(shape, lang)])],
        ),
      );
    }
  }
}

function renderGlyphs() {
  const root = $('#glyphs');
  root.textContent = '';
  for (const glyph of GLYPHS) {
    root.append(
      el(
        'button',
        {
          type: 'button',
          className: `shape-btn${glyph.id === S.glyph ? ' active' : ''}`,
          title: localName(glyph, lang),
          'aria-label': localName(glyph, lang),
          dataset: { glyph: glyph.id },
        },
        [el('span', { className: 'ico', html: GLYPH_ICONS[glyph.id] }), el('span', {}, [localName(glyph, lang)])],
      ),
    );
  }
}

function renderGradients() {
  const add = (root, id, name, css, extra = '') => {
    root.append(
      el(
        'button',
        {
          type: 'button',
          className: `grad-btn${extra}${S.gradient === id ? ' active' : ''}`,
          title: name,
          'aria-label': name,
          dataset: { grad: id },
        },
        [el('span', { className: 'grad-swatch', style: `background:${css}` }), el('span', { className: 'grad-name' }, [name])],
      ),
    );
  };
  for (const root of $$('.grad-grid')) {
    root.textContent = '';
    for (const g of GRADIENT_PRESETS) add(root, g.id, localName(g, lang), gradientCSS(g.stops));
    add(root, CUSTOM_ID, t('custom'), gradientCSS(S.custom.stops, { reverse: S.custom.reverse }), ' wide');
  }
  $('#custom-grad').hidden = S.gradient !== CUSTOM_ID;
}

function updateGradPreview() {
  const css = gradientCSS(S.custom.stops, { reverse: S.custom.reverse });
  $('#grad-preview').style.background = css;
  for (const swatch of $$('.grad-btn.wide .grad-swatch')) swatch.style.background = css;
}

function renderStops() {
  const root = $('#stops');
  root.textContent = '';
  S.custom.stops.forEach((stop, index) => {
    const color = el('input', { type: 'color', value: stop.c, 'aria-label': t('stopColor') });
    const pos = el('input', {
      type: 'range',
      min: '0',
      max: '100',
      step: '1',
      value: String(Math.round(stop.p * 100)),
      'aria-label': t('stopPos'),
    });
    const out = el('output', {}, [`${Math.round(stop.p * 100)}%`]);
    const remove = el('button', {
      type: 'button',
      className: 'stop-remove',
      title: t('removeStop'),
      'aria-label': t('removeStop'),
      html: ICONS.close,
    });
    remove.disabled = S.custom.stops.length <= 2;
    color.addEventListener('input', () => {
      S.custom.stops[index].c = color.value;
      customChanged();
    });
    pos.addEventListener('input', () => {
      S.custom.stops[index].p = Number(pos.value) / 100;
      out.textContent = `${pos.value}%`;
      customChanged();
    });
    remove.addEventListener('click', () => {
      S.custom.stops = removeStop(S.custom.stops, index) || S.custom.stops;
      renderStops();
      customChanged();
    });
    root.append(el('div', { className: 'stop' }, [color, pos, out, remove]));
  });
  $('#btn-reverse').setAttribute('aria-pressed', S.custom.reverse ? 'true' : 'false');
  updateGradPreview();
}

function customChanged() {
  S.custom.stops = normalizeStops(S.custom.stops) || S.custom.stops;
  colorsDirty = true;
  updateGradPreview();
  save();
}

function renderBackgrounds() {
  for (const root of $$('.bg-grid')) {
    root.textContent = '';
    for (const bg of BACKGROUNDS) {
      root.append(
        el('button', {
          type: 'button',
          className: `bg-btn${bg.id === S.bg ? ' active' : ''}`,
          title: localName(bg, lang),
          'aria-label': localName(bg, lang),
          style: `background:${backgroundCSS(bg)}`,
          dataset: { bg: bg.id },
        }),
      );
    }
  }
}

function chipList(root, items, activeId, dataKey) {
  root.textContent = '';
  for (const [id, name] of items) {
    root.append(
      el(
        'button',
        {
          type: 'button',
          className: `chip${id === activeId ? ' active' : ''}`,
          dataset: { [dataKey]: String(id) },
        },
        [name],
      ),
    );
  }
}

const renderOrders = () =>
  chipList($('#orders'), ORDERS.map((o) => [o, orderName(o, lang)]), S.order, 'order');
const renderQuickCounts = () =>
  chipList($('#quick-counts'), QUICK_COUNTS.map((n) => [n, String(n)]), S.n, 'n');
const renderVoices = () =>
  chipList($('#voices'), VOICES.map((v) => [v.id, localName(v, lang)]), S.voice, 'voice');
/** The preset whose settings the editor holds right now, if any. */
const currentPreset = () =>
  SYNTH_PRESETS.find((p) => JSON.stringify(presetSynth(p.id)) === JSON.stringify(S.synth))?.id ?? null;
const renderPresets = () =>
  chipList(
    $('#synth-presets'),
    SYNTH_PRESETS.map((p) => [p.id, localName(p, lang)]),
    currentPreset(),
    'preset',
  );
const renderDurations = () =>
  chipList(
    $('#durations'),
    DURATIONS.map((d) => [d, d ? t(`dur${d}`) : t('durFull')]),
    S.videoDur,
    'dur',
  );

/* ------------------------------------------------------------------ */
/* racers                                                              */
/* ------------------------------------------------------------------ */

function makeStatEls(root, keys) {
  const map = {};
  for (const key of keys) {
    const value = el('span', { className: 'stat-v' }, ['0']);
    // all operations of a racer take a row of their own
    root.append(
      el('div', { className: key === 'ops' ? 'stat total' : 'stat' }, [
        value,
        el('span', { className: 'stat-k' }, [t(key)]),
      ]),
    );
    map[key] = value;
  }
  return map;
}

function fillAlgorithmSelect(select, selected, taken = []) {
  const blocked = new Set(taken);
  select.textContent = '';
  for (const cat of CATEGORIES) {
    const group = el('optgroup', { label: t(`cat_${cat}`) });
    for (const alg of ALGORITHMS.filter((a) => a.cat === cat)) {
      const option = el('option', { value: alg.id }, [localName(alg, lang)]);
      // two racers never sort with the same algorithm
      option.disabled = blocked.has(alg.id);
      group.append(option);
    }
    select.append(group);
  }
  select.value = selected;
}

/** The racers of the Battle tab: the first two are in the markup, the others are added here. */
function renderDuel() {
  const ids = racerIds();
  fillAlgorithmSelect($('#duel-a'), S.alg, ids.slice(1));
  fillAlgorithmSelect($('#duel-b'), S.rivals[0], [S.alg, ...S.rivals.slice(1)]);
  const more = $('#duel-more');
  more.textContent = '';
  S.rivals.slice(1).forEach((id, k) => {
    const index = k + 2;
    const select = el('select', {
      className: 'racer-alg',
      'aria-label': t('racerAlgorithm'),
      dataset: { index: String(index) },
    });
    fillAlgorithmSelect(select, id, [S.alg, ...S.rivals.filter((_, i) => i !== k + 1)]);
    const remove = el('button', {
      type: 'button',
      className: 'racer-remove',
      title: t('removeRival'),
      'aria-label': t('removeRival'),
      dataset: { remove: String(index) },
      html: ICONS.close,
    });
    more.append(
      el('div', { className: 'duel-row' }, [el('span', { className: 'racer-num' }, [String(index + 1)]), select, remove]),
    );
  });
  // with a single algorithm there is nobody to swap or to remove
  $('#btn-swap').hidden = !S.battle;
  for (const button of $$('#duel [data-remove]')) button.hidden = !S.battle;
  $('#racer-count').textContent = S.battle ? t('racersCount', { n: ids.length, max: MAX_RACERS }) : '';
}

/** The switch above the stage: one algorithm or a battle. */
function renderMode() {
  for (const button of $$('.mode-btn')) {
    const on = (button.dataset.mode === 'battle') === S.battle;
    button.classList.toggle('active', on);
    button.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
}

function showTab(id) {
  for (const button of $$('.tab-btn')) {
    const on = button.dataset.tab === id;
    button.classList.toggle('active', on);
    button.setAttribute('aria-selected', on ? 'true' : 'false');
  }
  for (const tab of TABS) $(`#tab-${tab}`).hidden = tab !== id;
}

function buildRacers() {
  const wrap = $('#racers');
  // the boxes of the previous racers leave the page: stop watching their size
  if (resizeObserver) for (const r of racers) resizeObserver.unobserve(r.canvas.parentElement);
  wrap.textContent = '';
  racers.length = 0;
  const ids = racerIds();
  wrap.classList.toggle('solo', ids.length === 1);
  wrap.classList.toggle('dense', ids.length >= 5);
  wrap.dataset.count = String(ids.length);
  $('#stage').classList.toggle('battle', ids.length > 1);

  ids.forEach((id, index) => {
    const canvas = el('canvas');
    const select = el('select', { className: 'racer-alg', 'aria-label': t('racerAlgorithm') });
    fillAlgorithmSelect(select, id, ids.filter((_, i) => i !== index));
    select.addEventListener('change', () => chooseRacer(index, select.value));
    const complexity = el('span', { className: 'badge' }, [getAlgorithm(id).complexity]);
    // under the name of the method: the place it took, once it has finished
    const place = el('div', { className: 'racer-place', role: 'status' });
    const remove = el('button', {
      type: 'button',
      className: 'racer-remove',
      title: t('removeRival'),
      'aria-label': t('removeRival'),
      html: ICONS.close,
    });
    remove.addEventListener('click', () => removeRacer(index));
    const stats = el('div', { className: 'racer-stats' });
    const box = el('div', { className: 'racer-canvas' }, [canvas]);
    const card = el('article', { className: 'racer' }, [
      el('div', { className: 'racer-head' }, [
        el('span', { className: 'racer-num' }, [String(index + 1)]),
        select,
        complexity,
        remove,
        place,
      ]),
      box,
      stats,
    ]);
    wrap.append(card);
    if (resizeObserver) resizeObserver.observe(box);
    racers.push({
      index,
      algId: id,
      el: card,
      canvas,
      renderer: new Renderer(canvas, { software: SOFTWARE }),
      run: null,
      hiMask: new Uint8Array(0),
      finishedAt: 0,
      winner: false,
      select,
      complexity,
      placeEl: place,
      place: 0,
      remove,
      stats,
      statsEls: makeStatEls(stats, RACER_STAT_KEYS),
    });
  });
  layoutCanvases();
  resetRuns();
}

function relabelRacers() {
  const ids = racerIds();
  for (const r of racers) {
    fillAlgorithmSelect(r.select, r.algId, ids.filter((_, i) => i !== r.index));
    if (r.place) showPlace(r);
    r.remove.title = t('removeRival');
    r.remove.setAttribute('aria-label', t('removeRival'));
    r.select.setAttribute('aria-label', t('racerAlgorithm'));
    r.stats.textContent = '';
    r.statsEls = makeStatEls(r.stats, RACER_STAT_KEYS);
  }
}

function layoutCanvases() {
  const dpr = window.devicePixelRatio || 1;
  for (const r of racers) {
    const box = r.canvas.parentElement.getBoundingClientRect();
    r.renderer.resize(box.width, box.height, dpr);
  }
  sceneVersion++;
}

function resetRuns() {
  const n = effectiveN();
  const values = initialValues(n);
  for (const r of racers) {
    r.run = new Run(r.algId, values);
    r.hiMask = new Uint8Array(n);
    r.finishedAt = 0;
    r.winner = false;
    r.place = 0;
    r.el.classList.remove('won');
    r.placeEl.textContent = '';
    r.placeEl.className = 'racer-place';
    r.select.value = r.algId;
    r.complexity.textContent = r.run.alg.complexity;
  }
  if (photoSource) buildPhoto(n);
  colorsDirty = true;
  sceneVersion++;
  acc = 0;
  updateStageHead();
  updateCapHint();
  updateSliderOutputs();
  updateHud(true);
  renderData(values);
  if (autoplay) start();
  else updatePlayButton();
}

/* ------------------------------------------------------------------ */
/* stage text, HUD                                                     */
/* ------------------------------------------------------------------ */

function updateStageHead() {
  const alg = getAlgorithm(S.alg);
  $('#alg-title').textContent = localName(alg, lang);
  $('#alg-desc').textContent = alg.desc[lang] || alg.desc.en;
  $('#alg-complexity').textContent = alg.complexity;
  $('#alg-own').hidden = alg.cat !== 'own';
}

function updateCapHint() {
  const n = effectiveN();
  const hint = $('#cap-hint');
  hint.hidden = n >= (S.list.length || S.n);
  hint.textContent = photoSource ? t('photoSquare', { n }) : t('capped', { n });
}

function setStats(els, run) {
  if (!run) return;
  els.comparisons.textContent = formatInt(run.comparisons);
  els.swaps.textContent = formatInt(run.swaps);
  els.writes.textContent = formatInt(run.writes);
  if (els.reads) els.reads.textContent = formatInt(run.reads);
  if (els.ops) els.ops.textContent = formatInt(run.ops);
  if (els.time) els.time.textContent = formatTime(run.elapsed);
}

/** The numbers of the whole stage: in a battle they add up all racers. */
function stageTotals() {
  const total = { comparisons: 0, swaps: 0, writes: 0, reads: 0, ops: 0, elapsed: 0 };
  for (const r of racers) {
    const run = r.run;
    if (!run) continue;
    total.comparisons += run.comparisons;
    total.swaps += run.swaps;
    total.writes += run.writes;
    total.reads += run.reads;
    total.ops += run.ops;
    total.elapsed = Math.max(total.elapsed, run.elapsed);
  }
  return total;
}

function updateHud(force) {
  const now = nowMs();
  if (!force && now - hudAt < 100) return;
  hudAt = now;
  setStats(mainStats, stageTotals());
  for (const r of racers) setStats(r.statsEls, r.run);
}

function updatePlayButton() {
  const button = $('#btn-play');
  button.innerHTML = playing ? ICONS.pause : ICONS.play;
  const label = t(playing ? 'pause' : 'play');
  button.title = label;
  button.setAttribute('aria-label', label);
}

function updateSliderOutputs() {
  const ops = speedToOps(S.speed);
  $('#speed-out').textContent = Number.isFinite(ops) ? `${formatOps(ops)} ${t('opsPerSec')}` : t('maxSpeed');
  $('#glow-out').textContent = `${S.glow}%`;
  $('#size-out').textContent = `${S.size}%`;
  $('#spin-out').textContent = `${S.spin}%`;
  $('#volume-out').textContent = `${S.volume}%`;
  $('#count-out').textContent = String(effectiveN());
}

function updateRivalButton() {
  $('#btn-add-rival').hidden = !S.battle || S.rivals.length >= LIMITS.maxRivals;
}

/* ------------------------------------------------------------------ */
/* the Data tab: seed, inversions, a list of your own                  */
/* ------------------------------------------------------------------ */

/** The most notes one part of "compare by ear" plays. */
const MELODY_NOTES = 128;
let listenTimer = 0;

/** The Data tab follows the array every racer got. */
function renderData(values) {
  renderInversions(values);
  renderSeed();
  lockDataControls();
}

/** How far the layout is from being sorted: the share of pairs that are out of order. */
function renderInversions(values) {
  const n = values.length;
  const most = (n * (n - 1)) / 2;
  const count = most ? countInversions(values) : 0;
  const share = most ? count / most : 0;
  $('#inversions-out').textContent = `${formatInt(count)} · ${Math.round(share * 100)}%`;
  $('#inversions-bar').style.width = `${(share * 100).toFixed(1)}%`;
}

function renderSeed() {
  const field = $('#seed');
  // while the seed is being typed the field keeps what was typed: it is padded when it loses the focus
  if (document.activeElement !== field) field.value = formatSeed(S.seed);
  const note = $('#seed-note');
  note.hidden = S.list.length > 0 || SEEDED_ORDERS.includes(S.order);
  note.textContent = t('seedUnused', { order: orderName(S.order, lang) });
}

/**
 * A new seed for the layout. The seed only means something for the random
 * orders: any other order makes way for the shuffle.
 *
 * @param {string|number} value
 * @param {boolean} [typing] the seed is still being typed: leave the field alone
 */
function setSeed(value, typing = false) {
  const seed = parseSeed(value);
  if (seed === null) return;
  const order = SEEDED_ORDERS.includes(S.order) ? S.order : 'shuffle';
  const changed = seed !== S.seed || order !== S.order;
  S.seed = seed;
  S.order = order;
  if (!typing) $('#seed').value = formatSeed(seed);
  if (!changed) return;
  renderOrders();
  resetRuns();
  save();
}

/** A list of your own takes the place of the count, the order and the seed. */
function lockDataControls() {
  const locked = S.list.length > 0;
  $('#count').disabled = locked;
  $('#seed').disabled = locked;
  $('#btn-seed-roll').disabled = locked;
  $('#photo-input').disabled = locked;
  $('#photo-btn').classList.toggle('disabled', locked);
  for (const chip of $$('#orders .chip, #quick-counts .chip')) chip.disabled = locked;
  const note = $('#list-note');
  note.hidden = !locked;
  note.textContent = t('listActive', { n: S.list.length });
}

/** The list of your own, as it is written in the text box. */
function renderList() {
  $('#own-list').value = S.list.join(', ');
  $('#own-list-error').hidden = true;
  $('#btn-list-clear').hidden = !S.list.length;
}

function applyList() {
  const parsed = parseList($('#own-list').value);
  const error = $('#own-list-error');
  error.hidden = parsed.ok;
  if (!parsed.ok) {
    error.textContent = t(`listError_${parsed.error}`, { token: parsed.token });
    return;
  }
  if (photoSource) clearPhoto(false);
  S.list = parsed.values;
  renderList();
  resetRuns();
  save();
}

/** Sixteen different numbers below 100, in no particular order. */
function sampleList() {
  const pool = Array.from({ length: 99 }, (_, i) => i + 1);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  $('#own-list').value = pool.slice(0, 16).join(', ');
  applyList();
}

function clearList() {
  S.list = [];
  renderList();
  resetRuns();
  save();
}

/** Seconds one part of "compare by ear" lasts. */
const listenSeconds = (n) => clamp(n * 0.05, 1, 4);

/** Hear the layout as it is now, then the same array sorted. */
async function listenArray() {
  const run = racers[0] && racers[0].run;
  if (!run || run.n < 2) return;
  if (!ensureAudio()) {
    toast(t('soundUnsupported'));
    return;
  }
  // the sort would play over it
  if (playing) stop();
  try {
    await audio.resume();
  } catch {
    /* the browser wants a user gesture first */
  }
  updateSoundButton();
  const values = run.values.slice();
  const sorted = values.slice().sort((x, y) => x - y);
  const step = listenSeconds(values.length) / Math.min(values.length, MELODY_NOTES);
  const first = sound.melody(values, { step, maxNotes: MELODY_NOTES });
  const last = sound.melody(sorted, { step, delay: first + 0.4, maxNotes: MELODY_NOTES });
  if (!(last > 0)) {
    toast(t('soundUnsupported'));
    return;
  }
  const button = $('#btn-listen');
  button.classList.add('active');
  clearTimeout(listenTimer);
  listenTimer = setTimeout(() => button.classList.remove('active'), last * 1000);
}

/* ------------------------------------------------------------------ */
/* playback                                                            */
/* ------------------------------------------------------------------ */

function start() {
  playing = true;
  autoplay = true;
  lastFrame = nowMs();
  updatePlayButton();
}

function stop() {
  playing = false;
  autoplay = false;
  updatePlayButton();
}

function togglePlay() {
  if (playing) stop();
  else {
    if (racers.length && racers.every((r) => r.run.finished)) resetRuns();
    start();
  }
}

function stepRun(r, count, budgetMs) {
  const run = r.run;
  const audible = soundRunning();
  if (audible) sound.setPan(racers.length > 1 ? (r.index / (racers.length - 1)) * 1.2 - 0.6 : 0);
  const started = nowMs();
  let done = 0;
  while (done < count) {
    if (!run.step()) break;
    done++;
    if (audible) sound.event(run.hiType, run.values, evI(run.lastEvent), evJ(run.lastEvent));
    if ((done & 63) === 0 && nowMs() - started > budgetMs) break;
  }
  return done;
}

/** The place a finished racer took, written under the name of its method. */
function showPlace(r) {
  r.placeEl.textContent = t(placeKey(r.place), { n: r.place });
  r.placeEl.className = `racer-place ${placeClass(r.place)}`;
}

function finishRacer(r, now) {
  r.finishedAt = now;
  const place = racers.filter((x) => x.finishedAt).length - 1;
  if (racers.length > 1) {
    r.place = place + 1;
    showPlace(r);
    if (!racers.some((x) => x.winner)) {
      r.winner = true;
      r.el.classList.add('won');
    }
  }
  // the jingle: in a battle every racer plays the next note as it finishes
  if (soundRunning()) sound.complete(place, racers.length, place === racers.length - 1);
}

function advance(dt, now) {
  const ops = speedToOps(S.speed);
  let count;
  if (Number.isFinite(ops)) {
    acc += ops * dt;
    count = Math.floor(acc);
    acc -= count;
  } else {
    count = Infinity;
  }
  let active = false;
  for (const r of racers) {
    if (r.run.finished) continue;
    active = true;
    stepRun(r, count, 12);
    r.run.elapsed += dt;
    if (r.run.finished) finishRacer(r, now);
  }
  if (!active) {
    playing = false;
    updatePlayButton();
  }
}

function stepOnce() {
  stop();
  const now = nowMs();
  for (const r of racers) {
    if (r.run.finished) continue;
    stepRun(r, 1, 12);
    if (r.run.finished) finishRacer(r, now);
  }
  updateHud(true);
}

function restart() {
  resetRuns();
}

function shuffle() {
  S.order = 'shuffle';
  S.seed = randomSeed();
  if (S.list.length) {
    // a list of your own keeps its numbers and gets another order
    for (let i = S.list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [S.list[i], S.list[j]] = [S.list[j], S.list[i]];
    }
    renderList();
  }
  renderOrders();
  resetRuns();
  save();
}

/** Rebuild everything that depends on the list of racers. */
function syncRacers() {
  renderAlgorithms();
  buildRacers();
  renderDuel();
  renderMode();
  updateRivalButton();
}

/** The first racer (the algorithm chosen in the list on the left). */
function setAlgorithm(id) {
  if (!ALG_BY_ID[id]) return;
  Object.assign(S, pickRacer(S, 0, id));
  syncRacers();
  save();
}

/** Racer `index` gets another algorithm; choosing one in the Battle tab turns the battle on. */
function chooseRacer(index, id) {
  if (!ALG_BY_ID[id]) return;
  Object.assign(S, pickRacer(S, index, id), { battle: true });
  syncRacers();
  save();
}

function removeRacer(index) {
  if (index === 0) {
    // the first racer leaves: the next one takes its place
    S.alg = S.rivals[0];
    S.rivals.shift();
  } else {
    S.rivals.splice(index - 1, 1);
  }
  if (!S.rivals.length) {
    // no rival left: a single algorithm again, with the next opponent ready for the next battle
    S.battle = false;
    S.rivals = [nextRival([S.alg])];
  }
  syncRacers();
  save();
}

function swapRacers() {
  [S.alg, S.rivals[0]] = [S.rivals[0], S.alg];
  syncRacers();
  save();
}

function setMode(battle) {
  S.battle = battle;
  syncRacers();
  if (battle) showTab('battle');
  save();
}

/* ------------------------------------------------------------------ */
/* drawing                                                             */
/* ------------------------------------------------------------------ */

function refreshColors() {
  if (!colorsDirty) return;
  colorsDirty = false;
  const n = racers.length ? racers[0].run.n : effectiveN();
  colors = makeColors(stops(), n, S.gradient === CUSTOM_ID && S.custom.reverse, photo);
  sceneVersion++;
}

/**
 * Everything the picture depends on, as a string. While it stays the same the
 * canvases are left alone, so an idle page does not keep the GPU busy.
 */
function sceneKey(now) {
  let key = `${sceneVersion}|${S.shape}|${S.glyph}|${S.bg}|${S.glow}|${S.size}|${S.labels ? 1 : 0}|${lang}|${angle}`;
  for (const r of racers) {
    const run = r.run;
    key += `|${r.algId}|${run.events}|${run.finished ? 1 : 0}`;
    if (run.finished && r.finishedAt) {
      // the finishing sweep moves across the picture (and stops at the end)
      key += `|${Math.min(run.n, Math.floor(((now - r.finishedAt) / SWEEP_MS) * run.n))}`;
    }
  }
  return key;
}

function statLines(run) {
  return [
    `${t('ops')}: ${formatInt(run.ops)}`,
    `${t('comparisons')}: ${formatInt(run.comparisons)}`,
    `${t('swaps')}: ${formatInt(run.swaps)}`,
    `${t('writes')}: ${formatInt(run.writes)}`,
  ];
}

function labelsFor(r) {
  const alg = r.run.alg;
  return { title: localName(alg, lang), subtitle: alg.complexity, lines: statLines(r.run) };
}

function sceneFor(run, hiMask, css, racer = null) {
  return {
    shape: S.shape,
    n: run.n,
    values: run.values,
    css,
    done: run.doneMask,
    hiMask,
    bg: getBackground(S.bg),
    glow: S.glow,
    size: S.size,
    angle,
    glyph: S.glyph,
    photo: S.shape === 'tiles' ? photo : null,
    labels: racer ? labelsFor(racer) : null,
  };
}

function draw(now) {
  refreshColors();
  for (const r of racers) {
    const run = r.run;
    const n = run.n;
    if (r.hiMask.length !== n) r.hiMask = new Uint8Array(n);
    r.hiMask.fill(0);
    for (const i of run.hi) if (i < n) r.hiMask[i] = 1;
    if (run.finished && r.finishedAt) {
      const k = Math.floor(((now - r.finishedAt) / SWEEP_MS) * n);
      if (k >= 0 && k < n) for (let q = 0; q < 4 && k + q < n; q++) r.hiMask[k + q] = 1;
    }
    r.renderer.render(sceneFor(run, r.hiMask, colors, S.labels ? r : null));
  }
  drawnKey = sceneKey(now);
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = clamp((now - lastFrame) / 1000, 0, 0.1);
  lastFrame = now;
  if (video.active) {
    recordFrame(now);
    return;
  }
  if (needResize) {
    needResize = false;
    layoutCanvases();
  }
  if (playing) advance(dt, now);
  if (S.spin > 0) angle += dt * (S.spin / 100) * (playing ? 1 : 0.25);
  refreshColors();
  if (sceneKey(now) !== drawnKey) draw(now);
  updateHud(false);
}

/* ------------------------------------------------------------------ */
/* sound                                                               */
/* ------------------------------------------------------------------ */

function ensureAudio() {
  if (audio) return true;
  audio = createAudioContext();
  if (!audio) return false;
  sound = new Sound(audio, { synth: S.synth });
  sound.setVoice(S.voice);
  sound.setVolume(S.volume / 100);
  audio.onstatechange = updateSoundButton;
  applySamples();
  return true;
}

/** Decode the uploaded files (once) and hand them to the mixer. */
function applySamples() {
  if (!sound || !audio) return;
  for (const kind of SAMPLE_KINDS) {
    const rec = sampleRecords[kind];
    if (!rec || rec.buffer || rec.decoding) continue;
    rec.decoding = true;
    decodeAudio(rec.bytes.slice(0)).then(
      (buffer) => {
        rec.decoding = false;
        if (sampleRecords[kind] !== rec) return;
        rec.buffer = buffer;
        rec.duration = buffer.duration;
        sound.setSample(kind, buffer, { follow: rec.follow });
        renderSamples();
      },
      () => {
        // a file the browser cannot play is of no use: forget it
        if (sampleRecords[kind] === rec) {
          delete sampleRecords[kind];
          if (sampleStore) sampleStore.remove(kind).catch(() => {});
          renderSamples();
        }
      },
    );
  }
}

/** `decodeAudioData` with both the promise and the callback form. */
function decodeAudio(bytes) {
  return new Promise((resolve, reject) => {
    const p = audio.decodeAudioData(bytes, resolve, reject);
    if (p && typeof p.then === 'function') p.then(resolve, reject);
  });
}

function soundRunning() {
  return !!(S.sound && audio && audio.state === 'running');
}

async function setSound(on) {
  if (on) {
    if (!ensureAudio()) {
      S.sound = false;
      toast(t('soundUnsupported'));
      updateSoundButton();
      return;
    }
    try {
      await audio.resume();
    } catch {
      /* the browser wants a user gesture first */
    }
    S.sound = true;
  } else {
    S.sound = false;
  }
  updateSoundButton();
  save();
}

/** Listen to the sound of your own from the Sound tab (it works with the sound switch off). */
async function previewSound(kind) {
  if (!ensureAudio()) {
    toast(t('soundUnsupported'));
    return;
  }
  try {
    await audio.resume();
  } catch {
    /* the browser wants a user gesture first */
  }
  updateSoundButton();
  // 'ops' and 'finish' are the editor's own sounds, anything else is an uploaded file
  const ok = kind === 'finish' ? sound.previewFinish() : kind === 'ops' ? sound.previewOps() : sound.previewSample(kind);
  if (!ok) toast(sound.hasSample(kind) ? t('soundUnsupported') : t('sampleNone'));
}

function resumeAudio() {
  if (S.sound && audio && audio.state !== 'running') {
    audio.resume().then(updateSoundButton, () => {});
  }
}

function updateSoundButton() {
  const on = soundRunning();
  const button = $('#btn-sound');
  const label = t(on ? 'soundOn' : 'soundOff');
  button.setAttribute('aria-pressed', on ? 'true' : 'false');
  button.setAttribute('aria-label', label);
  button.title = label;
  $('#sound-ico').innerHTML = on ? ICONS.soundOn : ICONS.soundOff;
  $('#sound-label').textContent = label;
  $('#sound-toggle').checked = S.sound;
}

/* ------------------------------------------------------------------ */
/* a sound of your own                                                 */
/* ------------------------------------------------------------------ */

/** The pitch shifts an operation can get, in semitones. */
const SHIFT_VALUES = Array.from({ length: 25 }, (_, k) => k - 12);
const shiftLabel = (n) => (n > 0 ? `+${n}` : String(n));

/** The controls of the custom voice: id, setting, value from the control, output id, label of the output. */
const SYNTH_FIELDS = [
  ['synth-wave', 'wave', String, null, null],
  ['synth-scale', 'scale', String, null, null],
  ['synth-octave', 'octave', (v) => Number(v) / 100, 'synth-octave-out', (v) => `${v}%`],
  ['synth-attack', 'attack', (v) => Number(v) / 1000, 'synth-attack-out', (v) => `${v} ms`],
  ['synth-dur', 'dur', (v) => Number(v) / 1000, 'synth-dur-out', (v) => `${v} ms`],
  ['synth-low', 'low', Number, 'synth-low-out', (v) => `${v} Hz`],
  [
    'synth-range',
    'range',
    (v) => Number(v) / 10,
    'synth-range-out',
    (v) => `${(Number(v) / 10).toFixed(1)} ${t('octaveUnit')}`,
  ],
];

/** The same for the custom jingle. */
const FINISH_FIELDS = [
  ['synth-finish-wave', 'wave', String, null, null],
  ['synth-finish-dur', 'dur', (v) => Number(v) / 1000, 'synth-finish-dur-out', (v) => `${v} ms`],
  ['synth-finish-gap', 'gap', (v) => Number(v) / 1000, 'synth-finish-gap-out', (v) => `${v} ms`],
];

/** Change the custom sound, hand it to the mixer and remember it. */
function updateSynth(change) {
  const next = sanitizeSynth(S.synth);
  change(next);
  S.synth = sanitizeSynth(next);
  if (sound) sound.setSynth(S.synth);
  save();
}

/** An edit of the voice of your own selects it right away, so that it can be heard. */
function useCustomVoice() {
  if (S.voice === CUSTOM_VOICE) return;
  S.voice = CUSTOM_VOICE;
  if (sound) sound.setVoice(S.voice);
  renderVoices();
}

/** A row for every kind of operation: its switch, loudness and pitch shift. */
function renderSynthOps() {
  const root = $('#synth-ops');
  root.textContent = '';
  for (const kind of OP_KINDS) {
    const op = S.synth.ops[kind];
    const name = t(`op_${kind}`);
    const on = el('input', { type: 'checkbox', checked: op.on, dataset: { opOn: kind } });
    const vol = el('input', {
      type: 'range',
      min: '0',
      max: '100',
      step: '1',
      value: String(op.vol),
      'aria-label': `${name}: ${t('opVol')}`,
      dataset: { opVol: kind },
    });
    const volOut = el('output', {}, [`${op.vol}%`]);
    const shift = el('select', { 'aria-label': `${name}: ${t('opShift')}`, dataset: { opShift: kind } });
    for (const value of SHIFT_VALUES) shift.append(el('option', { value: String(value) }, [shiftLabel(value)]));
    shift.value = String(op.shift);
    root.append(el('div', { className: 'op-row' }, [el('label', { className: 'op-name' }, [on, name]), vol, volOut, shift]));
  }
}

/** The jingle editor: a grid of notes, one column per step and one for the final chord. */
function renderJingle() {
  const root = $('#jingle');
  root.textContent = '';
  const f = S.synth.finish;
  root.append(el('span', { className: 'jingle-label' }));
  for (let step = 0; step < JINGLE_STEPS; step++) root.append(el('span', { className: 'jingle-step' }, [String(step + 1)]));
  root.append(el('span', { className: 'jingle-step chord' }, [t('chord')]));
  for (const semi of JINGLE_ROWS) {
    root.append(el('span', { className: 'jingle-label' }, [noteName(semi)]));
    for (let step = 0; step < JINGLE_STEPS; step++) {
      const on = f.melody[step] === semi;
      root.append(
        el('button', {
          type: 'button',
          className: `jingle-cell${on ? ' on' : ''}`,
          dataset: { step: String(step), semi: String(semi) },
          'aria-pressed': on ? 'true' : 'false',
          'aria-label': `${step + 1}: ${noteName(semi)}`,
        }),
      );
    }
    const inChord = f.chord.includes(semi);
    root.append(
      el('button', {
        type: 'button',
        className: `jingle-cell chord${inChord ? ' on' : ''}`,
        dataset: { chord: '1', semi: String(semi) },
        'aria-pressed': inChord ? 'true' : 'false',
        'aria-label': `${t('chord')}: ${noteName(semi)}`,
      }),
    );
  }
}

/** The value a control of the editor shows for a setting (sliders work in percent, milliseconds, tenths). */
function synthControlValue(key, value) {
  if (key === 'octave') return Math.round(value * 100);
  if (key === 'attack' || key === 'dur' || key === 'gap') return Math.round(value * 1000);
  if (key === 'range') return Math.round(value * 10);
  return value;
}

function renderSynth() {
  const s = S.synth;
  const show = (fields, values) => {
    for (const [id, key, , outId, format] of fields) {
      const input = $(`#${id}`);
      input.value = String(synthControlValue(key, values[key]));
      if (outId) $(`#${outId}`).textContent = format(input.value);
    }
  };
  show(SYNTH_FIELDS, s);
  show(FINISH_FIELDS, s.finish);
  $('#synth-finish-on').checked = s.finish.on;
  renderSynthOps();
  renderJingle();
}

/* ------------------------------------------------------------------ */
/* files of your own                                                   */
/* ------------------------------------------------------------------ */

/** Uploaded files by kind: `{ name, type, size, duration, bytes, follow, buffer? }`. */
const sampleRecords = {};
let sampleStore = null;

const sampleLabel = (kind) => (kind === 'finish' ? t('synthFinish') : t(`op_${kind}`));

/** A row for every kind of sound: the file that is loaded, or a button to load one. */
function renderSamples() {
  const root = $('#samples');
  if (!root) return;
  root.textContent = '';
  for (const kind of SAMPLE_KINDS) {
    const rec = sampleRecords[kind];
    const name = sampleLabel(kind);
    const info = rec ? `${rec.name} · ${rec.duration.toFixed(1)} s` : t('sampleNone');
    root.append(
      el('div', { className: `sample-row${rec ? ' on' : ''}`, dataset: { kind } }, [
        el('span', { className: 'sample-info' }, [
          el('span', { className: 'sample-name' }, [name]),
          el('span', { className: 'sample-file', title: info }, [info]),
        ]),
        el('label', { className: 'btn small file-btn' }, [
          t('sampleChoose'),
          el('input', { type: 'file', accept: 'audio/*', hidden: true, dataset: { sampleFile: kind } }),
        ]),
        el(
          'button',
          {
            type: 'button',
            className: 'btn small',
            title: t('samplePlay'),
            'aria-label': `${name}: ${t('samplePlay')}`,
            disabled: !rec,
            dataset: { samplePlay: kind },
          },
          ['▶'],
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'btn small',
            title: t('sampleRemove'),
            'aria-label': `${name}: ${t('sampleRemove')}`,
            disabled: !rec,
            dataset: { sampleClear: kind },
          },
          ['✕'],
        ),
      ]),
    );
  }
}

/** Read the files that were uploaded earlier and keep them ready. */
async function initSamples() {
  const handle = getSampleStore();
  await handle.promise;
  sampleStore = handle.store || (await openSampleStore(null));
  try {
    for (const rec of await sampleStore.list()) sampleRecords[rec.kind] = rec;
  } catch {
    // the database can be there but unusable (a private window): keep the files in memory
    sampleStore = await openSampleStore(null);
  }
  const first = SAMPLE_KINDS.map((kind) => sampleRecords[kind]).find(Boolean);
  if (first) $('#sample-follow').checked = first.follow;
  $('#samples-note').hidden = sampleStore.persistent;
  renderSamples();
  applySamples();
}

/** Load a file for one kind of sound. */
async function loadSampleFile(kind, file) {
  if (!SAMPLE_KINDS.includes(kind) || !file) return;
  if (file.size > SAMPLE_LIMITS.maxBytes) {
    toast(t('sampleTooBig', { mb: Math.round(SAMPLE_LIMITS.maxBytes / 1048576) }));
    return;
  }
  if (!ensureAudio()) {
    toast(t('soundUnsupported'));
    return;
  }
  try {
    await audio.resume();
  } catch {
    /* the browser wants a user gesture first */
  }
  updateSoundButton();
  let bytes;
  let buffer;
  try {
    bytes = await file.arrayBuffer();
    buffer = await decodeAudio(bytes.slice(0));
  } catch {
    toast(t('sampleError'));
    return;
  }
  const record = {
    kind,
    name: file.name,
    type: file.type,
    size: file.size,
    duration: buffer.duration,
    bytes,
    follow: $('#sample-follow').checked,
  };
  sampleRecords[kind] = record;
  sound.setSample(kind, buffer, { follow: record.follow });
  if (sampleStore) {
    try {
      await sampleStore.put(kind, record);
    } catch {
      $('#samples-note').hidden = false;
    }
  }
  renderSamples();
  toast(t('sampleLoaded', { name: file.name }));
}

/** Forget the file of one kind of sound. */
async function removeSample(kind) {
  const rec = sampleRecords[kind];
  if (!rec) return;
  delete sampleRecords[kind];
  if (sound) sound.clearSample(kind);
  if (sampleStore) {
    try {
      await sampleStore.remove(kind);
    } catch {
      /* it is gone from the mixer either way */
    }
  }
  renderSamples();
  toast(t('sampleRemoved'));
}

/** Whether the pitch of the uploaded files follows the value of the element. */
function setSampleFollow(follow) {
  for (const kind of SAMPLE_KINDS) {
    const rec = sampleRecords[kind];
    if (!rec) continue;
    rec.follow = follow;
    if (sampleStore) sampleStore.put(kind, rec).catch(() => {});
  }
  if (sound) sound.setSampleFollow(follow);
}

/* ------------------------------------------------------------------ */
/* photo puzzle                                                        */
/* ------------------------------------------------------------------ */

/**
 * Cut the picture into `n` square pieces.
 *
 * @param {number} n
 * @param {boolean} [cpu] keep the pieces in main memory (for the video canvas)
 */
function buildPhoto(n, cpu = SOFTWARE) {
  if (!photoSource) {
    photo = null;
    return;
  }
  const cols = Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  const tw = 48;
  const th = 48;
  const canvas = document.createElement('canvas');
  canvas.width = cols * tw;
  canvas.height = rows * th;
  const ctx = canvas.getContext('2d', cpu ? CPU_CANVAS : undefined);
  const sw = photoSource.naturalWidth || photoSource.width || 1;
  const sh = photoSource.naturalHeight || photoSource.height || 1;
  const scale = Math.max(canvas.width / sw, canvas.height / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  ctx.drawImage(photoSource, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);

  // The average colour of every piece comes from a copy with one pixel per
  // piece: reading pixels back from the canvas itself would move it out of
  // GPU memory, and then every tile drawn from it would need uploading again.
  const probe = document.createElement('canvas');
  probe.width = cols;
  probe.height = rows;
  const pctx = probe.getContext('2d', { willReadFrequently: true });
  pctx.imageSmoothingEnabled = true;
  pctx.imageSmoothingQuality = 'high';
  pctx.drawImage(canvas, 0, 0, cols, rows);
  const data = pctx.getImageData(0, 0, cols, rows).data;
  const colorsOut = [];
  for (let p = 0; p < cols * rows; p++) {
    colorsOut.push(`rgb(${data[p * 4]},${data[p * 4 + 1]},${data[p * 4 + 2]})`);
  }
  photo = { canvas, cols, rows, tw, th, colors: colorsOut };
}

function loadPhoto(file) {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    photoSource = img;
    S.shape = 'tiles';
    renderShapes();
    colorsDirty = true;
    $('#btn-photo-clear').hidden = false;
    // the count may have been rounded down to a square: start again with it
    resetRuns();
    URL.revokeObjectURL(url);
  };
  img.onerror = () => {
    toast(t('photoError'));
    URL.revokeObjectURL(url);
  };
  img.src = url;
}

function clearPhoto(rebuild = true) {
  photoSource = null;
  photo = null;
  colorsDirty = true;
  $('#btn-photo-clear').hidden = true;
  // the count goes back from the rounded square to the slider value
  if (rebuild) resetRuns();
}

/* ------------------------------------------------------------------ */
/* video                                                               */
/* ------------------------------------------------------------------ */


function videoStat(v, run, key) {
  switch (key) {
    case 'comparisons':
      return formatInt(run.comparisons);
    case 'swaps':
      return formatInt(run.swaps);
    case 'writes':
      return formatInt(run.writes);
    case 'reads':
      return formatInt(run.reads);
    case 'ops':
      return formatInt(run.ops);
    case 'rate':
      return formatOps(v.rate);
    case 'time':
      return formatTime(run.elapsed);
    default:
      return run.alg.complexity;
  }
}

/** Name and numbers of one racer, in the strip under its box. */
function drawVideoCaption(ctx, v, run, k, region, bg) {
  const [x, y, w] = region.cap;
  const { cols, label, value, rowPad } = region;
  let top = y;
  ctx.save();
  ctx.fillStyle = bg.fg;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  if (region.title) {
    ctx.globalAlpha = 0.95;
    ctx.font = `700 ${region.titleSize}px ${FONT}`;
    // a racer that has finished is named in the colour of its place
    const place = v.order.indexOf(k) + 1;
    const name = `${k + 1}. ${localName(run.alg, lang)}`;
    ctx.fillStyle = place ? placeColor(place) : bg.fg;
    ctx.fillText(name, x, top, w);
    if (place && typeof ctx.measureText === 'function') {
      // the place follows the name when there is room for it
      const label = t(placeKey(place), { n: place });
      const nameW = ctx.measureText(name).width;
      const gap = region.titleSize * 0.6;
      if (nameW + gap + ctx.measureText(label).width <= w) ctx.fillText(label, x + nameW + gap, top);
    }
    ctx.fillStyle = bg.fg;
    top += region.titleH;
  }
  const colW = w / cols;
  const rowH = label + value + rowPad;
  VIDEO_STATS.forEach((key, i) => {
    const cx = x + (i % cols) * colW;
    const cy = top + Math.floor(i / cols) * rowH;
    ctx.globalAlpha = 0.6;
    ctx.font = `500 ${label}px ${FONT}`;
    ctx.fillText(key === 'ops' ? t('vops') : t(key), cx, cy, colW - 6);
    ctx.globalAlpha = 0.95;
    ctx.font = `600 ${value}px ${MONO}`;
    ctx.fillText(videoStat(v, run, key), cx, cy + label + 4, colW - 6);
  });
  ctx.restore();
}

/**
 * A canvas that lives in main memory. The recorder has to read every frame
 * back anyway, and a GPU-backed canvas needs a slow readback for each one
 * (very slow when the browser renders in software).
 */
function createVideoCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d', CPU_CANVAS);
  return canvas;
}

function drawVideoFrame(v, elapsed) {
  const { ctx, W, H, runs, bg, css } = v;
  const single = runs.length === 1;
  paintBackground(ctx, W, H, bg);

  // header: the algorithm (or the battle) and the size of the array
  ctx.save();
  ctx.fillStyle = bg.fg;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.globalAlpha = 0.96;
  ctx.font = `800 84px ${FONT}`;
  ctx.fillText(single ? localName(runs[0].alg, lang) : t('battle'), 60, 96, W - 120);
  ctx.globalAlpha = 0.7;
  ctx.font = `600 38px ${FONT}`;
  const allOps = v.runs.reduce((sum, run) => sum + run.ops, 0);
  const sub = [single ? runs[0].alg.complexity : '', `${t('count')}: ${v.n}`, `${t('vops')}: ${formatInt(allOps)}`]
    .filter(Boolean)
    .join('  ·  ');
  ctx.fillText(sub, 60, 212, W - 120);
  ctx.restore();

  const regions = videoRegions(runs.length);
  const winner = v.order.length ? v.order[0] : -1;
  runs.forEach((run, k) => {
    const { box } = regions[k];
    const [x, y, w, h] = box;
    if (k === winner && !single) {
      // the first racer to finish gets a frame around its box
      ctx.save();
      ctx.strokeStyle = bg.fg;
      ctx.lineWidth = 4;
      ctx.globalAlpha = 0.55;
      ctx.strokeRect(x - 6, y - 6, w + 12, h + 12);
      ctx.restore();
    }
    ctx.save();
    ctx.translate(x, y);
    drawScene(ctx, w, h, sceneFor(run, v.hiMasks[k], css, false), {
      background: false,
      createCanvas: createVideoCanvas,
    });
    ctx.restore();
    drawVideoCaption(ctx, v, run, k, regions[k], bg);
  });

  // footer: progress bar and brand
  ctx.save();
  const barW = W - 120;
  // a fixed length fills up with time; "until sorted" with the work that is done
  const progress = v.untilDone ? doneFraction(v) : clamp(elapsed / v.seconds, 0, 1);
  ctx.globalAlpha = 0.25;
  ctx.fillStyle = bg.fg;
  ctx.fillRect(60, H - 96, barW, 8);
  ctx.globalAlpha = 0.9;
  ctx.fillRect(60, H - 96, barW * progress, 8);
  ctx.font = `700 30px ${FONT}`;
  ctx.globalAlpha = 0.6;
  ctx.textBaseline = 'bottom';
  // the seed makes a recording repeatable
  ctx.fillText(`sortingame${v.seedText}`, 60, H - 40);
  ctx.textAlign = 'right';
  ctx.fillText(formatTime(elapsed), W - 60, H - 40);
  ctx.restore();
}

/* pace ---------------------------------------------------------------- */

/** Length of the recording: the chosen one, or an estimate when it runs until the sort is done. */
function plannedSeconds(total) {
  return S.videoDur || clamp(total / 120, 6, 60);
}

/** The array every racer gets, and how many operations each of them needs for it. */
function measureRuns() {
  const n = effectiveN();
  const values = initialValues(n);
  const totals = racerIds().map((id) => countOps(getAlgorithm(id).fn, values, 3_000_000).ops);
  return { n, values, totals };
}

/** Seconds a video keeps running after the last sort: enough for the jingle to ring out. */
function finishTail(count) {
  // an uploaded sound of the finish is waited for as well
  const file = sampleRecords.finish;
  const seconds = file && file.duration ? Math.min(file.duration, SAMPLE_LIMITS.finishSeconds) : 0;
  return Math.max(FINISH_TAIL, finishSeconds(S.synth, count), seconds);
}

/** The seed as the footer of a video shows it (empty when the layout does not depend on it). */
function videoSeedText() {
  return !S.list.length && SEEDED_ORDERS.includes(S.order) ? `  ·  ${t('seedShort')} ${formatSeed(S.seed)}` : '';
}

/** Operations per second that make the slowest racer fill the length of the video. */
function plannedRate(totals, seconds) {
  // the sort ends a little early, so that the final chord has time to ring out
  return fitRate(Math.max(...totals), seconds - finishTail(totals.length), 1);
}

/** Operations the slowest racer still has to do. */
function remainingOps(v) {
  let rest = 0;
  v.runs.forEach((run, k) => {
    if (!run.finished) rest = Math.max(rest, v.totals[k] - run.ops);
  });
  return rest;
}

/** How far the slowest racer is, 0..1. */
function doneFraction(v) {
  let done = 1;
  v.runs.forEach((run, k) => {
    done = Math.min(done, run.finished ? 1 : run.ops / (v.totals[k] || 1));
  });
  return clamp(done, 0, 1);
}

function paceLabel(rate) {
  return Number.isFinite(rate) ? `${formatOps(rate)} ${t('opsPerSec')}` : t('maxSpeed');
}

function renderPace() {
  const slider = $('#video-speed');
  // nothing left to sort: the pace does not matter any more, the readout says "Auto"
  const known = video.rate > 0 && !video.done;
  if (known) slider.value = String(Math.round(opsToSpeed(video.rate)));
  $('#pace [data-pace="auto"]').classList.toggle('active', video.auto);
  const shown = video.auto && !known ? t('paceAuto') : paceLabel(known ? video.rate : speedToOps(Number(slider.value)));
  $('#video-speed-out').textContent = shown;
}

/** The pace is set by hand: from now on the recording runs at `rate` operations per second. */
function setPace(rate) {
  video.auto = false;
  video.rate = rate;
  video.done = false;
  renderPace();
}

/** Back to the automatic pace, fitted to what is left of the video. */
function setAutoPace() {
  video.auto = true;
  if (video.active) {
    const elapsed = (nowMs() - video.start) / 1000;
    const rest = remainingOps(video);
    video.done = rest === 0;
    if (rest > 0) video.rate = video.untilDone ? video.rate0 : fitRate(rest, video.seconds - video.tail - elapsed);
  } else {
    video.rate = 0;
    video.done = false;
  }
  renderPace();
}

function startRecording() {
  if (video.active) {
    finishRecording();
    return;
  }
  if (!VideoRecorder.isSupported()) {
    toast(t('videoUnsupported'));
    return;
  }
  playing = false;
  updatePlayButton();

  const canvas = createVideoCanvas(VIDEO_WIDTH, VIDEO_HEIGHT);
  const { n, values, totals } = measureRuns();
  const runs = racers.map((r) => new Run(r.algId, values));
  const total = Math.max(...totals);
  const seconds = plannedSeconds(total);
  if (photoSource) buildPhoto(n, true);

  const rate0 = plannedRate(totals, seconds);
  if (video.auto || !(video.rate > 0)) video.rate = rate0;
  Object.assign(video, {
    active: true,
    canvas,
    ctx: canvas.getContext('2d', CPU_CANVAS),
    W: VIDEO_WIDTH,
    H: VIDEO_HEIGHT,
    runs,
    totals,
    n,
    css: makeColors(stops(), n, S.gradient === CUSTOM_ID && S.custom.reverse, photo),
    bg: getBackground(S.bg),
    seedText: videoSeedText(),
    // operations per second: the automatic pace, or the one set by hand
    rate0,
    tail: finishTail(runs.length),
    done: false,
    untilDone: !S.videoDur,
    acc: 0,
    last: nowMs(),
    seconds,
    start: nowMs(),
    frames: 0,
    statusAt: 0,
    hiMasks: runs.map(() => new Uint8Array(n)),
    /** Racers in the order they finished; the first one is the winner. */
    order: [],
    /** Video time at which the last sort finished. */
    doneAt: 0,
  });
  const audioStream = soundRunning() ? sound.stream : null;
  video.rec = new VideoRecorder(canvas, { audioStream });
  video.rec.start();
  // requestAnimationFrame stalls while the compositor is busy; a timer keeps
  // the frames coming, so that even a slow page ends up with a file.
  video.timer = setInterval(() => {
    if (video.active && nowMs() - video.last > 150) recordFrame(nowMs());
  }, 100);
  if (!audioStream) toast(t('videoNoSound'));
  // the frames are shown in the Video tab as they are drawn
  $('#video-frame').prepend(canvas);
  $('#video-preview').hidden = true;
  $('#video-download').hidden = true;
  updateVideoUi();
}

function recordFrame(now) {
  const v = video;
  // the first animation frame can carry a timestamp slightly before "start"
  const elapsed = Math.max(0, (now - v.start) / 1000);
  v.frames++;
  // The sort is paced by wall-clock time, so a low frame rate makes the video
  // choppy but does not stretch it.
  const dt = clamp((now - v.last) / 1000, 0, 0.25);
  v.last = now;
  // a pace that was slowed down by hand needs a longer video: "until sorted" waits for it
  if (v.untilDone) {
    const need = elapsed + remainingOps(v) / v.rate + v.tail + 1;
    if (need > v.seconds) v.seconds = need;
  }
  v.acc += v.rate * dt;
  const count = Math.floor(v.acc);
  v.acc -= count;
  const audible = soundRunning();
  let allDone = true;
  v.runs.forEach((run, k) => {
    const mask = v.hiMasks[k];
    if (!run.finished) {
      let done = 0;
      while (done < count) {
        if (!run.step()) break;
        done++;
        if (audible) sound.event(run.hiType, run.values, evI(run.lastEvent), evJ(run.lastEvent));
      }
      run.elapsed = elapsed;
      if (run.finished) {
        v.order.push(k);
        if (audible) sound.complete(v.order.length - 1, v.runs.length, v.order.length === v.runs.length);
      } else {
        allDone = false;
      }
    }
    mask.fill(0);
    for (const i of run.hi) if (i < mask.length) mask[i] = 1;
  });
  // the gradient can be changed while recording: the video follows
  if (colorsDirty) {
    colorsDirty = false;
    v.css = makeColors(stops(), v.n, S.gradient === CUSTOM_ID && S.custom.reverse, photo);
  }
  drawVideoFrame(v, elapsed);
  if (now - v.statusAt > 200) {
    v.statusAt = now;
    $('#video-status').textContent = `${t('recording')} ${elapsed.toFixed(1)} / ${v.seconds.toFixed(1)} s · ${paceLabel(v.rate)}`;
  }
  if (allDone && !v.doneAt) v.doneAt = elapsed;
  // "until the sort is done" also waits for the jingle to finish
  const tailDone = allDone && elapsed - v.doneAt >= v.tail;
  if (shouldStopRecording({ frames: v.frames, elapsed, seconds: v.seconds, allDone: tailDone, untilDone: v.untilDone })) {
    finishRecording();
  }
}

async function finishRecording() {
  const v = video;
  if (!v.active) return;
  v.active = false;
  clearInterval(v.timer);
  v.timer = 0;
  v.canvas.remove();
  // the pieces were kept in main memory for the video canvas
  if (photoSource) buildPhoto(effectiveN());
  colorsDirty = true;
  let message = t('recording');
  try {
    const { blob, ext } = await v.rec.stop();
    if (blob.size) {
      if (v.url) URL.revokeObjectURL(v.url);
      v.url = URL.createObjectURL(blob);
      const preview = $('#video-preview');
      preview.src = v.url;
      preview.hidden = false;
      const link = $('#video-download');
      link.href = v.url;
      link.download = `sortingame-${S.shape}-${Date.now()}.${ext}`;
      link.textContent = t('download');
      link.hidden = false;
      message = t('videoReady');
    } else {
      message = t('videoEmpty');
    }
  } catch (err) {
    message = String((err && err.message) || err);
  }
  $('#video-status').textContent = message;
  updateVideoUi();
  lastFrame = nowMs();
}

function updateVideoUi() {
  const button = $('#btn-record');
  button.textContent = t(video.active ? 'stop' : 'record');
  button.classList.toggle('primary', !video.active);
  if (video.active) $('#video-status').textContent = t('recording');
  renderPace();
}

/* ------------------------------------------------------------------ */
/* language                                                            */
/* ------------------------------------------------------------------ */

function applyLang() {
  t = makeT(lang);
  document.documentElement.lang = lang;
  document.title = t('title');
  for (const node of $$('[data-i18n]')) node.textContent = t(node.dataset.i18n);
  for (const node of $$('[data-i18n-title]')) {
    node.title = t(node.dataset.i18nTitle);
    node.setAttribute('aria-label', t(node.dataset.i18nTitle));
  }
  for (const node of $$('[data-i18n-aria]')) node.setAttribute('aria-label', t(node.dataset.i18nAria));
  $('#own-list').placeholder = t('ownListPlaceholder');
  renderAlgorithms();
  renderShapes();
  renderGlyphs();
  renderGradients();
  renderStops();
  renderBackgrounds();
  renderOrders();
  renderQuickCounts();
  renderSeed();
  lockDataControls();
  renderVoices();
  renderPresets();
  renderSynth();
  renderSamples();
  renderDurations();
  relabelRacers();
  renderDuel();
  renderMode();
  updateStageHead();
  updateCapHint();
  updatePlayButton();
  updateSoundButton();
  updateSliderOutputs();
  updateRivalButton();
  updateVideoUi();
  updateHud(true);
}

function setLang(next) {
  lang = next;
  S.lang = next;
  applyLang();
  save();
}

function share() {
  const query = toQuery(S);
  try {
    history.replaceState(null, '', query ? `?${query}` : location.pathname);
  } catch {
    /* not allowed here, the link below still works */
  }
  const url = `${location.origin}${location.pathname}${query ? `?${query}` : ''}`;
  const ok = () => toast(t('shareCopied'));
  const fail = () => toast(t('shareFailed'));
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(ok, fail);
  } else {
    fail();
  }
}

/* ------------------------------------------------------------------ */
/* events                                                              */
/* ------------------------------------------------------------------ */

function bind() {
  $('#btn-play').addEventListener('click', togglePlay);
  $('#btn-restart').addEventListener('click', restart);
  $('#btn-step').addEventListener('click', stepOnce);
  $('#btn-shuffle').addEventListener('click', shuffle);
  $('#btn-sound').addEventListener('click', () => setSound(!S.sound));
  $('#sound-toggle').addEventListener('change', (e) => setSound(e.target.checked));
  $('#btn-share').addEventListener('click', share);
  $('#btn-lang').addEventListener('click', () => setLang(lang === 'ru' ? 'en' : 'ru'));

  $('#alg-groups').addEventListener('click', (e) => {
    const button = e.target.closest('[data-alg]');
    if (button) setAlgorithm(button.dataset.alg);
  });
  // the Look tab and the Battle tab show the same grids: shape, gradient, background
  for (const root of $$('.shape-grid')) {
    root.addEventListener('click', (e) => {
      const button = e.target.closest('[data-shape]');
      if (!button) return;
      S.shape = button.dataset.shape;
      renderShapes();
      save();
    });
  }
  $('#glyphs').addEventListener('click', (e) => {
    const button = e.target.closest('[data-glyph]');
    if (!button) return;
    S.glyph = button.dataset.glyph;
    renderGlyphs();
    save();
  });
  for (const root of $$('.grad-grid')) {
    root.addEventListener('click', (e) => {
      const button = e.target.closest('[data-grad]');
      if (!button) return;
      S.gradient = button.dataset.grad;
      colorsDirty = true;
      renderGradients();
      if (S.gradient === CUSTOM_ID) renderStops();
      save();
    });
  }
  for (const root of $$('.bg-grid')) {
    root.addEventListener('click', (e) => {
      const button = e.target.closest('[data-bg]');
      if (!button) return;
      S.bg = button.dataset.bg;
      renderBackgrounds();
      save();
    });
  }
  $('#orders').addEventListener('click', (e) => {
    const button = e.target.closest('[data-order]');
    if (!button) return;
    const order = button.dataset.order;
    // picking a random order again gives another layout
    if (order === S.order && SEEDED_ORDERS.includes(order)) S.seed = randomSeed();
    S.order = order;
    renderOrders();
    resetRuns();
    save();
  });
  $('#quick-counts').addEventListener('click', (e) => {
    const button = e.target.closest('[data-n]');
    if (!button) return;
    setCount(Number(button.dataset.n));
  });

  // the seed: digits only, six of them, the arrows step it
  const seedField = $('#seed');
  seedField.addEventListener('input', () => {
    const digits = seedField.value.replace(/\D/g, '').slice(0, 6);
    if (seedField.value !== digits) seedField.value = digits;
    if (digits) setSeed(digits, true);
  });
  seedField.addEventListener('blur', () => {
    seedField.value = formatSeed(S.seed);
  });
  seedField.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      setSeed(S.seed + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1));
    } else if (e.key === 'Enter') {
      seedField.blur();
    }
  });
  $('#btn-seed-roll').addEventListener('click', () => setSeed(randomSeed()));
  $('#btn-listen').addEventListener('click', listenArray);

  // a list of numbers of your own
  $('#btn-list-apply').addEventListener('click', applyList);
  $('#btn-list-sample').addEventListener('click', sampleList);
  $('#btn-list-clear').addEventListener('click', clearList);
  $('#voices').addEventListener('click', (e) => {
    const button = e.target.closest('[data-voice]');
    if (!button) return;
    S.voice = button.dataset.voice;
    if (sound) sound.setVoice(S.voice);
    renderVoices();
    save();
  });
  $('#durations').addEventListener('click', (e) => {
    const button = e.target.closest('[data-dur]');
    if (!button) return;
    S.videoDur = Number(button.dataset.dur);
    renderDurations();
    save();
  });

  $('#speed').addEventListener('input', (e) => {
    S.speed = Number(e.target.value);
    updateSliderOutputs();
    save();
  });
  $('#glow').addEventListener('input', (e) => {
    S.glow = Number(e.target.value);
    updateSliderOutputs();
    save();
  });
  $('#size').addEventListener('input', (e) => {
    S.size = Number(e.target.value);
    updateSliderOutputs();
    save();
  });
  $('#spin').addEventListener('input', (e) => {
    S.spin = Number(e.target.value);
    updateSliderOutputs();
    save();
  });
  $('#volume').addEventListener('input', (e) => {
    S.volume = Number(e.target.value);
    if (sound) sound.setVolume(S.volume / 100);
    updateSliderOutputs();
    save();
  });
  $('#count').addEventListener('input', (e) => {
    setCount(sliderToN(Number(e.target.value)), false);
  });
  $('#labels').addEventListener('change', (e) => {
    S.labels = e.target.checked;
    save();
  });
  $('#mode-bar').addEventListener('click', (e) => {
    const button = e.target.closest('[data-mode]');
    if (button) setMode(button.dataset.mode === 'battle');
  });
  // the Battle tab lists every racer: two in the markup, up to seven more built by renderDuel
  $('#duel').addEventListener('change', (e) => {
    const select = e.target.closest('select');
    if (select) chooseRacer(Number(select.dataset.index), select.value);
  });
  $('#duel').addEventListener('click', (e) => {
    const button = e.target.closest('[data-remove]');
    if (button) removeRacer(Number(button.dataset.remove));
  });
  $('#btn-swap').addEventListener('click', swapRacers);
  $('#btn-add-rival').addEventListener('click', () => {
    if (S.rivals.length >= LIMITS.maxRivals) return;
    S.rivals.push(nextRival(racerIds()));
    syncRacers();
    save();
  });

  $('#btn-add-stop').addEventListener('click', () => {
    S.custom.stops = addStop(S.custom.stops) || S.custom.stops;
    renderStops();
    customChanged();
  });
  $('#btn-reverse').addEventListener('click', () => {
    S.custom.reverse = !S.custom.reverse;
    $('#btn-reverse').setAttribute('aria-pressed', S.custom.reverse ? 'true' : 'false');
    customChanged();
  });
  $('#btn-random').addEventListener('click', () => {
    S.custom.stops = randomGradient() || S.custom.stops;
    renderStops();
    customChanged();
  });

  $('#photo-input').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (file) loadPhoto(file);
  });
  $('#btn-photo-clear').addEventListener('click', () => clearPhoto());

  // a sound of your own: the voice, every operation, the jingle
  for (const [id, key, toValue, outId, format] of SYNTH_FIELDS) {
    const input = $(`#${id}`);
    const onInput = () => {
      updateSynth((s) => {
        s[key] = toValue(input.value);
      });
      if (outId) $(`#${outId}`).textContent = format(input.value);
      useCustomVoice();
    };
    input.addEventListener('input', onInput);
    input.addEventListener('change', onInput);
  }
  for (const [id, key, toValue, outId, format] of FINISH_FIELDS) {
    const input = $(`#${id}`);
    const onInput = () => {
      updateSynth((s) => {
        s.finish[key] = toValue(input.value);
      });
      if (outId) $(`#${outId}`).textContent = format(input.value);
    };
    input.addEventListener('input', onInput);
    input.addEventListener('change', onInput);
  }
  $('#synth-ops').addEventListener('input', (e) => {
    const input = e.target;
    const kind = input.dataset.opOn || input.dataset.opVol || input.dataset.opShift;
    if (!kind) return;
    updateSynth((s) => {
      const op = s.ops[kind];
      if (input.dataset.opOn) op.on = input.checked;
      else if (input.dataset.opVol) op.vol = Number(input.value);
      else op.shift = Number(input.value);
    });
    if (input.dataset.opVol) input.nextElementSibling.textContent = `${input.value}%`;
    useCustomVoice();
  });
  $('#synth-finish-on').addEventListener('change', (e) => {
    updateSynth((s) => {
      s.finish.on = e.target.checked;
    });
  });
  $('#jingle').addEventListener('click', (e) => {
    const cell = e.target.closest('.jingle-cell');
    if (!cell) return;
    const semi = Number(cell.dataset.semi);
    updateSynth((s) => {
      const f = s.finish;
      // the first click in the grid already makes the jingle yours
      f.on = true;
      if (cell.dataset.chord) {
        f.chord = f.chord.includes(semi) ? f.chord.filter((x) => x !== semi) : [...f.chord, semi];
      } else {
        const step = Number(cell.dataset.step);
        f.melody[step] = f.melody[step] === semi ? null : semi;
      }
    });
    $('#synth-finish-on').checked = true;
    renderJingle();
  });
  // a ready-made set of settings for the editor
  $('#synth-presets').addEventListener('click', (e) => {
    const button = e.target.closest('[data-preset]');
    if (!button) return;
    const synth = presetSynth(button.dataset.preset);
    if (!synth) return;
    S.synth = synth;
    if (sound) sound.setSynth(S.synth);
    renderSynth();
    renderPresets();
    useCustomVoice();
    save();
  });
  // files of your own: load, listen to, remove
  $('#samples').addEventListener('change', (e) => {
    const input = e.target.closest('[data-sample-file]');
    if (!input) return;
    const file = input.files && input.files[0];
    input.value = '';
    if (file) loadSampleFile(input.dataset.sampleFile, file);
  });
  $('#samples').addEventListener('click', (e) => {
    const play = e.target.closest('[data-sample-play]');
    if (play) {
      previewSound(play.dataset.samplePlay);
      return;
    }
    const clear = e.target.closest('[data-sample-clear]');
    if (clear) removeSample(clear.dataset.sampleClear);
  });
  $('#sample-follow').addEventListener('change', (e) => setSampleFollow(e.target.checked));
  $('#btn-synth-ops').addEventListener('click', () => previewSound('ops'));
  $('#btn-synth-finish').addEventListener('click', () => previewSound('finish'));
  $('#btn-synth-reset').addEventListener('click', () => {
    S.synth = sanitizeSynth();
    if (sound) sound.setSynth(S.synth);
    renderSynth();
    save();
  });

  $('#btn-record').addEventListener('click', startRecording);
  // the pace of the recording, in operations per second — also while it runs
  $('#video-speed').addEventListener('input', (e) => setPace(speedToOps(Number(e.target.value))));
  $('#pace').addEventListener('click', (e) => {
    const button = e.target.closest('[data-pace]');
    if (!button) return;
    const kind = button.dataset.pace;
    if (kind === 'auto') {
      setAutoPace();
      return;
    }
    let base = video.rate;
    if (!(base > 0)) {
      const { totals } = measureRuns();
      base = plannedRate(totals, plannedSeconds(Math.max(...totals)));
    }
    setPace(base * (kind === 'faster' ? 2 : 0.5));
  });

  for (const button of $$('.tab-btn')) button.addEventListener('click', () => showTab(button.dataset.tab));

  window.addEventListener('keydown', (e) => {
    resumeAudio();
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'VIDEO') return;
    switch (e.code) {
      case 'Space':
        e.preventDefault();
        togglePlay();
        break;
      case 'KeyR':
        restart();
        break;
      case 'KeyS':
        shuffle();
        break;
      case 'ArrowRight':
        e.preventDefault();
        stepOnce();
        break;
      case 'KeyM':
        setSound(!S.sound);
        break;
      default:
        break;
    }
  });
  window.addEventListener('pointerdown', resumeAudio, true);
  window.addEventListener('resize', () => {
    needResize = true;
  });
  if (resizeObserver) resizeObserver.observe($('#racers'));
}

function setCount(n, syncSlider = true) {
  S.n = clamp(Math.round(n), N_MIN, N_MAX);
  if (syncSlider) $('#count').value = String(nToSlider(S.n));
  renderQuickCounts();
  resetRuns();
  save();
}

/* ------------------------------------------------------------------ */
/* start                                                               */
/* ------------------------------------------------------------------ */

function init() {
  for (const key of STAT_KEYS) mainStats[key] = $(`#st-${key}`);
  $('#speed').value = String(S.speed);
  $('#glow').value = String(S.glow);
  $('#size').value = String(S.size);
  $('#spin').value = String(S.spin);
  $('#volume').value = String(S.volume);
  $('#count').value = String(nToSlider(S.n));
  $('#labels').checked = S.labels;
  $('#video-speed').value = String(S.speed);

  renderList();
  applyLang();
  buildRacers();
  bind();
  if (S.sound) setSound(true);
  initSamples();
  requestAnimationFrame(frame);
}

init();
