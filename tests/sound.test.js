import test from 'node:test';
import assert from 'node:assert/strict';

import {
  Sound,
  VOICES,
  VOICE_BY_ID,
  CUSTOM_VOICE,
  WAVES,
  SCALE_IDS,
  OP_KINDS,
  JINGLE_ROWS,
  JINGLE_STEPS,
  DEFAULT_SYNTH,
  FINISH_SECONDS,
  SYNTH_PRESETS,
  presetSynth,
  valueToFreq,
  synthFreq,
  sanitizeSynth,
  makeVoiceDef,
  semisToHz,
  noteName,
  finishSeconds,
} from '../js/sound.js';
import { EV } from '../js/algorithms.js';
import { SAMPLE_LIMITS } from '../js/samples.js';
import { mockAudioContext, mockAudioBuffer } from './helpers.js';

const values = [5, 2, 9, 1, 7, 3];

test('thirteen voices with names in both languages: twelve ready ones and one of your own', () => {
  assert.deepEqual(
    VOICES.map((v) => v.id),
    [
      'pure',
      'piano',
      'glass',
      'retro',
      'marimba',
      'organ',
      'pluck',
      'bass',
      'flute',
      'synth',
      'metal',
      'pizz',
      'custom',
    ],
  );
  assert.equal(CUSTOM_VOICE, 'custom');
  for (const v of VOICES) {
    assert.ok(v.name.ru && v.name.en);
    assert.equal(VOICE_BY_ID[v.id], v);
  }
});

test('pitch rises with the value', () => {
  const top = 110 * 2 ** 3.2;
  let last = 0;
  for (let v = 1; v <= 200; v++) {
    const f = valueToFreq(v, 200);
    assert.ok(f > last, `value ${v} is higher than ${v - 1}`);
    assert.ok(f >= 110 - 1e-9 && f <= top + 1e-9);
    last = f;
  }
  assert.equal(valueToFreq(1, 1), 110);
  assert.equal(valueToFreq(3, 1), 110);
  assert.ok(valueToFreq(64, 64) > valueToFreq(1, 64));
});

test('small arrays are snapped to a pentatonic scale', () => {
  const scale = new Set([0, 2, 4, 7, 9]);
  for (const n of [3, 8, 16, 48]) {
    for (let v = 1; v <= n; v++) {
      const semis = 12 * Math.log2(valueToFreq(v, n) / 110);
      const step = Math.round((((semis % 12) + 12) % 12) * 100) / 100;
      assert.ok(scale.has(step), `n=${n} v=${v} is ${step} semitones above the root`);
    }
  }
});

test('notes are rate limited', () => {
  let clock = 0;
  const snd = new Sound(mockAudioContext(), { clock: () => clock, minGapMs: 20 });
  assert.equal(snd.event(EV.COMPARE, values, 0, 0), true);
  assert.equal(snd.notes, 1);
  assert.equal(snd.event(EV.SWAP, values, 0, 1), false, 'too soon');
  assert.equal(snd.notes, 1);
  clock += 25;
  assert.equal(snd.event(EV.SWAP, values, 0, 1), true);
  assert.equal(snd.notes, 3, 'a swap plays both elements');

  // a comparison adds its second note only when the previous one is old enough
  clock += 25;
  assert.equal(snd.event(EV.COMPARE, values, 0, 1), true);
  assert.equal(snd.notes, 4);
  clock += 100;
  assert.equal(snd.event(EV.COMPARE, values, 2, 3), true);
  assert.equal(snd.notes, 6);
});

test('every voice handles every event type', () => {
  for (const voice of VOICES) {
    let clock = 0;
    const ctx = mockAudioContext();
    const snd = new Sound(ctx, { clock: () => (clock += 100) });
    snd.setVoice(voice.id);
    for (let type = 0; type <= 5; type++) {
      assert.equal(snd.event(type, values, 1, 4), true, `${voice.id} type ${type}`);
    }
    assert.ok(snd.notes >= 6, `${voice.id} played notes`);
    const oscs = ctx.nodes.filter((n) => n.kind === 'osc');
    assert.ok(oscs.length >= 6 && oscs.every((o) => o.started && o.stopped));
    for (const o of oscs) {
      // the vibrato of the flute is not a note
      if (o.frequency.value < 20) continue;
      // fundamental (an octave down for the bass), overtones up to ×4 and the octave of a "mark" note
      assert.ok(o.frequency.value >= 55 && o.frequency.value <= 110 * 2 ** 5.8, `${voice.id}: frequency in range`);
    }
    const gains = ctx.nodes.filter((n) => n.kind === 'gain');
    assert.ok(gains.some((g) => g.gain.events.some((e) => e[0] === 'exp' && e[1] > 0.0001)), 'envelope rises');
    assert.ok(gains.some((g) => g.gain.events.some((e) => e[0] === 'exp' && e[1] === 0.0001)), 'envelope decays');
  }
});

test('a finished sort plays a rising figure and a chord', () => {
  const ctx = mockAudioContext();
  const snd = new Sound(ctx);
  assert.equal(snd.complete(0, 1, true), true);
  assert.equal(snd.notes, 8, 'four notes of the figure and a chord of four');
  // the main oscillator of a note is the one that gets `onended`
  const mains = ctx.nodes.filter((n) => n.kind === 'osc' && typeof n.onended === 'function');
  assert.equal(mains.length, 8);
  const figure = mains.slice(0, 4);
  assert.deepEqual(
    figure.map((o) => o.frequency.value),
    [392, 523.25, 659.25, 783.99],
    'G4 C5 E5 G5',
  );
  for (let i = 1; i < figure.length; i++) assert.ok(figure[i].startAt > figure[i - 1].startAt, 'note by note');
  const chord = mains.slice(4);
  assert.deepEqual(
    chord.map((o) => o.frequency.value),
    [523.25, 659.25, 783.99, 1046.5],
    'C major',
  );
  assert.ok(chord.every((o) => o.startAt === chord[0].startAt), 'the chord sounds together');
  assert.ok(chord[0].startAt > figure[3].startAt, 'and follows the figure');
  // C major: the notes are 4, 7 and 12 semitones above the root
  const semis = chord.map((o) => Math.round(12 * Math.log2(o.frequency.value / chord[0].frequency.value)));
  assert.deepEqual(semis, [0, 4, 7, 12]);
  // every note fades over the same time, however late it starts
  const envelopes = ctx.nodes.filter((n) => n.kind === 'gain' && n.gain.events.length === 3);
  assert.equal(envelopes.length, 8);
  const fades = envelopes.map((g) => g.gain.events[2][2] - g.gain.events[0][2]);
  assert.ok(fades.every((f) => Math.abs(f - 0.9) < 1e-9), `fades: ${fades}`);
  // a delayed note of an ordinary voice fades just like an immediate one
  const one = new Sound(mockAudioContext());
  one.note(440, 0.5, 0);
  one.note(440, 0.5, 0.25);
  const voice = one.ctx.nodes.filter((n) => n.kind === 'gain' && n.gain.events.length === 3);
  assert.ok(Math.abs(voice[0].gain.events[2][2] - voice[1].gain.events[2][2] + 0.25) < 1e-9, 'same fade, a quarter of a second later');
});

test('in a battle every racer plays the next note, the last one gets the chord', () => {
  const ctx = mockAudioContext();
  const snd = new Sound(ctx);
  assert.equal(snd.complete(0, 3, false), true);
  assert.equal(snd.notes, 1);
  assert.equal(snd.complete(1, 3, false), true);
  assert.equal(snd.notes, 2);
  assert.equal(snd.complete(2, 3, true), true);
  assert.equal(snd.notes, 7, 'the third note and the chord');
  const mains = ctx.nodes.filter((n) => n.kind === 'osc' && typeof n.onended === 'function');
  assert.deepEqual(
    mains.slice(0, 3).map((o) => o.frequency.value),
    [392, 523.25, 659.25],
    'the figure rises with the order of finishing',
  );
  assert.equal(snd.complete(4, 5, false), true);
  const all = ctx.nodes.filter((n) => n.kind === 'osc' && typeof n.onended === 'function');
  assert.equal(all[7].frequency.value, 392, 'the figure starts over after four racers');
  // without the last racer there is no chord
  const partial = new Sound(mockAudioContext());
  partial.complete(0, 2, false);
  assert.equal(partial.notes, 1);
});

test('the jingle is a soft bell of its own and stays quiet when it has to', () => {
  const ctx = mockAudioContext();
  const snd = new Sound(ctx);
  snd.setVoice('retro');
  snd.complete(0, 1, true);
  const oscs = ctx.nodes.filter((n) => n.kind === 'osc');
  assert.ok(oscs.every((o) => o.type === 'sine'), 'no square wave, whatever the selected voice');
  assert.ok(oscs.every((o) => o.stopAt - o.startAt > 0.8), 'the notes ring');
  assert.ok(oscs.every((o) => o.frequency.value >= 392 && o.frequency.value <= 1046.5 * 4), 'in the octave of the jingle');

  const suspended = new Sound(mockAudioContext({ state: 'suspended' }));
  assert.equal(suspended.complete(0, 1, true), false);
  assert.equal(suspended.notes, 0);
  const muted = new Sound(mockAudioContext());
  muted.enabled = false;
  assert.equal(muted.complete(0, 1, true), false);
  assert.equal(muted.notes, 0);
});

test('the jingle sounds even when every voice is busy', () => {
  const ctx = mockAudioContext();
  const snd = new Sound(ctx, { maxVoices: 3 });
  for (let k = 0; k < 10; k++) snd.note(440, 0.5);
  assert.equal(snd.active, 3);
  assert.equal(snd.dropped, 7);
  // a sort that ends while the notes of the previous one are still ringing
  assert.equal(snd.complete(0, 1, true), true);
  assert.equal(snd.notes, 11, 'eight more notes on top of the three that sounded');
  assert.equal(snd.active, 11, 'they are not dropped');
  assert.equal(snd.dropped, 7);
  assert.equal(snd.note(440, 0.5), undefined, 'ordinary notes still wait for a free voice');
  assert.equal(snd.dropped, 8);
});

test('polyphony is limited and voices are released', () => {
  const ctx = mockAudioContext();
  const snd = new Sound(ctx, { maxVoices: 3 });
  for (let k = 0; k < 10; k++) snd.note(440, 0.5);
  assert.equal(snd.active, 3);
  assert.equal(snd.dropped, 7);
  const main = ctx.nodes.filter((n) => n.kind === 'osc' && typeof n.onended === 'function');
  assert.equal(main.length, 3);
  main[0].onended();
  assert.equal(snd.active, 2);
  snd.note(440, 0.5);
  assert.equal(snd.active, 3);
});

test('no sound while the context is suspended, disabled or the index is wrong', () => {
  const ctx = mockAudioContext({ state: 'suspended' });
  const snd = new Sound(ctx, { clock: () => 0 });
  assert.equal(snd.event(EV.COMPARE, values, 0, 1), false);
  assert.equal(snd.notes, 0);

  const live = new Sound(mockAudioContext(), { clock: () => 1000 });
  live.enabled = false;
  assert.equal(live.event(EV.SWAP, values, 0, 1), false);
  live.enabled = true;
  assert.equal(live.event(EV.COMPARE, values, -1, 1), false);
  assert.equal(live.event(EV.COMPARE, values, 6, 1), false);
  assert.equal(live.event(EV.COMPARE, values, 0, 99), true, 'a bad second index only drops the second note');
  assert.equal(live.notes, 1);
  assert.equal(live.event(42, values, 0, 1), false, 'unknown event type');
});

test('mixer controls', () => {
  const ctx = mockAudioContext();
  const snd = new Sound(ctx);
  snd.setVolume(0.3);
  assert.equal(snd.master.gain.value, 0.3);
  snd.setVolume(5);
  assert.equal(snd.master.gain.value, 1);
  snd.setVolume(-1);
  assert.equal(snd.master.gain.value, 0);
  snd.setPan(0.5);
  assert.equal(snd.panner.pan.value, 0.5);
  snd.setPan(-4);
  assert.equal(snd.panner.pan.value, -1);
  snd.setVoice('retro');
  assert.equal(snd.voiceId, 'retro');
  snd.setVoice('nope');
  assert.equal(snd.voiceId, 'retro');

  const comp = ctx.nodes.find((n) => n.kind === 'comp');
  assert.ok(comp.outputs.includes(ctx.destination));
  assert.equal(snd.stream.id, 'audio-stream');
  assert.equal(snd.stream, snd.stream, 'the stream is created once');
  assert.ok(comp.outputs.some((o) => o.kind === 'stream'));

  const plain = new Sound(mockAudioContext({ panner: false }));
  assert.equal(plain.panner, null, 'works without StereoPanner');
  assert.ok(plain.out.outputs.includes(plain.master));
  assert.equal(plain.stream.id, 'audio-stream');

  const bare = new Sound(mockAudioContext({ panner: false, compressor: false }));
  assert.equal(bare.tail, bare.master, 'works without a compressor');
  assert.ok(bare.master.outputs.includes(bare.ctx.destination));
  assert.equal(bare.stream.id, 'audio-stream');
});

/* ------------------------------------------------------------------ */
/* a sound of your own                                                 */
/* ------------------------------------------------------------------ */

const mains = (ctx) => ctx.nodes.filter((n) => n.kind === 'osc' && typeof n.onended === 'function');
const envelopes = (ctx) => ctx.nodes.filter((n) => n.kind === 'gain' && n.gain.events.length === 3);

test('the settings of a custom sound are completed, clamped and never shared', () => {
  assert.deepEqual(sanitizeSynth(undefined), sanitizeSynth({}));
  assert.deepEqual(sanitizeSynth(null), sanitizeSynth(DEFAULT_SYNTH));
  assert.deepEqual(sanitizeSynth('garbage'), sanitizeSynth(DEFAULT_SYNTH));
  assert.deepEqual(sanitizeSynth(42), sanitizeSynth(DEFAULT_SYNTH));
  assert.deepEqual(WAVES, ['sine', 'triangle', 'square', 'sawtooth']);
  assert.deepEqual(SCALE_IDS, ['auto', 'penta', 'major', 'chromatic', 'none']);
  assert.deepEqual(OP_KINDS, ['compare', 'swap', 'set', 'read', 'mark']);
  assert.equal(JINGLE_STEPS, 7);
  assert.equal(DEFAULT_SYNTH.finish.on, false, 'the built-in jingle is used until one is made');

  // the result is always a fresh object: editing it never changes the defaults
  const a = sanitizeSynth();
  a.ops.swap.vol = 1;
  a.finish.melody[0] = 12;
  a.finish.chord.push(2);
  assert.equal(sanitizeSynth().ops.swap.vol, 80);
  assert.equal(sanitizeSynth().finish.melody[0], -5);
  assert.deepEqual(sanitizeSynth().finish.chord, [12, 7, 4, 0]);
  assert.notEqual(sanitizeSynth().ops, sanitizeSynth().ops);

  const s = sanitizeSynth({
    wave: 'square',
    octave: 2,
    attack: -1,
    dur: 99,
    low: 1,
    range: 9,
    scale: 'major',
    ops: { read: { on: false, vol: 500, shift: -40 }, swap: { shift: 3.6 }, nope: { on: false } },
    finish: {
      on: true,
      wave: 'sawtooth',
      dur: 9,
      gap: 0,
      level: 300,
      melody: [7, 1, 'x', 4, 12, null],
      chord: [0, 0, 4, 99, -5],
    },
  });
  assert.equal(s.wave, 'square');
  assert.equal(s.octave, 1);
  assert.equal(s.attack, 0.001);
  assert.equal(s.dur, 1.2);
  assert.equal(s.low, 55);
  assert.equal(s.range, 4);
  assert.equal(s.scale, 'major');
  assert.deepEqual(Object.keys(s.ops), OP_KINDS);
  assert.deepEqual(s.ops.read, { on: false, vol: 100, shift: -12 });
  assert.deepEqual(s.ops.swap, { on: true, vol: 80, shift: 4 });
  assert.deepEqual(s.ops.compare, DEFAULT_SYNTH.ops.compare);
  assert.deepEqual(s.finish, {
    on: true,
    wave: 'sawtooth',
    dur: 2.5,
    gap: 0.04,
    level: 100,
    melody: [7, null, null, 4, 12, null, null],
    chord: [4, 0, -5],
  });
  assert.deepEqual(sanitizeSynth(s), s, 'clean settings stay as they are');

  // junk where objects are expected
  for (const junk of [
    { ops: 5, finish: 'x' },
    { ops: [1], finish: [] },
    { ops: { swap: 3 }, finish: { melody: 'x', chord: 7 } },
    { wave: 'nope', scale: 'nope', ops: { set: { on: 'yes', vol: 'x', shift: null } }, finish: { on: 1, wave: 0 } },
  ]) {
    assert.deepEqual(sanitizeSynth(junk), sanitizeSynth(DEFAULT_SYNTH), JSON.stringify(junk));
  }
  // numbers may come as strings; blanks, booleans and objects mean "not set"
  const t = sanitizeSynth({ dur: '0.5', low: '220', range: '2', octave: '0.5', ops: { mark: { vol: '30', shift: '7' } } });
  assert.equal(t.dur, 0.5);
  assert.equal(t.low, 220);
  assert.equal(t.range, 2);
  assert.equal(t.octave, 0.5);
  assert.deepEqual(t.ops.mark, { on: true, vol: 30, shift: 7 });
  for (const blank of ['', '  ', true, false, null, {}, []]) {
    assert.equal(sanitizeSynth({ dur: blank }).dur, DEFAULT_SYNTH.dur, String(blank));
  }
});

test('the pitch of a custom voice follows its own range and scale', () => {
  const base = sanitizeSynth();
  const step = (f) => Math.round((((12 * Math.log2(f / 110)) % 12) + 12) % 12);
  const inScale = (synth, n, scale) => {
    let last = 0;
    for (let v = 1; v <= n; v++) {
      const f = synthFreq(synth, v, n);
      assert.ok(scale.includes(step(f)), `n=${n} v=${v}: ${step(f)} semitones`);
      assert.ok(f >= last, 'the pitch never falls');
      last = f;
    }
  };
  assert.equal(synthFreq(base, 1, 1), 110);
  assert.equal(synthFreq(base, 5, 1), 110);
  assert.equal(synthFreq(base, 1, 200), 110);
  assert.ok(Math.abs(synthFreq(base, 200, 200) - 110 * 2 ** 3.2) < 1e-6, 'big arrays are continuous');
  assert.equal(synthFreq(undefined, 1, 100), 110);
  inScale(base, 32, [0, 2, 4, 7, 9]);
  inScale(sanitizeSynth({ scale: 'penta' }), 200, [0, 2, 4, 7, 9]);
  inScale(sanitizeSynth({ scale: 'major' }), 64, [0, 2, 4, 5, 7, 9, 11]);
  inScale(sanitizeSynth({ scale: 'chromatic' }), 64, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  const free = sanitizeSynth({ scale: 'none', low: 220, range: 1 });
  assert.equal(synthFreq(free, 1, 64), 220);
  assert.equal(synthFreq(free, 64, 64), 440);
  assert.equal(synthFreq(free, 3, 1), 220);
  assert.ok(synthFreq(sanitizeSynth({ scale: 'none' }), 1, 200) <= synthFreq(sanitizeSynth({ scale: 'none' }), 200, 200));
});

test('the notes of the jingle editor', () => {
  assert.deepEqual(
    JINGLE_ROWS.map(noteName),
    ['C6', 'A5', 'G5', 'E5', 'D5', 'C5', 'A4', 'G4'],
  );
  assert.equal(noteName(-12), 'C4');
  assert.equal(noteName(-1), 'B4');
  assert.equal(noteName(1), 'C#5');
  assert.equal(semisToHz(0), 523.25);
  assert.ok(Math.abs(semisToHz(12) - 1046.5) < 1e-9);
  assert.ok(Math.abs(semisToHz(-5) - 392) < 0.01, 'G4');
  assert.ok(Math.abs(semisToHz(7) - 783.99) < 0.01);
});

test('the definition of a custom voice', () => {
  const def = makeVoiceDef({ wave: 'square', octave: 0, dur: 0.03, attack: 0.08 });
  assert.equal(def.level, 0.42, 'a square wave is kept quiet');
  assert.equal(def.dur, 0.03);
  assert.equal(def.attack, 0.015, 'a long attack on a very short note is cut');
  const ctx = mockAudioContext();
  const main = def.build(ctx, ctx.createGain(), 440, 0);
  assert.equal(main.type, 'square');
  assert.equal(ctx.nodes.filter((n) => n.kind === 'osc').length, 1, 'no octave when its level is zero');
  const full = makeVoiceDef({ wave: 'triangle', octave: 0.5 });
  const ctx2 = mockAudioContext();
  const main2 = full.build(ctx2, ctx2.createGain(), 440, 0);
  assert.equal(main2.type, 'triangle');
  const oscs = ctx2.nodes.filter((n) => n.kind === 'osc');
  assert.equal(oscs.length, 2);
  assert.deepEqual(
    oscs.map((o) => o.frequency.value),
    [440, 880],
  );
  // the first gain is the output the test passed in, the second one belongs to the octave
  assert.equal(ctx2.nodes.filter((n) => n.kind === 'gain' && n.gain.events.length === 0).pop().gain.value, 0.25);
  for (const wave of WAVES) assert.equal(makeVoiceDef({ wave }).level > 0, true);
});

test('the custom voice plays every operation its own way', () => {
  let clock = 0;
  const ctx = mockAudioContext();
  const snd = new Sound(ctx, {
    clock: () => clock,
    synth: {
      wave: 'square',
      octave: 0,
      ops: { compare: { shift: 12 }, swap: { vol: 40 }, read: { on: false }, mark: { shift: -12, vol: 10 } },
    },
  });
  snd.setVoice('custom');
  assert.equal(snd.custom, true);
  const f = (v) => valueToFreq(v, values.length);

  // a comparison: one octave up
  assert.equal(snd.event(EV.COMPARE, values, 0, 0), true);
  assert.equal(snd.notes, 1);
  assert.equal(mains(ctx)[0].type, 'square');
  assert.ok(Math.abs(mains(ctx)[0].frequency.value - f(values[0]) * 2) < 1e-6);
  clock = 100;
  assert.equal(snd.event(EV.COMPARE, values, 0, 1), true);
  assert.equal(snd.notes, 3, 'the second element joins');
  assert.ok(Math.abs(mains(ctx)[2].frequency.value - f(values[1]) * 2) < 1e-6);
  clock = 130;
  assert.equal(snd.event(EV.COMPARE, values, 0, 1), true);
  assert.equal(snd.notes, 4, 'too soon for the second element again');

  // a swap: both elements, quieter
  clock = 260;
  assert.equal(snd.event(EV.SWAP, values, 0, 1), true);
  assert.equal(snd.notes, 6);
  const env = envelopes(ctx);
  assert.equal(env.length, 6, 'one envelope per note');
  assert.ok(Math.abs(env[4].gain.events[1][1] - 0.4 * 0.42) < 1e-9, '40% of a square wave');
  assert.ok(env[5].gain.events[1][1] < env[4].gain.events[1][1], 'the second element is a little quieter');
  assert.ok(Math.abs(mains(ctx)[4].frequency.value - f(values[0])) < 1e-9, 'no shift');
  assert.ok(Math.abs(mains(ctx)[5].frequency.value - f(values[1])) < 1e-9);

  // a read: switched off
  clock = 400;
  assert.equal(snd.event(EV.READ, values, 0, 0), false);
  assert.equal(snd.notes, 6);

  // a write: the default loudness
  assert.equal(snd.event(EV.SET, values, 2, 0), true);
  assert.equal(snd.notes, 7);
  assert.ok(Math.abs(envelopes(ctx)[6].gain.events[1][1] - 0.7 * 0.42) < 1e-9);

  // a mark: the octave above, shifted down an octave again
  clock = 600;
  assert.equal(snd.event(EV.MARK, values, 2, 0), true);
  assert.ok(Math.abs(mains(ctx)[7].frequency.value - f(values[2])) < 1e-9);
  assert.ok(Math.abs(envelopes(ctx)[7].gain.events[1][1] - 0.1 * 0.42) < 1e-9);
  clock = 800;
  assert.equal(snd.event(EV.MARKRANGE, values, 2, 4), true);
  assert.equal(snd.notes, 9);

  // loudness zero is silence too, and unknown events play nothing
  snd.setSynth({ ops: { swap: { vol: 0 } } });
  clock = 1000;
  assert.equal(snd.event(EV.SWAP, values, 0, 1), false);
  assert.equal(snd.event(42, values, 0, 1), false);
  assert.equal(snd.event(EV.COMPARE, values, 9, 1), false, 'index out of range');
  assert.equal(snd.notes, 9);

  // a built-in voice is not affected by any of it
  const plain = new Sound(mockAudioContext(), { clock: () => 1000, synth: { wave: 'sawtooth', ops: { read: { on: false } } } });
  plain.setVoice('pure');
  assert.equal(plain.event(EV.READ, values, 0, 0), true);
  assert.equal(mains(plain.ctx)[0].type, 'sine');
});

test('a jingle of your own: the melody step by step, then the chord', () => {
  const ctx = mockAudioContext();
  const snd = new Sound(ctx, {
    synth: {
      finish: { on: true, wave: 'triangle', dur: 0.5, gap: 0.2, level: 80, melody: [0, null, 7, 12, null, null, null], chord: [4, 0] },
    },
  });
  assert.equal(snd.complete(0, 1, true), true);
  assert.equal(snd.notes, 5, 'three notes of the melody and a chord of two');
  const notes = mains(ctx);
  assert.deepEqual(
    notes.map((o) => o.frequency.value),
    [0, 7, 12, 4, 0].map(semisToHz),
  );
  assert.ok(notes.every((o) => o.type === 'triangle'));
  // a rest keeps its beat: the notes stay on steps 1, 3 and 4
  assert.ok(Math.abs(notes[1].startAt - notes[0].startAt - 0.4) < 1e-9);
  assert.ok(Math.abs(notes[2].startAt - notes[0].startAt - 0.6) < 1e-9);
  // the chord follows the last note
  assert.ok(Math.abs(notes[3].startAt - notes[0].startAt - 0.8) < 1e-9);
  assert.equal(notes[3].startAt, notes[4].startAt);
  assert.ok(notes.every((o) => Math.abs(o.stopAt - o.startAt - 0.53) < 1e-9), 'they ring for the chosen length');
  const env = envelopes(ctx);
  assert.ok(Math.abs(env[0].gain.events[1][1] - 0.8 * 0.8 * 0.9) < 1e-9, '80% of a triangle wave');
  assert.ok(env[3].gain.events[1][1] < env[0].gain.events[1][1], 'the chord is softer');

  // in a battle every racer plays the next note of the melody, the last one the chord
  const battle = new Sound(mockAudioContext(), { synth: { finish: { on: true, melody: [0, 4, null, null, null, null, null], chord: [7] } } });
  assert.equal(battle.complete(0, 3, false), true);
  assert.equal(battle.complete(1, 3, false), true);
  assert.equal(battle.complete(2, 3, true), true);
  assert.deepEqual(
    mains(battle.ctx).map((o) => o.frequency.value),
    [0, 4, 0, 7].map(semisToHz),
    'the melody starts over after its two notes',
  );

  // a melody of rests is not a jingle: nothing to play until the chord
  const silent = new Sound(mockAudioContext(), { synth: { finish: { on: true, melody: [null, null, null, null, null, null, null], chord: [] } } });
  assert.equal(silent.complete(0, 1, true), true);
  assert.equal(silent.notes, 0);
  const quiet = new Sound(mockAudioContext(), { synth: { finish: { on: true, melody: [0, null, null, null, null, null, null], chord: [0] } } });
  quiet.complete(0, 2, false);
  assert.equal(quiet.notes, 1, 'no chord before the last racer');
  // switched off: the built-in jingle
  const off = new Sound(mockAudioContext(), { synth: { finish: { on: false, melody: [12, 12, 12, 12, 12, 12, 12] } } });
  off.complete(0, 1, true);
  assert.deepEqual(
    mains(off.ctx).map((o) => o.frequency.value),
    [392, 523.25, 659.25, 783.99, 523.25, 659.25, 783.99, 1046.5],
  );
  // it needs a running context and the sound switch, like every other sound
  const asleep = new Sound(mockAudioContext({ state: 'suspended' }), { synth: { finish: { on: true } } });
  assert.equal(asleep.complete(0, 1, true), false);
  const muted = new Sound(mockAudioContext(), { synth: { finish: { on: true } } });
  muted.enabled = false;
  assert.equal(muted.complete(0, 1, true), false);
  assert.equal(muted.notes, 0);
});

test('how long a jingle rings', () => {
  assert.equal(FINISH_SECONDS, 1.3);
  assert.equal(finishSeconds(undefined), 1.3);
  assert.equal(finishSeconds(DEFAULT_SYNTH), 1.3);
  assert.equal(finishSeconds({ finish: { on: false, dur: 2.5, gap: 0.3 } }), 1.3, 'the built-in jingle is used');
  const solo = finishSeconds({ finish: { on: true, dur: 0.5, gap: 0.2, melody: [0, null, 7, null, null, null, null] } });
  assert.ok(Math.abs(solo - 1.1) < 1e-9, 'three steps of 0.2 s and 0.5 s of chord');
  assert.ok(Math.abs(finishSeconds({ finish: { on: true, dur: 0.5, gap: 0.2 } }, 4) - 0.62) < 1e-9, 'a battle: the chord right away');
  assert.ok(Math.abs(finishSeconds({ finish: { on: true, dur: 0.5, gap: 0.2, melody: [null, null, null, null, null, null, null] } }) - 0.5) < 1e-9);
});

test('the Sound tab can listen to the sound of your own', () => {
  const ctx = mockAudioContext();
  const snd = new Sound(ctx, { synth: { wave: 'sawtooth' } });
  snd.setVoice('retro');
  snd.enabled = false;
  assert.equal(snd.previewOps(), true, 'it works with the sound switched off');
  assert.equal(snd.notes, 12);
  const oscs = ctx.nodes.filter((n) => n.kind === 'osc');
  assert.ok(oscs.every((o) => o.type === 'sawtooth'), 'the custom voice, whatever voice is selected');
  assert.equal(oscs.length, 24, 'every note with its octave');
  let last = 0;
  for (const o of mains(ctx)) {
    assert.ok(o.frequency.value >= last, 'a rising run');
    last = o.frequency.value;
  }
  assert.equal(snd.previewFinish(), true);
  assert.equal(snd.notes, 20, 'the built-in jingle while the custom one is off');

  // new settings are used at once, and the mixer keeps its own copy
  const next = sanitizeSynth({
    wave: 'triangle',
    finish: { on: true, wave: 'square', melody: [0, null, null, null, null, null, null], chord: [] },
  });
  snd.setSynth(next);
  next.wave = 'sine';
  assert.equal(snd.synth.wave, 'triangle');
  assert.equal(snd.previewFinish(), true);
  assert.equal(snd.notes, 21, 'one note, no chord');
  assert.equal(mains(ctx).at(-1).type, 'square', 'the jingle has a waveform of its own');
  assert.equal(snd.previewOps(), true);
  assert.equal(snd.notes, 33);
  assert.equal(mains(ctx).at(-1).type, 'triangle');
  snd.setSynth(undefined);
  assert.equal(snd.synth.wave, 'sine');

  const asleep = new Sound(mockAudioContext({ state: 'suspended' }));
  assert.equal(asleep.previewOps(), false);
  assert.equal(asleep.previewFinish(), false);
  assert.equal(asleep.notes, 0);
});

test('a melody plays an array in index order; long arrays are thinned out', () => {
  const ctx = mockAudioContext();
  const snd = new Sound(ctx);
  const end = snd.melody([3, 2, 1], { step: 0.1 });
  assert.equal(snd.notes, 3, 'one note per element');
  assert.equal(end, 0.2, 'the last note starts 0.2 s from now');
  const first = mains(ctx);
  assert.deepEqual(first.map((o) => o.startAt), [0, 0.1, 0.2]);
  assert.ok(first[0].frequency.value > first[1].frequency.value, 'the first element is the highest');
  assert.ok(first[1].frequency.value > first[2].frequency.value);

  // it sounds with the switch off and can wait for its turn
  snd.enabled = false;
  const before = snd.notes;
  assert.equal(snd.melody([1, 2], { step: 0.05, delay: 2 }), 2.05);
  assert.equal(snd.notes, before + 2);
  assert.deepEqual(mains(ctx).slice(before).map((o) => o.startAt), [2, 2.05]);

  // the voice of your own follows its own pitch
  const own = new Sound(mockAudioContext(), { synth: { wave: 'square', scale: 'none' } });
  own.setVoice('custom');
  own.melody([3, 2, 1], { step: 0.1 });
  const mine = mains(own.ctx);
  assert.equal(mine.length, 3);
  assert.ok(mine.every((o) => o.type === 'square'));
  assert.ok(Math.abs(mine[0].frequency.value / mine[2].frequency.value - 2 ** 3.2) < 1e-6, 'three octaves and a bit');

  // long notes do not pile up: the gap grows with their length
  const slow = new Sound(mockAudioContext(), { synth: { wave: 'sine', dur: 1 } });
  slow.setVoice('custom');
  assert.equal(slow.melody([1, 2, 3], { step: 0.001 }), 0.1);

  // a long array is thinned out to at most maxNotes notes
  const long = Array.from({ length: 1000 }, (_, i) => i + 1);
  const many = new Sound(mockAudioContext());
  many.melody(long, { step: 0.01, maxNotes: 100 });
  assert.equal(many.notes, 100);
  const all = new Sound(mockAudioContext());
  all.melody(long, { step: 0.001, maxNotes: 5000 });
  assert.equal(all.notes, 1000);

  // nothing to play
  const notes = snd.notes;
  assert.equal(snd.melody([]), 0);
  assert.equal(snd.melody('nope'), 0);
  assert.equal(snd.melody(null), 0);
  assert.equal(snd.notes, notes);
  const asleep = new Sound(mockAudioContext({ state: 'suspended' }));
  assert.equal(asleep.melody([1, 2, 3]), 0);
  assert.equal(asleep.notes, 0);
});

test('the mixer remembers the voice and the settings it was given', () => {
  const snd = new Sound(mockAudioContext(), { synth: { wave: 'square' } });
  assert.equal(snd.custom, false);
  assert.equal(snd.synth.wave, 'square');
  assert.deepEqual(snd.synth, sanitizeSynth({ wave: 'square' }));
  snd.setVoice('custom');
  assert.equal(snd.custom, true);
  snd.setVoice('nope');
  assert.equal(snd.voiceId, 'custom', 'an unknown voice changes nothing');
  const custom = snd.voiceDef();
  assert.equal(custom, snd.voiceDef(true), 'the definition of the custom voice is built once');
  snd.setVoice('pure');
  assert.equal(snd.voiceDef(), snd.voiceDef(), 'the ready voices are always the same objects');
  assert.notEqual(snd.voiceDef(), custom);
  snd.setSynth({ wave: 'sine' });
  assert.notEqual(snd.voiceDef(true), custom, 'new settings, new definition');
});

test('eight presets for the custom sound, all different', () => {
  assert.deepEqual(
    SYNTH_PRESETS.map((p) => p.id),
    ['arcade', 'bells', 'bassline', 'flute', 'keys', 'chip', 'marimba', 'robot'],
  );
  const seen = new Set();
  for (const preset of SYNTH_PRESETS) {
    assert.ok(preset.name.ru && preset.name.en, `${preset.id} is translated`);
    const synth = presetSynth(preset.id);
    assert.deepEqual(synth, sanitizeSynth(preset.synth), `${preset.id} is valid as it is`);
    assert.equal(synth.finish.on, true, `${preset.id} brings its own jingle`);
    assert.ok(synth.finish.melody.some((semi) => semi != null), `${preset.id} has a melody`);
    assert.ok(synth.finish.chord.length >= 2, `${preset.id} has a chord`);
    const key = JSON.stringify(synth);
    assert.ok(!seen.has(key), `${preset.id} differs from the other presets`);
    seen.add(key);
    assert.notDeepEqual(synth, sanitizeSynth(), `${preset.id} differs from the default sound`);
  }
  assert.equal(presetSynth('nope'), null);
});

test('a file of your own stands in for the sound of an operation', () => {
  let clock = 0;
  const ctx = mockAudioContext();
  const snd = new Sound(ctx, { clock: () => (clock += 100) });
  const buffer = mockAudioBuffer(0.4);
  assert.equal(snd.hasSample('swap'), false);
  assert.equal(snd.setSample('swap', buffer), true);
  assert.equal(snd.hasSample('swap'), true);
  assert.equal(snd.setSample('nope', buffer), false, 'only operations and the finish');
  assert.equal(snd.setSample('swap', null), false);
  assert.equal(snd.hasSample('nope'), false);

  assert.equal(snd.event(EV.SWAP, values, 1, 4), true);
  const sources = ctx.nodes.filter((n) => n.kind === 'source');
  assert.equal(sources.length, 1, 'the file is played once');
  assert.equal(sources[0].buffer, buffer);
  assert.equal(sources[0].started, true);
  assert.equal(sources[0].stopped, true);
  assert.equal(ctx.nodes.filter((n) => n.kind === 'osc').length, 0, 'and no oscillator is used for it');

  // the other operations still use the voice
  assert.equal(snd.event(EV.COMPARE, values, 1, 4), true);
  assert.equal(ctx.nodes.filter((n) => n.kind === 'osc').length >= 1, true);

  snd.clearSample('swap');
  assert.equal(snd.hasSample('swap'), false);
  const before = ctx.nodes.filter((n) => n.kind === 'source').length;
  assert.equal(snd.event(EV.SWAP, values, 1, 4), true);
  assert.equal(ctx.nodes.filter((n) => n.kind === 'source').length, before, 'the voice is back');
});

test('the pitch of a file follows the value when it is allowed to', () => {
  const rates = (follow) => {
    let clock = 0;
    const ctx = mockAudioContext();
    const snd = new Sound(ctx, { clock: () => (clock += 100) });
    snd.setSample('compare', mockAudioBuffer(0.2), { follow });
    snd.event(EV.COMPARE, [1, 2, 3, 4, 5, 6, 7, 8], 0, 0);
    snd.event(EV.COMPARE, [1, 2, 3, 4, 5, 6, 7, 8], 7, 7);
    return ctx.nodes.filter((n) => n.kind === 'source').map((n) => n.playbackRate.value);
  };
  const on = rates(true);
  assert.ok(Math.abs(on[0] - 0.5) < 1e-9, 'the smallest value is an octave down');
  assert.ok(Math.abs(on[1] - 2) < 1e-9, 'the largest is an octave up');
  assert.deepEqual(rates(false), [1, 1], 'without following, the file is played as recorded');

  // the switch applies to every file at once
  let clock = 0;
  const ctx = mockAudioContext();
  const snd = new Sound(ctx, { clock: () => (clock += 100) });
  snd.setSample('compare', mockAudioBuffer(0.2));
  snd.setSample('swap', mockAudioBuffer(0.2), { follow: false });
  snd.setSampleFollow(false);
  snd.event(EV.COMPARE, values, 5, 0);
  snd.event(EV.SWAP, values, 5, 0);
  assert.deepEqual(
    ctx.nodes.filter((n) => n.kind === 'source').map((n) => n.playbackRate.value),
    [1, 1],
  );
});

test('the settings of the custom voice count for a file too', () => {
  const play = (synth) => {
    const ctx = mockAudioContext();
    const snd = new Sound(ctx, { clock: () => 100, synth });
    snd.setVoice(CUSTOM_VOICE);
    snd.setSample('swap', mockAudioBuffer(0.2));
    const played = snd.event(EV.SWAP, values, 1, 4);
    return { played, sources: ctx.nodes.filter((n) => n.kind === 'source') };
  };
  const off = play({ ops: { swap: { on: false } } });
  assert.equal(off.played, false, 'the switch of the operation turns the file off');
  assert.equal(off.sources.length, 0);

  const shifted = play({ ops: { swap: { on: true, vol: 100, shift: 12 } }, wave: 'sine' });
  assert.equal(shifted.played, true);
  assert.equal(shifted.sources.length, 1);
  // value 2 of 6: a little above the lowest → about 0.63 × 2 (one octave up)
  const rate = shifted.sources[0].playbackRate.value;
  assert.ok(rate > 1.2 && rate < 1.4, `rate ${rate}`);
});

test('a file is cut to its limit and brought to a sensible loudness', () => {
  const play = (kind, buffer) => {
    const ctx = mockAudioContext();
    const snd = new Sound(ctx, { clock: () => 0 });
    snd.setSample(kind, buffer);
    if (kind === 'finish') snd.playFinish(0, 1, true);
    else snd.event(EV[kind.toUpperCase()], values, 0, 0);
    const src = ctx.nodes.find((n) => n.kind === 'source');
    return { src, env: ctx.nodes.filter((n) => n.kind === 'gain').find((g) => g.outputs.includes(snd.out)) };
  };
  const op = play('compare', mockAudioBuffer(5));
  // the pitch follows the value here, so the limit is on the time the sound lasts
  assert.ok(Math.abs(op.src.stopAt - (SAMPLE_LIMITS.opSeconds + 0.01)) < 1e-9, 'an operation sound stops after 1.5 s');
  const fin = play('finish', mockAudioBuffer(30));
  assert.ok(Math.abs(fin.src.stopAt - (SAMPLE_LIMITS.finishSeconds + 0.01)) < 1e-9, 'the finish after 12 s');
  const peak = Math.max(...op.env.gain.events.map((e) => e[1]));
  assert.ok(Math.abs(peak - 0.5 * 0.9) < 1e-6, `a full-scale file is played at ${peak}`);

  // a quiet file is brought up, but not more than four times
  const quiet = play('compare', mockAudioBuffer(1, { fill: () => 0.1 }));
  const quietPeak = Math.max(...quiet.env.gain.events.map((e) => e[1]));
  assert.ok(Math.abs(quietPeak - 0.5 * 4) < 1e-6, `a quiet file is played at ${quietPeak}`);
});

test('a file for the finish replaces the jingle and rises with the place', () => {
  const ctx = mockAudioContext();
  const snd = new Sound(ctx);
  const buffer = mockAudioBuffer(3);
  snd.setSample('finish', buffer);
  assert.equal(snd.tailSeconds(1), 3, 'the video waits for the file');
  snd.setSample('finish', mockAudioBuffer(30));
  assert.equal(snd.tailSeconds(1), SAMPLE_LIMITS.finishSeconds, 'but not longer than the limit');
  snd.setSample('finish', buffer);
  assert.equal(snd.complete(0, 3, false), true);
  assert.equal(snd.complete(1, 3, false), true);
  assert.equal(snd.complete(9, 3, true), true);
  const sources = ctx.nodes.filter((n) => n.kind === 'source');
  assert.equal(sources.length, 3);
  assert.equal(ctx.nodes.filter((n) => n.kind === 'osc').length, 0, 'no jingle is played');
  assert.equal(sources[0].playbackRate.value, 1);
  assert.ok(Math.abs(sources[1].playbackRate.value - 2 ** (2 / 12)) < 1e-9, 'two semitones higher');
  assert.ok(Math.abs(sources[2].playbackRate.value - 2) < 1e-9, 'at most an octave higher');

  snd.clearSample('finish');
  assert.equal(snd.tailSeconds(1), FINISH_SECONDS);
  assert.equal(snd.previewSample('finish'), false, 'nothing to listen to');
  snd.setSample('finish', buffer);
  assert.equal(snd.previewSample('finish'), true);
  const asleep = new Sound(mockAudioContext({ state: 'suspended' }));
  asleep.setSample('finish', buffer);
  assert.equal(asleep.previewSample('finish'), false);
});
