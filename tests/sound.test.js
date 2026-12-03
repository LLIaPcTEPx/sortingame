import test from 'node:test';
import assert from 'node:assert/strict';

import { Sound, VOICES, VOICE_BY_ID, valueToFreq } from '../js/sound.js';
import { EV } from '../js/algorithms.js';
import { mockAudioContext } from './helpers.js';

const values = [5, 2, 9, 1, 7, 3];

test('four voices with names in both languages', () => {
  assert.deepEqual(
    VOICES.map((v) => v.id),
    ['pure', 'piano', 'glass', 'retro'],
  );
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
      // fundamental, overtones up to ×3.01 and the octave of a "mark" note
      assert.ok(o.frequency.value >= 110 && o.frequency.value <= 110 * 2 ** 5.8, 'frequency in range');
    }
    const gains = ctx.nodes.filter((n) => n.kind === 'gain');
    assert.ok(gains.some((g) => g.gain.events.some((e) => e[0] === 'exp' && e[1] > 0.0001)), 'envelope rises');
    assert.ok(gains.some((g) => g.gain.events.some((e) => e[0] === 'exp' && e[1] === 0.0001)), 'envelope decays');
  }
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
