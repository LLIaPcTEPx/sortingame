/**
 * Playback engine: runs one sorting algorithm as a step-by-step "run" that
 * the UI can advance at any speed, pause, single-step and compare.
 *
 * @module engine
 */

import { EV, Tracked, evType, evI, evJ, getAlgorithm } from './algorithms.js';

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export class Run {
  /**
   * @param {string} algId
   * @param {number[]} values initial array (copied)
   * @param {() => number} [rnd]
   */
  constructor(algId, values, rnd = Math.random) {
    this.alg = getAlgorithm(algId);
    this.n = values.length;
    this.initial = values.slice();
    this.tracked = new Tracked(values.slice());
    this.iter = this.alg.fn(this.tracked, rnd);
    /** 1 where the element is known to be in its final position. */
    this.doneMask = new Uint8Array(this.n);
    /** Indices touched by the latest operation (0–2 of them). */
    this.hi = [];
    this.hiType = -1;
    this.lastEvent = -1;
    this.events = 0;
    this.ops = 0;
    this.swaps = 0;
    this.sets = 0;
    this.finished = false;
    /** Seconds the run has been playing (the UI adds frame time). */
    this.elapsed = 0;
  }

  get values() {
    return this.tracked.v;
  }
  get comparisons() {
    return this.tracked.comparisons;
  }
  get writes() {
    return this.tracked.writes;
  }
  get reads() {
    return this.tracked.reads;
  }

  /**
   * Process one event.
   * @returns {boolean} `false` when the run is already finished.
   */
  step() {
    if (this.finished) return false;
    const r = this.iter.next();
    if (r.done) {
      this.finish();
      return false;
    }
    this.apply(r.value);
    return true;
  }

  apply(e) {
    const type = evType(e);
    const i = evI(e);
    const j = evJ(e);
    this.lastEvent = e;
    this.events++;
    switch (type) {
      case EV.COMPARE:
        this.ops++;
        this.hi = i === j ? [i] : [i, j];
        break;
      case EV.SWAP:
        this.ops++;
        this.swaps++;
        this.hi = [i, j];
        break;
      case EV.SET:
        this.ops++;
        this.sets++;
        this.hi = [i];
        break;
      case EV.READ:
        this.ops++;
        this.hi = [i];
        break;
      case EV.MARK:
        this.doneMask[i] = 1;
        this.hi = [i];
        break;
      case EV.MARKRANGE:
        for (let k = i; k <= j; k++) this.doneMask[k] = 1;
        this.hi = [i, j];
        break;
      default:
        break;
    }
    this.hiType = type;
  }

  finish() {
    this.finished = true;
    this.doneMask.fill(1);
    this.hi = [];
    this.hiType = -1;
  }

  /**
   * Process up to `count` events, but give up early once `budgetMs` of wall
   * time is used up (so very high speeds never freeze the page).
   * @returns {number} events processed
   */
  advance(count, budgetMs = 8) {
    if (this.finished || count <= 0) return 0;
    const start = now();
    let done = 0;
    while (done < count) {
      if (!this.step()) break;
      done++;
      if ((done & 63) === 0 && now() - start > budgetMs) break;
    }
    return done;
  }

  /** True when the array is in non-decreasing order. */
  isSorted() {
    const v = this.values;
    for (let i = 1; i < v.length; i++) if (v[i - 1] > v[i]) return false;
    return true;
  }
}

/**
 * Speed slider (0..100) → operations per second. 0 is one operation per
 * second, 99 is 100 000 per second and 100 means "as fast as possible".
 */
export function speedToOps(slider) {
  const s = Math.max(0, Math.min(100, Number(slider) || 0));
  if (s >= 100) return Infinity;
  return Math.pow(10, s / 20);
}

/**
 * The inverse of `speedToOps`: operations per second → slider position (0..100).
 * Anything up to one operation per second is 0, "as fast as possible" is 100.
 */
export function opsToSpeed(ops) {
  if (ops === Infinity) return 100;
  if (!(ops > 1)) return 0;
  return Math.min(100, 20 * Math.log10(ops));
}

/** Human-readable operations-per-second label. */
export function formatOps(ops) {
  if (!Number.isFinite(ops)) return '∞';
  if (ops >= 1e6) return `${(ops / 1e6).toFixed(ops >= 1e7 ? 0 : 1)}M`;
  if (ops >= 1e3) return `${(ops / 1e3).toFixed(ops >= 1e4 ? 0 : 1)}k`;
  if (ops >= 100) return String(Math.round(ops));
  return String(Math.round(ops * 10) / 10);
}

/** `12.3 s`, `1:05`, `1:02:03`. */
export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const s = Math.floor(seconds);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  const pad = (x) => String(x).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m % 60)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

/** Thousands separator that works for any locale. */
export function formatInt(n) {
  return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}
