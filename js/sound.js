/**
 * Sound: every operation on the array plays a short note whose pitch depends
 * on the value of the element, so a sorting run becomes a melody.
 *
 * Twelve ready voices (all free):
 *   pure     – soft sine with a quiet octave
 *   piano    – three harmonics through a closing low-pass
 *   glass    – FM bell with an inharmonic partial
 *   retro    – square wave "chiptune"
 *   marimba  – a wooden bar: the fundamental and a short fourth harmonic
 *   organ    – four stacked sines
 *   pluck    – a plucked string: a saw wave through a closing low-pass
 *   bass     – an octave down, with the fundamental on top
 *   flute    – a sine with vibrato and a little breath
 *   synth    – two detuned saw waves through a low-pass
 *   metal    – a bright FM bell with a very inharmonic partial
 *   pizz     – a short, dry pizzicato
 * and one voice of your own (`custom`): its waveform, length, attack, pitch
 * range, scale and the sound of every single operation (compare, swap, write,
 * read, mark) are set in the Sound tab and stored with the settings. Ready-made
 * settings for it are the presets (`SYNTH_PRESETS`).
 * Files of your own can stand in for any operation and for the finish jingle
 * (`setSample`).
 *
 * A sort that reaches the end is rewarded with a short jingle (`complete`):
 * a rising C-major figure on a soft bell, and a chord when everything is done.
 * The jingle can be replaced by a melody of your own.
 *
 * The module only needs an AudioContext-like object, so it can be tested
 * with a small mock.
 *
 * @module sound
 */

import { EV } from './algorithms.js';
import { SAMPLE_KINDS, SAMPLE_LIMITS } from './samples.js';

export const CUSTOM_VOICE = 'custom';

export const VOICES = [
  { id: 'pure', name: { ru: 'Чистый', en: 'Pure' } },
  { id: 'piano', name: { ru: 'Пианино', en: 'Piano' } },
  { id: 'glass', name: { ru: 'Стекло', en: 'Glass' } },
  { id: 'retro', name: { ru: 'Ретро', en: 'Retro' } },
  { id: 'marimba', name: { ru: 'Маримба', en: 'Marimba' } },
  { id: 'organ', name: { ru: 'Орган', en: 'Organ' } },
  { id: 'pluck', name: { ru: 'Струна', en: 'Pluck' } },
  { id: 'bass', name: { ru: 'Бас', en: 'Bass' } },
  { id: 'flute', name: { ru: 'Флейта', en: 'Flute' } },
  { id: 'synth', name: { ru: 'Синт', en: 'Synth' } },
  { id: 'metal', name: { ru: 'Металл', en: 'Metal' } },
  { id: 'pizz', name: { ru: 'Пиццикато', en: 'Pizzicato' } },
  { id: CUSTOM_VOICE, name: { ru: 'Свой', en: 'Yours' } },
];

export const VOICE_BY_ID = Object.fromEntries(VOICES.map((v) => [v.id, v]));

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

const LOW_HZ = 110;
const OCTAVES = 3.2;
const PENTATONIC = [0, 2, 4, 7, 9];

/** Snap a frequency to the nearest note of a scale (semitones above `low`). */
function snapToScale(freq, low, scale) {
  const semis = 12 * Math.log2(freq / low);
  const octave = Math.floor(semis / 12);
  const rest = semis - octave * 12;
  let best = 0;
  let bestDist = Infinity;
  for (const s of [...scale, 12]) {
    const d = Math.abs(rest - s);
    if (d < bestDist) {
      bestDist = d;
      best = s;
    }
  }
  return low * Math.pow(2, (octave * 12 + best) / 12);
}

/**
 * Frequency of the note for value `v` in an array of `n` elements.
 * Small arrays are snapped to a pentatonic scale so they sound musical.
 */
export function valueToFreq(v, n) {
  if (!(n > 1)) return LOW_HZ;
  const t = clamp((v - 1) / (n - 1), 0, 1);
  const f = LOW_HZ * Math.pow(2, t * OCTAVES);
  return n <= 48 ? snapToScale(f, LOW_HZ, PENTATONIC) : f;
}

/* ------------------------------------------------------------------ */
/* a voice of your own                                                 */
/* ------------------------------------------------------------------ */

/** Waveforms a custom voice can use. */
export const WAVES = ['sine', 'triangle', 'square', 'sawtooth'];

/** Scales the pitch of a custom voice can follow ('auto' = pentatonic for small arrays). */
export const SCALE_IDS = ['auto', 'penta', 'major', 'chromatic', 'none'];

const SCALES = {
  penta: PENTATONIC,
  major: [0, 2, 4, 5, 7, 9, 11],
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};

/** Loudness of every waveform: a square wave is much louder than a sine. */
const WAVE_LEVEL = { sine: 1, triangle: 0.9, square: 0.42, sawtooth: 0.5 };

/** The operations a sound can be made for. */
export const OP_KINDS = ['compare', 'swap', 'set', 'read', 'mark'];

const OP_BY_EV = {
  [EV.COMPARE]: 'compare',
  [EV.SWAP]: 'swap',
  [EV.SET]: 'set',
  [EV.READ]: 'read',
  [EV.MARK]: 'mark',
  [EV.MARKRANGE]: 'mark',
};

/** How loud every kind of operation is with the ready voices. */
const BUILTIN_LEVEL = { compare: 0.5, swap: 0.8, set: 0.7, read: 0.34, mark: 0.2 };

/** The loudest sample of a decoded file (0 when it is silent). */
function peakOf(buffer) {
  let peak = 0;
  const channels = Math.min(buffer.numberOfChannels || 1, 2);
  for (let c = 0; c < channels; c++) {
    const data = buffer.getChannelData(c);
    // a long file is sampled rather than read to the end
    const step = Math.max(1, Math.floor(data.length / 20000));
    for (let i = 0; i < data.length; i += step) {
      const v = Math.abs(data[i]);
      if (v > peak) peak = v;
    }
  }
  return peak;
}

/** Notes the jingle editor offers: semitones above C5, from the highest to the lowest. */
export const JINGLE_ROWS = [12, 9, 7, 4, 2, 0, -3, -5];

/** Steps of a jingle melody (one note or a rest each); the chord follows them. */
export const JINGLE_STEPS = 7;

const C5 = 523.25;

/** Frequency of a note `semis` semitones above C5. */
export const semisToHz = (semis) => C5 * Math.pow(2, semis / 12);

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** Name of a note `semis` semitones above C5: 0 → `C5`, 7 → `G5`, -5 → `G4`. */
export function noteName(semis) {
  const midi = 72 + Math.round(semis);
  return `${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

export const SYNTH_LIMITS = Object.freeze({
  octave: [0, 1],
  attack: [0.001, 0.08],
  dur: [0.03, 1.2],
  low: [55, 440],
  range: [1, 4],
  vol: [0, 100],
  shift: [-12, 12],
  finishDur: [0.15, 2.5],
  gap: [0.04, 0.3],
});

/**
 * The sound of your own: a voice for the operations, how loud every kind of
 * operation is and how far its pitch is shifted, and a finish jingle of your
 * own (off by default — the built-in one is used then).
 */
export const DEFAULT_SYNTH = Object.freeze({
  wave: 'sine',
  octave: 0.3,
  attack: 0.004,
  dur: 0.17,
  low: LOW_HZ,
  range: OCTAVES,
  scale: 'auto',
  ops: {
    compare: { on: true, vol: 50, shift: 0 },
    swap: { on: true, vol: 80, shift: 0 },
    set: { on: true, vol: 70, shift: 0 },
    read: { on: true, vol: 34, shift: 0 },
    mark: { on: true, vol: 20, shift: 0 },
  },
  finish: {
    on: false,
    wave: 'sine',
    dur: 0.9,
    gap: 0.09,
    level: 60,
    /** Semitones above C5 for every step, `null` for a rest. */
    melody: [-5, 0, 4, 7, null, null, null],
    /** The final chord. */
    chord: [0, 4, 7, 12],
  },
});

function num(v, [lo, hi], fallback) {
  if (v === null || v === undefined || typeof v === 'boolean' || typeof v === 'object') return fallback;
  if (typeof v === 'string' && v.trim() === '') return fallback;
  const x = Number(v);
  return Number.isFinite(x) ? clamp(x, lo, hi) : fallback;
}

const bool = (v, fallback) => (typeof v === 'boolean' ? v : fallback);
const oneOf = (v, list, fallback) => (list.includes(v) ? v : fallback);
const round = (x, digits) => {
  const k = 10 ** digits;
  return Math.round(x * k) / k;
};

/** A complete, valid copy of the custom sound settings built from `raw`. */
export function sanitizeSynth(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const d = DEFAULT_SYNTH;
  const ops = {};
  for (const kind of OP_KINDS) {
    const o = r.ops && typeof r.ops === 'object' ? r.ops[kind] : null;
    const k = d.ops[kind];
    ops[kind] = {
      on: bool(o && o.on, k.on),
      vol: Math.round(num(o && o.vol, SYNTH_LIMITS.vol, k.vol)),
      shift: Math.round(num(o && o.shift, SYNTH_LIMITS.shift, k.shift)),
    };
  }
  const f = r.finish && typeof r.finish === 'object' ? r.finish : {};
  const melody = [];
  for (let step = 0; step < JINGLE_STEPS; step++) {
    const semi = Array.isArray(f.melody) ? f.melody[step] : d.finish.melody[step];
    melody.push(JINGLE_ROWS.includes(semi) ? semi : null);
  }
  // the chord always lists its notes from the highest to the lowest
  const chord = JINGLE_ROWS.filter((semi) => (Array.isArray(f.chord) ? f.chord : d.finish.chord).includes(semi));
  return {
    wave: oneOf(r.wave, WAVES, d.wave),
    octave: round(num(r.octave, SYNTH_LIMITS.octave, d.octave), 2),
    attack: round(num(r.attack, SYNTH_LIMITS.attack, d.attack), 3),
    dur: round(num(r.dur, SYNTH_LIMITS.dur, d.dur), 3),
    low: Math.round(num(r.low, SYNTH_LIMITS.low, d.low)),
    range: round(num(r.range, SYNTH_LIMITS.range, d.range), 1),
    scale: oneOf(r.scale, SCALE_IDS, d.scale),
    ops,
    finish: {
      on: bool(f.on, d.finish.on),
      wave: oneOf(f.wave, WAVES, d.finish.wave),
      dur: round(num(f.dur, SYNTH_LIMITS.finishDur, d.finish.dur), 3),
      gap: round(num(f.gap, SYNTH_LIMITS.gap, d.finish.gap), 3),
      level: Math.round(num(f.level, SYNTH_LIMITS.vol, d.finish.level)),
      melody,
      chord,
    },
  };
}

/**
 * Ready-made settings for the custom voice and jingle. A preset only lists
 * what it changes; everything else comes from `DEFAULT_SYNTH`.
 *
 * `melody` holds semitones above C5 for the seven steps (`null` = a rest) and
 * `chord` the notes of the final chord.
 */
export const SYNTH_PRESETS = [
  {
    id: 'arcade',
    name: { ru: 'Аркада', en: 'Arcade' },
    synth: {
      wave: 'square', octave: 0, attack: 0.002, dur: 0.09, low: 220, range: 2.4, scale: 'penta',
      ops: {
        compare: { on: true, vol: 40, shift: 0 },
        swap: { on: true, vol: 75, shift: 0 },
        set: { on: true, vol: 60, shift: 0 },
        read: { on: true, vol: 25, shift: 0 },
        mark: { on: true, vol: 35, shift: 12 },
      },
      finish: { on: true, wave: 'square', dur: 0.5, gap: 0.07, level: 55, melody: [0, 4, 7, 12, 7, 12, null], chord: [12, 7, 4, 0] },
    },
  },
  {
    id: 'bells',
    name: { ru: 'Колокола', en: 'Bells' },
    synth: {
      wave: 'sine', octave: 0.7, attack: 0.002, dur: 0.6, low: 220, range: 2.5, scale: 'major',
      ops: {
        compare: { on: true, vol: 45, shift: 0 },
        swap: { on: true, vol: 70, shift: 0 },
        set: { on: true, vol: 60, shift: 0 },
        read: { on: true, vol: 30, shift: 0 },
        mark: { on: true, vol: 40, shift: 7 },
      },
      finish: { on: true, wave: 'sine', dur: 1.4, gap: 0.16, level: 60, melody: [7, 4, 0, -5, 0, 4, 7], chord: [12, 7, 4, 0] },
    },
  },
  {
    id: 'bassline',
    name: { ru: 'Басовая линия', en: 'Bass line' },
    synth: {
      wave: 'triangle', octave: 0, attack: 0.006, dur: 0.22, low: 55, range: 2, scale: 'penta',
      ops: {
        compare: { on: true, vol: 55, shift: 0 },
        swap: { on: true, vol: 90, shift: 7 },
        set: { on: true, vol: 80, shift: 0 },
        read: { on: true, vol: 30, shift: 0 },
        mark: { on: true, vol: 45, shift: 12 },
      },
      finish: { on: true, wave: 'triangle', dur: 0.8, gap: 0.11, level: 70, melody: [-5, -5, 0, 0, 4, null, null], chord: [12, 7, 4, 0] },
    },
  },
  {
    id: 'flute',
    name: { ru: 'Флейта', en: 'Flute' },
    synth: {
      wave: 'sine', octave: 0.15, attack: 0.04, dur: 0.4, low: 220, range: 2, scale: 'major',
      ops: {
        compare: { on: true, vol: 50, shift: 0 },
        swap: { on: true, vol: 70, shift: 0 },
        set: { on: true, vol: 60, shift: 0 },
        read: { on: true, vol: 25, shift: 0 },
        mark: { on: true, vol: 30, shift: 0 },
      },
      finish: { on: true, wave: 'sine', dur: 1, gap: 0.14, level: 55, melody: [0, 2, 4, 7, 4, 2, 0], chord: [12, 7, 4, 0] },
    },
  },
  {
    id: 'keys',
    name: { ru: 'Клавиши', en: 'Keys' },
    synth: {
      wave: 'triangle', octave: 0.5, attack: 0.003, dur: 0.35, low: 110, range: 3.2, scale: 'auto',
      ops: {
        compare: { on: true, vol: 50, shift: 0 },
        swap: { on: true, vol: 80, shift: 0 },
        set: { on: true, vol: 70, shift: 0 },
        read: { on: true, vol: 34, shift: 0 },
        mark: { on: true, vol: 30, shift: 12 },
      },
      finish: { on: true, wave: 'triangle', dur: 1, gap: 0.1, level: 60, melody: [-5, 0, 4, 7, null, null, null], chord: [12, 7, 4, 0] },
    },
  },
  {
    id: 'chip',
    name: { ru: 'Чиптюн', en: 'Chiptune' },
    synth: {
      wave: 'square', octave: 0.2, attack: 0.001, dur: 0.07, low: 330, range: 2.5, scale: 'chromatic',
      ops: {
        compare: { on: true, vol: 35, shift: 0 },
        swap: { on: true, vol: 70, shift: 0 },
        set: { on: true, vol: 60, shift: -12 },
        read: { on: true, vol: 20, shift: 0 },
        mark: { on: true, vol: 40, shift: 12 },
      },
      finish: { on: true, wave: 'square', dur: 0.3, gap: 0.05, level: 55, melody: [12, 7, 4, 0, 4, 7, 12], chord: [12, 7, 4, 0] },
    },
  },
  {
    id: 'marimba',
    name: { ru: 'Маримба', en: 'Marimba' },
    synth: {
      wave: 'sine', octave: 0.4, attack: 0.002, dur: 0.28, low: 165, range: 2.6, scale: 'penta',
      ops: {
        compare: { on: true, vol: 55, shift: 0 },
        swap: { on: true, vol: 85, shift: 0 },
        set: { on: true, vol: 70, shift: 0 },
        read: { on: true, vol: 35, shift: 0 },
        mark: { on: true, vol: 45, shift: 12 },
      },
      finish: { on: true, wave: 'sine', dur: 0.6, gap: 0.08, level: 65, melody: [0, 4, 7, 12, null, null, null], chord: [12, 7, 4, 0] },
    },
  },
  {
    id: 'robot',
    name: { ru: 'Робот', en: 'Robot' },
    synth: {
      wave: 'sawtooth', octave: 0, attack: 0.001, dur: 0.08, low: 110, range: 1.5, scale: 'chromatic',
      ops: {
        compare: { on: true, vol: 45, shift: 7 },
        swap: { on: true, vol: 80, shift: -12 },
        set: { on: true, vol: 65, shift: 0 },
        read: { on: true, vol: 25, shift: 12 },
        mark: { on: true, vol: 40, shift: 0 },
      },
      finish: { on: true, wave: 'sawtooth', dur: 0.4, gap: 0.06, level: 50, melody: [0, 0, 12, 0, 7, null, null], chord: [12, 7, 4, 0] },
    },
  },
];

export const PRESET_BY_ID = Object.fromEntries(SYNTH_PRESETS.map((p) => [p.id, p]));

/** The complete, valid settings of a preset (or `null` when there is no such preset). */
export function presetSynth(id) {
  const preset = PRESET_BY_ID[id];
  return preset ? sanitizeSynth(preset.synth) : null;
}

/**
 * Frequency of the note a custom voice plays for value `v` of `n`.
 * With the 'auto' scale small arrays are snapped to a pentatonic scale.
 */
export function synthFreq(synth, v, n) {
  const s = synth && typeof synth === 'object' ? synth : DEFAULT_SYNTH;
  const low = num(s.low, SYNTH_LIMITS.low, DEFAULT_SYNTH.low);
  if (!(n > 1)) return low;
  const t = clamp((v - 1) / (n - 1), 0, 1);
  const f = low * Math.pow(2, t * num(s.range, SYNTH_LIMITS.range, DEFAULT_SYNTH.range));
  const scale = s.scale === 'auto' ? (n <= 48 ? PENTATONIC : null) : SCALES[s.scale];
  return scale ? snapToScale(f, low, scale) : f;
}

/* ------------------------------------------------------------------ */
/* voices                                                              */
/* ------------------------------------------------------------------ */

function startOsc(ctx, type, freq, t, dur) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  o.start(t);
  o.stop(t + dur);
  return o;
}

const VOICE_DEFS = {
  pure: {
    level: 1,
    dur: 0.17,
    attack: 0.004,
    build(ctx, out, f, t) {
      const dur = this.dur + 0.03;
      const main = startOsc(ctx, 'sine', f, t, dur);
      const over = startOsc(ctx, 'triangle', f * 2, t, dur);
      const og = ctx.createGain();
      og.gain.value = 0.16;
      main.connect(out);
      over.connect(og);
      og.connect(out);
      return main;
    },
  },
  piano: {
    level: 0.85,
    dur: 0.42,
    attack: 0.003,
    build(ctx, out, f, t) {
      const dur = this.dur + 0.03;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 0.6;
      lp.frequency.setValueAtTime(Math.min(f * 7, 14000), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(f * 1.2, 220), t + dur);
      const o1 = startOsc(ctx, 'triangle', f, t, dur);
      const o2 = startOsc(ctx, 'sine', f * 2, t, dur);
      const o3 = startOsc(ctx, 'sine', f * 3.005, t, dur);
      const g2 = ctx.createGain();
      g2.gain.value = 0.4;
      const g3 = ctx.createGain();
      g3.gain.value = 0.15;
      o1.connect(lp);
      o2.connect(g2);
      g2.connect(lp);
      o3.connect(g3);
      g3.connect(lp);
      lp.connect(out);
      return o1;
    },
  },
  glass: {
    level: 0.75,
    dur: 0.5,
    attack: 0.002,
    build(ctx, out, f, t) {
      const dur = this.dur + 0.03;
      const car = startOsc(ctx, 'sine', f, t, dur);
      const mod = startOsc(ctx, 'sine', f * 3.01, t, dur);
      const mg = ctx.createGain();
      mg.gain.setValueAtTime(f * 1.6, t);
      mg.gain.exponentialRampToValueAtTime(f * 0.05, t + dur);
      mod.connect(mg);
      mg.connect(car.frequency);
      car.connect(out);
      return car;
    },
  },
  retro: {
    level: 0.42,
    dur: 0.12,
    attack: 0.002,
    build(ctx, out, f, t) {
      const dur = this.dur + 0.02;
      const o = startOsc(ctx, 'square', f, t, dur);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = Math.min(f * 5, 9000);
      o.connect(lp);
      lp.connect(out);
      return o;
    },
  },
  marimba: {
    level: 0.95,
    dur: 0.3,
    attack: 0.002,
    build(ctx, out, f, t) {
      const dur = this.dur + 0.03;
      const main = startOsc(ctx, 'sine', f, t, dur);
      // the fourth harmonic of a wooden bar dies away quickly
      const over = startOsc(ctx, 'sine', f * 4, t, 0.09);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.4, t);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
      main.connect(out);
      over.connect(og);
      og.connect(out);
      return main;
    },
  },
  organ: {
    level: 0.8,
    dur: 0.3,
    attack: 0.012,
    build(ctx, out, f, t) {
      const dur = this.dur + 0.03;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = Math.min(f * 6, 9000);
      lp.connect(out);
      // drawbars: the fundamental and three octaves above it, quieter and quieter
      const partials = [
        [1, 1],
        [2, 0.5],
        [3, 0.22],
        [4, 0.1],
      ];
      let main = null;
      for (const [mult, gain] of partials) {
        const o = startOsc(ctx, 'sine', f * mult, t, dur);
        const g = ctx.createGain();
        g.gain.value = gain;
        o.connect(g);
        g.connect(lp);
        main = main || o;
      }
      return main;
    },
  },
  pluck: {
    level: 0.8,
    dur: 0.28,
    attack: 0.002,
    build(ctx, out, f, t) {
      const dur = this.dur + 0.03;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 2;
      lp.frequency.setValueAtTime(Math.min(f * 8, 12000), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(f * 1.5, 300), t + dur * 0.6);
      const o = startOsc(ctx, 'sawtooth', f, t, dur);
      o.connect(lp);
      lp.connect(out);
      return o;
    },
  },
  bass: {
    level: 1,
    dur: 0.2,
    attack: 0.004,
    build(ctx, out, f, t) {
      const dur = this.dur + 0.03;
      const main = startOsc(ctx, 'triangle', f / 2, t, dur);
      const over = startOsc(ctx, 'sine', f, t, dur);
      const og = ctx.createGain();
      og.gain.value = 0.4;
      main.connect(out);
      over.connect(og);
      og.connect(out);
      return main;
    },
  },
  flute: {
    level: 0.85,
    dur: 0.34,
    attack: 0.035,
    build(ctx, out, f, t) {
      const dur = this.dur + 0.03;
      const main = startOsc(ctx, 'sine', f, t, dur);
      // vibrato: a slow oscillator that bends the pitch a little
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 5.5;
      const depth = ctx.createGain();
      depth.gain.value = f * 0.006;
      lfo.connect(depth);
      depth.connect(main.frequency);
      lfo.start(t);
      lfo.stop(t + dur);
      const breath = startOsc(ctx, 'triangle', f * 2, t, dur);
      const bg = ctx.createGain();
      bg.gain.value = 0.08;
      main.connect(out);
      breath.connect(bg);
      bg.connect(out);
      return main;
    },
  },
  synth: {
    level: 0.5,
    dur: 0.22,
    attack: 0.006,
    build(ctx, out, f, t) {
      const dur = this.dur + 0.03;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 1.2;
      lp.frequency.setValueAtTime(Math.min(f * 6, 10000), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(f * 2, 400), t + dur);
      // two saw waves a few cents apart beat against each other
      const a = startOsc(ctx, 'sawtooth', f * 0.996, t, dur);
      const b = startOsc(ctx, 'sawtooth', f * 1.004, t, dur);
      a.connect(lp);
      b.connect(lp);
      lp.connect(out);
      return a;
    },
  },
  metal: {
    level: 0.6,
    dur: 0.36,
    attack: 0.001,
    build(ctx, out, f, t) {
      const dur = this.dur + 0.03;
      const car = startOsc(ctx, 'sine', f, t, dur);
      const mod = startOsc(ctx, 'sine', f * 2.76, t, dur);
      const mg = ctx.createGain();
      mg.gain.setValueAtTime(f * 3, t);
      mg.gain.exponentialRampToValueAtTime(f * 0.1, t + dur);
      mod.connect(mg);
      mg.connect(car.frequency);
      car.connect(out);
      return car;
    },
  },
  pizz: {
    level: 0.9,
    dur: 0.16,
    attack: 0.002,
    build(ctx, out, f, t) {
      const dur = this.dur + 0.02;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(Math.min(f * 5, 8000), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(f, 200), t + dur);
      const main = startOsc(ctx, 'triangle', f, t, dur);
      const over = startOsc(ctx, 'sawtooth', f, t, dur);
      const og = ctx.createGain();
      og.gain.value = 0.25;
      main.connect(lp);
      over.connect(og);
      og.connect(lp);
      lp.connect(out);
      return main;
    },
  },
};

/** The voice definition of a custom sound: one oscillator and a quieter octave above it. */
export function makeVoiceDef(synth) {
  const s = sanitizeSynth(synth);
  return {
    level: WAVE_LEVEL[s.wave],
    dur: s.dur,
    // a long attack on a very short note would never reach its peak
    attack: Math.min(s.attack, s.dur * 0.5),
    build(ctx, out, f, t) {
      const dur = this.dur + 0.03;
      const main = startOsc(ctx, s.wave, f, t, dur);
      main.connect(out);
      if (s.octave > 0) {
        const over = startOsc(ctx, s.wave, f * 2, t, dur);
        const og = ctx.createGain();
        og.gain.value = s.octave * 0.5;
        over.connect(og);
        og.connect(out);
      }
      return main;
    },
  };
}

/* ------------------------------------------------------------------ */
/* the jingle of a finished sort                                       */
/* ------------------------------------------------------------------ */

/** Rising figure (G4 C5 E5 G5) and the chord it resolves to (C5 E5 G5 C6). */
const FINISH_NOTES = [392.0, 523.25, 659.25, 783.99];
const FINISH_CHORD = [523.25, 659.25, 783.99, 1046.5];
const FINISH_GAP = 0.09;
const CHORD_DELAY = 0.12;

/** Seconds the built-in jingle needs to ring out. */
export const FINISH_SECONDS = 1.3;

/** A soft bell: a sine with a quiet octave and a short-lived upper partial. */
const CHIME = {
  level: 0.6,
  dur: 0.9,
  attack: 0.006,
  build(ctx, out, f, t) {
    const dur = this.dur + 0.03;
    const main = startOsc(ctx, 'sine', f, t, dur);
    const over = startOsc(ctx, 'sine', f * 2, t, dur);
    const bell = startOsc(ctx, 'sine', f * 4, t, dur);
    const og = ctx.createGain();
    og.gain.value = 0.2;
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.1, t);
    bg.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.35);
    main.connect(out);
    over.connect(og);
    og.connect(out);
    bell.connect(bg);
    bg.connect(out);
    return main;
  },
};

/** The bell of a custom jingle: the chosen waveform with a quiet octave. */
function makeChimeDef(f) {
  return {
    level: WAVE_LEVEL[f.wave],
    dur: f.dur,
    attack: 0.006,
    build(ctx, out, freq, t) {
      const dur = this.dur + 0.03;
      const main = startOsc(ctx, f.wave, freq, t, dur);
      const over = startOsc(ctx, f.wave, freq * 2, t, dur);
      const og = ctx.createGain();
      og.gain.value = 0.2;
      main.connect(out);
      over.connect(og);
      og.connect(out);
      return main;
    },
  };
}

/**
 * Seconds a finished sort needs to ring out: the built-in jingle, or the
 * custom one (melody and chord for a single sort, the chord for a battle).
 */
export function finishSeconds(synth, count = 1) {
  const f = sanitizeSynth(synth).finish;
  if (!f.on) return FINISH_SECONDS;
  if (count > 1) return CHORD_DELAY + f.dur;
  let last = -1;
  f.melody.forEach((semi, step) => {
    if (semi != null) last = step;
  });
  return (last + 1) * f.gap + f.dur;
}

/* ------------------------------------------------------------------ */
/* mixer                                                               */
/* ------------------------------------------------------------------ */

export class Sound {
  /**
   * @param {BaseAudioContext} ctx
   * @param {object} [opts]
   * @param {() => number} [opts.clock] millisecond clock used for rate limiting
   * @param {number} [opts.minGapMs] minimum time between two notes
   * @param {number} [opts.maxVoices] polyphony limit
   * @param {object} [opts.synth] settings of the custom voice and jingle
   */
  constructor(ctx, opts = {}) {
    this.ctx = ctx;
    this.clock =
      opts.clock || (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
    this.voiceId = VOICES[0].id;
    this.volume = 0.7;
    this.enabled = true;
    this.minGapMs = opts.minGapMs ?? 22;
    this.maxVoices = opts.maxVoices ?? 26;
    this.lastNote = -Infinity;
    this.lastSecond = -Infinity;
    this.active = 0;
    this.notes = 0;
    this.dropped = 0;
    this.streamDest = null;
    this.synth = sanitizeSynth(opts.synth);
    this.customDef = null;
    /** Uploaded files by kind: `{ buffer, peak, follow }`. */
    this.samples = {};

    this.out = ctx.createGain();
    this.panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    const comp = typeof ctx.createDynamicsCompressor === 'function' ? ctx.createDynamicsCompressor() : null;

    if (this.panner) {
      this.out.connect(this.panner);
      this.panner.connect(this.master);
    } else {
      this.out.connect(this.master);
    }
    this.tail = comp || this.master;
    if (comp) {
      this.master.connect(comp);
      comp.connect(ctx.destination);
    } else {
      this.master.connect(ctx.destination);
    }
  }

  setVoice(id) {
    if (VOICE_BY_ID[id]) this.voiceId = id;
  }

  /** New settings for the custom voice and the custom jingle. */
  setSynth(synth) {
    this.synth = sanitizeSynth(synth);
    this.customDef = null;
  }

  /** Whether the voice of your own is selected. */
  get custom() {
    return this.voiceId === CUSTOM_VOICE;
  }

  /* ---- files of your own ---- */

  /**
   * A file of your own stands in for the sound of `kind` (an operation or the
   * finish). It is played instead of the voice, as loud as the loudest part
   * of the file allows.
   *
   * @param {string} kind one of `SAMPLE_KINDS`
   * @param {AudioBuffer} buffer the decoded file
   * @param {{follow?: boolean}} [opts] `follow`: the pitch follows the value of the element
   */
  setSample(kind, buffer, opts = {}) {
    if (!SAMPLE_KINDS.includes(kind) || !buffer || !(buffer.duration > 0)) return false;
    this.samples[kind] = { buffer, peak: peakOf(buffer), follow: opts.follow !== false };
    return true;
  }

  /** The file of `kind` is gone: the voice is used again. */
  clearSample(kind) {
    delete this.samples[kind];
  }

  /** Whether a file of your own stands in for `kind`. */
  hasSample(kind) {
    return !!this.samples[kind];
  }

  /** Whether the pitch of the uploaded files follows the value of the element. */
  setSampleFollow(follow) {
    for (const sample of Object.values(this.samples)) sample.follow = !!follow;
  }

  /** Seconds the sound of the finish needs: the jingle or the uploaded file. */
  tailSeconds(count = 1) {
    const sample = this.samples.finish;
    const file = sample ? Math.min(sample.buffer.duration, SAMPLE_LIMITS.finishSeconds) : 0;
    return Math.max(finishSeconds(this.synth, count), file);
  }

  /**
   * Play an uploaded file.
   * @param {string} kind what the file stands in for
   * @param {number} level 0..1
   * @param {number} [rate] playback rate (1 = as recorded)
   * @param {number} [delay] seconds from now
   */
  playSample(kind, level, rate = 1, delay = 0) {
    const sample = this.samples[kind];
    if (!sample) return false;
    const ctx = this.ctx;
    const limit = kind === 'finish' ? SAMPLE_LIMITS.finishSeconds : SAMPLE_LIMITS.opSeconds;
    if (!(sample.buffer.duration > 0) || !(rate > 0)) return false;
    // the limit is on how long the sound lasts, whatever the pitch it is played at
    const dur = Math.min(sample.buffer.duration / rate, limit);
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = sample.buffer;
    src.playbackRate.value = rate;
    const env = ctx.createGain();
    // a quiet file is brought up, a loud one is kept from clipping
    const gain = Math.max(0.0001, level * (sample.peak > 0.01 ? Math.min(4, 0.9 / sample.peak) : 1));
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(gain, t + Math.min(0.004, dur * 0.2));
    env.gain.setValueAtTime(gain, t + Math.max(0.005, dur - 0.04));
    env.gain.linearRampToValueAtTime(0.0001, t + dur);
    src.connect(env);
    env.connect(this.out);
    src.start(t);
    src.stop(t + dur + 0.01);
    this.active++;
    this.notes++;
    src.onended = () => {
      this.active = Math.max(0, this.active - 1);
      try {
        env.disconnect();
      } catch {
        /* already disconnected */
      }
    };
    return true;
  }

  /** One operation with the uploaded file of its kind. */
  sampleEvent(kind, values, i) {
    const sample = this.samples[kind];
    const n = values.length;
    let level = BUILTIN_LEVEL[kind] || 0.5;
    let rate = 1;
    if (this.custom) {
      // the settings of the custom voice still count: switch, loudness, pitch shift
      const op = this.synth.ops[kind];
      if (!op.on || op.vol <= 0) return false;
      level = op.vol / 100;
      rate = Math.pow(2, op.shift / 12);
    }
    // one octave down for the smallest value, one up for the largest
    if (sample.follow && n > 1) rate *= Math.pow(2, (2 * (values[i] - 1)) / (n - 1) - 1);
    return this.playSample(kind, level, rate);
  }

  /** Listen to the uploaded file of `kind`, whatever the sound switch says. */
  previewSample(kind) {
    if (this.ctx.state !== 'running') return false;
    return this.playSample(kind, 0.8);
  }

  /** @param {number} v 0..1 */
  setVolume(v) {
    this.volume = clamp(Number(v) || 0, 0, 1);
    this.master.gain.value = this.volume;
  }

  /** @param {number} p -1 (left) .. 1 (right) */
  setPan(p) {
    if (this.panner) this.panner.pan.value = clamp(Number(p) || 0, -1, 1);
  }

  /** Audio stream of everything that is played (for video recording). */
  get stream() {
    if (!this.streamDest) {
      this.streamDest = this.ctx.createMediaStreamDestination();
      this.tail.connect(this.streamDest);
    }
    return this.streamDest.stream;
  }

  /**
   * Play the sound of one operation.
   * @param {number} type event type (see `EV`)
   * @param {number[]} values current array
   * @param {number} i first index
   * @param {number} j second index
   * @returns {boolean} whether a note was played
   */
  event(type, values, i, j) {
    if (!this.enabled || this.ctx.state !== 'running') return false;
    const t = this.clock();
    if (t - this.lastNote < this.minGapMs) return false;
    const n = values.length;
    if (!(i >= 0 && i < n)) return false;
    const two = j >= 0 && j < n && j !== i;
    // a file of your own stands in for the sound of its kind of operation
    const kind = OP_BY_EV[type];
    if (kind && this.samples[kind]) {
      this.lastNote = t;
      return this.sampleEvent(kind, values, i);
    }
    if (this.custom) return this.customEvent(type, values, i, j, two, t);
    switch (type) {
      case EV.COMPARE:
        this.lastNote = t;
        this.note(valueToFreq(values[i], n), 0.5);
        if (two && t - this.lastSecond > 70) {
          this.lastSecond = t;
          this.note(valueToFreq(values[j], n), 0.3, 0.014);
        }
        return true;
      case EV.SWAP:
        this.lastNote = t;
        this.lastSecond = t;
        this.note(valueToFreq(values[i], n), 0.8);
        if (two) this.note(valueToFreq(values[j], n), 0.6, 0.016);
        return true;
      case EV.SET:
        this.lastNote = t;
        this.note(valueToFreq(values[i], n), 0.7);
        return true;
      case EV.READ:
        this.lastNote = t;
        this.note(valueToFreq(values[i], n), 0.34);
        return true;
      case EV.MARK:
      case EV.MARKRANGE:
        this.lastNote = t;
        this.note(valueToFreq(values[i], n) * 2, 0.2);
        return true;
      default:
        return false;
    }
  }

  /** One operation with the custom voice: its own loudness, pitch shift and switch. */
  customEvent(type, values, i, j, two, t) {
    const kind = OP_BY_EV[type];
    if (!kind) return false;
    const op = this.synth.ops[kind];
    if (!op.on || op.vol <= 0) return false;
    const n = values.length;
    const k = Math.pow(2, op.shift / 12);
    const level = op.vol / 100;
    const freq = (v) => synthFreq(this.synth, v, n) * k;
    this.lastNote = t;
    switch (kind) {
      case 'compare':
        this.note(freq(values[i]), level);
        if (two && t - this.lastSecond > 70) {
          this.lastSecond = t;
          this.note(freq(values[j]), level * 0.6, 0.014);
        }
        break;
      case 'swap':
        this.lastSecond = t;
        this.note(freq(values[i]), level);
        if (two) this.note(freq(values[j]), level * 0.75, 0.016);
        break;
      case 'mark':
        // the octave above marks an element that reached its final place
        this.note(freq(values[i]) * 2, level);
        break;
      default:
        this.note(freq(values[i]), level);
        break;
    }
    return true;
  }

  /**
   * The sound of a sort that reached the end.
   *
   * One sort plays the whole figure and the chord. In a battle every racer
   * plays the next note of the figure as it finishes, and the last one also
   * gets the chord — so the order of finishing can be heard.
   *
   * @param {number} place 0-based order of finishing (0 = first)
   * @param {number} count how many sorts are running
   * @param {boolean} allDone whether this was the last one
   * @returns {boolean} whether anything was played
   */
  complete(place = 0, count = 1, allDone = true) {
    if (!this.enabled || this.ctx.state !== 'running') return false;
    return this.playFinish(place, count, allDone);
  }

  /** The jingle, whatever the switch of the sound says (the Sound tab listens to it). */
  playFinish(place = 0, count = 1, allDone = true) {
    if (this.ctx.state !== 'running') return false;
    if (this.samples.finish) {
      // in a battle every finisher plays the file two semitones higher than the one before
      return this.playSample('finish', 0.8, Math.pow(2, (Math.min(place, 6) * 2) / 12));
    }
    if (this.synth.finish.on) return this.customFinish(place, count, allDone);
    const solo = count <= 1;
    if (solo) {
      FINISH_NOTES.forEach((f, i) => this.tone(CHIME, f, 0.8, i * FINISH_GAP, true));
    } else {
      this.tone(CHIME, FINISH_NOTES[place % FINISH_NOTES.length], 0.9, 0, true);
    }
    if (allDone) {
      const at = solo ? FINISH_NOTES.length * FINISH_GAP : CHORD_DELAY;
      FINISH_CHORD.forEach((f) => this.tone(CHIME, f, 0.5, at, true));
    }
    return true;
  }

  /** The jingle of your own: its melody step by step, then the chord. */
  customFinish(place, count, allDone) {
    const f = this.synth.finish;
    const def = makeChimeDef(f);
    const level = f.level / 100;
    const solo = count <= 1;
    let last = -1;
    if (solo) {
      f.melody.forEach((semi, step) => {
        if (semi == null) return;
        last = step;
        this.tone(def, semisToHz(semi), level * 0.8, step * f.gap, true);
      });
    } else {
      // in a battle every racer plays the next note of the melody as it finishes
      const steps = f.melody.filter((semi) => semi != null);
      if (steps.length) this.tone(def, semisToHz(steps[place % steps.length]), level * 0.9, 0, true);
    }
    if (allDone && f.chord.length) {
      const at = solo ? (last + 1) * f.gap : CHORD_DELAY;
      for (const semi of f.chord) this.tone(def, semisToHz(semi), level * 0.5, at, true);
    }
    return true;
  }

  /** A rising run of notes with the custom voice, whatever voice is selected. */
  previewOps() {
    if (this.ctx.state !== 'running') return false;
    const def = this.voiceDef(true);
    const n = 12;
    for (let v = 1; v <= n; v++) this.tone(def, synthFreq(this.synth, v, n), 0.6, (v - 1) * 0.12, true);
    return true;
  }

  /** The jingle that is in use: the custom one when it is on, the built-in one otherwise. */
  previewFinish() {
    return this.playFinish(0, 1, true);
  }

  /**
   * Play the values of an array one after another, in index order, whatever
   * the sound switch says. Long arrays are thinned out, so a melody never has
   * more than `maxNotes` notes.
   *
   * @param {number[]} values
   * @param {{step?: number, delay?: number, maxNotes?: number}} [opts]
   *   `step`: seconds between two notes, `delay`: seconds before the first one
   * @returns {number} seconds from now until the last note has started (0 when nothing was played)
   */
  melody(values, opts = {}) {
    if (this.ctx.state !== 'running' || !Array.isArray(values) || !values.length) return 0;
    const n = values.length;
    const maxNotes = Math.max(1, Math.floor(opts.maxNotes ?? 128));
    const stride = Math.ceil(n / maxNotes);
    const count = Math.ceil(n / stride);
    const def = this.voiceDef();
    // long notes overlap less, so that a dozen of them at most sound together
    const step = Math.max(opts.step ?? 0.06, def.dur * 0.05);
    const delay = Math.max(0, opts.delay ?? 0);
    const freq = this.custom ? (v) => synthFreq(this.synth, v, n) : (v) => valueToFreq(v, n);
    for (let k = 0; k < count; k++) this.tone(def, freq(values[k * stride]), 0.6, delay + k * step, true);
    return delay + (count - 1) * step;
  }

  /** Play one note with the selected voice. `level` is 0..1, `delay` in seconds. */
  note(freq, level, delay = 0) {
    this.tone(this.voiceDef(), freq, level, delay);
  }

  /** The definition of the selected voice (or of the custom one, when `force` is set). */
  voiceDef(force = false) {
    if (force || this.custom) {
      if (!this.customDef) this.customDef = makeVoiceDef(this.synth);
      return this.customDef;
    }
    return VOICE_DEFS[this.voiceId] || VOICE_DEFS.pure;
  }

  /**
   * Play one note with the given voice definition.
   * @param {boolean} [force] play even when every voice is busy (the jingle does)
   */
  tone(def, freq, level, delay = 0, force = false) {
    if (!force && this.active >= this.maxVoices) {
      this.dropped++;
      return;
    }
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const dur = def.dur;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, level * def.level), t + def.attack);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    env.connect(this.out);
    const main = def.build(ctx, env, freq, t);
    this.active++;
    this.notes++;
    main.onended = () => {
      this.active = Math.max(0, this.active - 1);
      try {
        env.disconnect();
      } catch {
        /* already disconnected */
      }
    };
  }
}

/** Create an AudioContext if the browser has one. */
export function createAudioContext() {
  const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
  return Ctor ? new Ctor() : null;
}
