/**
 * Sound: every operation on the array plays a short note whose pitch depends
 * on the value of the element, so a sorting run becomes a melody.
 *
 * Four voices (all free):
 *   pure   – soft sine with a quiet octave
 *   piano  – three harmonics through a closing low-pass
 *   glass  – FM bell with an inharmonic partial
 *   retro  – square wave "chiptune"
 *
 * A sort that reaches the end is rewarded with a short jingle (`complete`):
 * a rising C-major figure on a soft bell, and a chord when everything is done.
 *
 * The module only needs an AudioContext-like object, so it can be tested
 * with a small mock.
 *
 * @module sound
 */

import { EV } from './algorithms.js';

export const VOICES = [
  { id: 'pure', name: { ru: 'Чистый', en: 'Pure' } },
  { id: 'piano', name: { ru: 'Пианино', en: 'Piano' } },
  { id: 'glass', name: { ru: 'Стекло', en: 'Glass' } },
  { id: 'retro', name: { ru: 'Ретро', en: 'Retro' } },
];

export const VOICE_BY_ID = Object.fromEntries(VOICES.map((v) => [v.id, v]));

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

const LOW_HZ = 110;
const OCTAVES = 3.2;
const PENTATONIC = [0, 2, 4, 7, 9];

/** Snap a frequency to the nearest note of a major pentatonic scale. */
function snapToScale(freq) {
  const semis = 12 * Math.log2(freq / LOW_HZ);
  const octave = Math.floor(semis / 12);
  const rest = semis - octave * 12;
  let best = 0;
  let bestDist = Infinity;
  for (const s of [...PENTATONIC, 12]) {
    const d = Math.abs(rest - s);
    if (d < bestDist) {
      bestDist = d;
      best = s;
    }
  }
  return LOW_HZ * Math.pow(2, (octave * 12 + best) / 12);
}

/**
 * Frequency of the note for value `v` in an array of `n` elements.
 * Small arrays are snapped to a pentatonic scale so they sound musical.
 */
export function valueToFreq(v, n) {
  if (!(n > 1)) return LOW_HZ;
  const t = clamp((v - 1) / (n - 1), 0, 1);
  const f = LOW_HZ * Math.pow(2, t * OCTAVES);
  return n <= 48 ? snapToScale(f) : f;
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
};

/* ------------------------------------------------------------------ */
/* the jingle of a finished sort                                       */
/* ------------------------------------------------------------------ */

/** Rising figure (G4 C5 E5 G5) and the chord it resolves to (C5 E5 G5 C6). */
const FINISH_NOTES = [392.0, 523.25, 659.25, 783.99];
const FINISH_CHORD = [523.25, 659.25, 783.99, 1046.5];
const FINISH_GAP = 0.09;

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
    const solo = count <= 1;
    if (solo) {
      FINISH_NOTES.forEach((f, i) => this.tone(CHIME, f, 0.8, i * FINISH_GAP, true));
    } else {
      this.tone(CHIME, FINISH_NOTES[place % FINISH_NOTES.length], 0.9, 0, true);
    }
    if (allDone) {
      const at = solo ? FINISH_NOTES.length * FINISH_GAP : 0.12;
      FINISH_CHORD.forEach((f) => this.tone(CHIME, f, 0.5, at, true));
    }
    return true;
  }

  /** Play one note with the selected voice. `level` is 0..1, `delay` in seconds. */
  note(freq, level, delay = 0) {
    this.tone(VOICE_DEFS[this.voiceId] || VOICE_DEFS.pure, freq, level, delay);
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
