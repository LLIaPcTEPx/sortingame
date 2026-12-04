import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULTS,
  LIMITS,
  MAX_RACERS,
  DURATIONS,
  STORAGE_KEY,
  sanitize,
  toQuery,
  fromQuery,
  loadState,
  saveState,
  hasSavedState,
  nextRival,
  pickRacer,
} from '../js/state.js';
import { ALGORITHMS, ORDERS } from '../js/algorithms.js';
import { SHAPES, GLYPHS } from '../js/shapes.js';
import { GRADIENT_PRESETS, DEFAULT_CUSTOM } from '../js/gradients.js';
import { BACKGROUNDS } from '../js/renderer.js';
import { VOICES, DEFAULT_SYNTH, sanitizeSynth } from '../js/sound.js';
import { mockStorage } from './helpers.js';

const custom = { stops: [{ c: '#112233', p: 0 }, { c: '#aabbcc', p: 1 }], reverse: true };

test('defaults are valid and frozen', () => {
  assert.ok(Object.isFrozen(DEFAULTS));
  assert.ok(Object.isFrozen(LIMITS));
  assert.deepEqual(DURATIONS, [5, 10, 20, 0]);
  assert.deepEqual(sanitize({}), sanitize(DEFAULTS));
  assert.equal(sanitize(undefined).alg, 'quick');
  assert.equal(sanitize(null).n, 64);
  assert.equal(sanitize('garbage').shape, 'wheel');
  assert.equal(sanitize(42).bg, 'midnight');
  assert.deepEqual(sanitize(DEFAULTS).custom, { stops: DEFAULT_CUSTOM.stops, reverse: false });
  assert.deepEqual(sanitize({}).synth, sanitizeSynth(DEFAULT_SYNTH));
  assert.deepEqual(sanitize({ synth: { wave: 'square' } }).synth, sanitizeSynth({ wave: 'square' }));
  assert.notEqual(sanitize({}).synth, sanitize({}).synth, 'always a fresh copy');

  assert.ok(ALGORITHMS.some((a) => a.id === DEFAULTS.alg));
  assert.ok(SHAPES.some((s) => s.id === DEFAULTS.shape));
  assert.equal(DEFAULTS.glyph, 'circle');
  assert.ok(GLYPHS.some((g) => g.id === DEFAULTS.glyph));
  assert.ok(ORDERS.includes(DEFAULTS.order));
  assert.ok(GRADIENT_PRESETS.some((g) => g.id === DEFAULTS.gradient));
  assert.ok(BACKGROUNDS.some((b) => b.id === DEFAULTS.bg));
  assert.ok(VOICES.some((v) => v.id === DEFAULTS.voice));
  assert.ok(DURATIONS.includes(DEFAULTS.videoDur));
});

test('sanitize replaces unknown ids and clamps numbers', () => {
  const s = sanitize({
    alg: 'nope',
    shape: 'nope',
    glyph: 'nope',
    order: 'nope',
    n: 1e9,
    gradient: 'nope',
    custom: { stops: 'nope', reverse: 'x' },
    bg: 'nope',
    glow: 500,
    size: 5,
    spin: -1,
    labels: 'maybe',
    voice: 'nope',
    volume: 200,
    sound: 'true',
    speed: 101,
    battle: 0,
    rivals: 'x',
    videoDur: 7,
    lang: 'de',
    seed: 'abc',
    list: '1,2',
  });
  assert.equal(s.alg, 'quick');
  assert.equal(s.shape, 'wheel');
  assert.equal(s.glyph, 'circle');
  assert.equal(s.order, 'shuffle');
  assert.equal(s.n, 1024);
  assert.equal(s.gradient, 'rainbow');
  assert.deepEqual(s.custom, { stops: DEFAULT_CUSTOM.stops, reverse: false });
  assert.equal(s.bg, 'midnight');
  assert.equal(s.glow, 100);
  assert.equal(s.size, 20);
  assert.equal(s.spin, 0);
  assert.equal(s.labels, false);
  assert.equal(s.voice, 'pure');
  assert.equal(s.volume, 100);
  assert.equal(s.sound, true, '"true" is a boolean');
  assert.equal(s.speed, 100);
  assert.equal(s.battle, false, '0 is false');
  assert.deepEqual(s.rivals, ['merge']);
  assert.equal(s.videoDur, 10);
  assert.equal(s.lang, null);
  assert.equal(s.seed, 0);
  assert.deepEqual(s.list, []);

  assert.equal(sanitize({ glyph: 'triangle' }).glyph, 'triangle');
  assert.equal(sanitize({ glyph: 42 }).glyph, 'circle');

  assert.equal(sanitize({ n: 3 }).n, 4);
  assert.equal(sanitize({ n: '128' }).n, 128);
  assert.equal(sanitize({ n: 'x' }).n, 64);
  assert.equal(sanitize({ n: 64.6 }).n, 65);
  assert.equal(sanitize({ n: null }).n, 64);
  assert.equal(sanitize({ n: '' }).n, 64);
  assert.equal(sanitize({ n: false }).n, 64);
  assert.equal(sanitize({ n: [] }).n, 64);
  assert.equal(sanitize({ speed: '  ' }).speed, 40);
  assert.equal(sanitize({ volume: true }).volume, 70);
  assert.equal(sanitize({ size: 200 }).size, 200);
  assert.equal(sanitize({ labels: '1' }).labels, true);
  assert.equal(sanitize({ labels: false }).labels, false);
  assert.equal(sanitize({ videoDur: '0' }).videoDur, 0);
  assert.equal(sanitize({ videoDur: 20 }).videoDur, 20);
  assert.equal(sanitize({ lang: 'en' }).lang, 'en');
  assert.equal(sanitize({ lang: 'ru' }).lang, 'ru');
  assert.equal(sanitize({ gradient: 'custom', custom: { stops: [{ c: '#f00', p: 0 }, { c: '#00f', p: 1 }] } }).custom.stops[0].c, '#ff0000');
});

test('rivals are valid, unique, limited — and never the main algorithm', () => {
  const ids = ALGORITHMS.map((a) => a.id);
  assert.deepEqual(
    sanitize({ rivals: [ids[3], ids[3], 'nope', ids[5], ids[6], ids[7], ids[8]] }).rivals,
    [ids[3], ids[5], ids[6], ids[7], ids[8]],
  );
  assert.deepEqual(sanitize({ rivals: [] }).rivals, ['merge']);
  assert.deepEqual(sanitize({ rivals: ['nope'] }).rivals, ['merge']);
  assert.deepEqual(sanitize({ rivals: [ids[1], ids[2]] }).rivals, [ids[1], ids[2]]);
  assert.equal(MAX_RACERS, 9, 'a battle has at most nine racers');
  assert.equal(LIMITS.maxRivals, 8);
  assert.equal(sanitize({ rivals: [ids[1], ids[2]] }).rivals.length, 2);
  // nine racers fit, a tenth does not; nobody shares an algorithm
  const ten = sanitize({ rivals: ids.slice(1, 11) }).rivals;
  assert.equal(ten.length, 8);
  assert.deepEqual(ten, ids.slice(1, 9));
  assert.equal(new Set(ten).size, 8);
  assert.ok(!ten.includes('quick'));
  assert.notEqual(sanitize({ rivals: [ids[1]] }).rivals, sanitize({ rivals: [ids[1]] }).rivals, 'always a fresh array');

  // a racer never sorts with the algorithm of another one
  assert.deepEqual(sanitize({ alg: 'merge', rivals: ['merge'] }).rivals, ['heap']);
  assert.deepEqual(sanitize({ alg: 'merge', rivals: ['heap', 'merge', 'heap'] }).rivals, ['heap']);
  assert.deepEqual(sanitize({ alg: 'merge' }).rivals, ['heap']);
  assert.deepEqual(sanitize({ alg: 'merge', rivals: [] }).rivals, ['heap']);
});

test('nextRival proposes an algorithm nobody uses yet', () => {
  assert.equal(nextRival([]), 'merge');
  assert.equal(nextRival(['quick']), 'merge');
  assert.equal(nextRival(['quick', 'merge']), 'heap');
  assert.equal(nextRival(['quick', 'merge', 'heap']), 'insertion');
  assert.equal(nextRival(['quick', 'merge', 'heap', 'insertion']), 'shell');
  assert.equal(nextRival(['quick', 'merge', 'heap', 'insertion', 'shell']), 'quick3');
  assert.equal(nextRival(['quick', 'merge', 'heap', 'insertion', 'shell', 'quick3', 'dualpivot']), 'bubble');
  assert.equal(nextRival(['merge', 'heap', 'insertion', 'shell', 'bubble', 'quick']), 'quick3');
  assert.equal(nextRival(['merge', 'heap', 'insertion', 'shell', 'quick3', 'dualpivot', 'bubble', 'quick']), 'selection');
  // the favourite list is used up: any other algorithm that takes any array size
  const favourites = [
    'merge', 'heap', 'insertion', 'shell', 'quick3', 'dualpivot', 'bubble', 'quick', 'selection', 'comb', 'cocktail', 'gnome',
    'tim', 'radix', 'counting', 'bucket', 'bottomup', 'natural', 'ciura', 'pratt', 'binaryinsertion', 'bingo', 'pigeonhole',
    'msdradix', 'shear',
  ];
  const expected = ALGORITHMS.find((a) => !a.cap && !favourites.includes(a.id)).id;
  assert.equal(nextRival(favourites), expected);
  assert.ok(!ALGORITHMS.find((a) => a.id === expected).cap, 'no cap on the array size');
  // every racer of a full battle gets its own algorithm
  const full = ['quick'];
  while (full.length < MAX_RACERS) full.push(nextRival(full));
  assert.equal(new Set(full).size, MAX_RACERS);
  assert.ok(full.every((id) => ALGORITHMS.some((a) => a.id === id)));
  assert.ok(nextRival(ALGORITHMS.map((a) => a.id)), 'never undefined');
});

test('pickRacer gives a racer another algorithm; taken ones swap', () => {
  const base = sanitize({ alg: 'quick', rivals: ['merge', 'heap'] });
  assert.deepEqual(pickRacer(base, 0, 'shell'), sanitize({ alg: 'shell', rivals: ['merge', 'heap'] }));
  assert.deepEqual(pickRacer(base, 1, 'bubble'), sanitize({ alg: 'quick', rivals: ['bubble', 'heap'] }));
  assert.deepEqual(pickRacer(base, 2, 'bubble'), sanitize({ alg: 'quick', rivals: ['merge', 'bubble'] }));
  // the choice is already taken: the two racers swap, nobody shares an algorithm
  assert.deepEqual(pickRacer(base, 0, 'heap'), sanitize({ alg: 'heap', rivals: ['merge', 'quick'] }));
  assert.deepEqual(pickRacer(base, 1, 'quick'), sanitize({ alg: 'merge', rivals: ['quick', 'heap'] }));
  assert.deepEqual(pickRacer(base, 2, 'merge'), sanitize({ alg: 'quick', rivals: ['heap', 'merge'] }));
  assert.deepEqual(pickRacer(base, 2, 'heap'), base, 'its own algorithm');
  // junk changes nothing, and the input is left alone
  for (const [index, id] of [[0, 'nope'], [5, 'shell'], [-1, 'shell'], [1.5, 'shell'], ['1', 'shell']]) {
    assert.deepEqual(pickRacer(base, index, id), base, `${index} / ${id}`);
  }
  assert.deepEqual(base, sanitize({ alg: 'quick', rivals: ['merge', 'heap'] }));
  assert.deepEqual(pickRacer({ alg: 'merge', rivals: ['merge'] }, 1, 'quick'), sanitize({ alg: 'merge', rivals: ['quick'] }));
});

test('a share link only carries what differs from the defaults', () => {
  assert.equal(toQuery(DEFAULTS), '');
  assert.equal(toQuery({}), '');
  assert.equal(toQuery('garbage'), '');

  const q = new URLSearchParams(toQuery({ alg: 'heap', n: 128, sound: true, labels: true, glyph: 'square' }));
  assert.deepEqual([...q.keys()].sort(), ['alg', 'glyph', 'labels', 'n', 'sound']);
  assert.equal(q.get('glyph'), 'square');
  assert.equal(q.get('alg'), 'heap');
  assert.equal(q.get('n'), '128');
  assert.equal(q.get('sound'), '1');
  assert.equal(q.get('labels'), '1');

  // battle mode always names its rivals
  assert.equal(toQuery({ lang: 'en' }), 'lang=en');
  assert.equal(toQuery({ lang: 'ru' }), 'lang=ru');
  assert.equal(toQuery({ battle: true }), 'battle=1&rivals=merge');
  assert.equal(toQuery({ rivals: ['heap'] }), '', 'rivals without battle are not shared');

  // a sound of your own travels as JSON, and only when it is not the default one
  assert.equal(toQuery({ synth: DEFAULT_SYNTH }), '');
  assert.equal(toQuery({ synth: {} }), '');
  const own = new URLSearchParams(toQuery({ synth: { wave: 'square' } }));
  assert.deepEqual([...own.keys()], ['synth']);
  assert.equal(JSON.parse(own.get('synth')).wave, 'square');
});

test('a share link survives a round trip', () => {
  const states = [
    DEFAULTS,
    { alg: 'merge', shape: 'spiral', glyph: 'star', order: 'reversed', n: 257, gradient: 'fire', bg: 'day', glow: 0, size: 200, spin: 77, labels: true, voice: 'glass', volume: 0, sound: true, speed: 100, videoDur: 0, lang: 'en' },
    { gradient: 'custom', custom },
    { battle: true, rivals: ['heap', 'bubble', 'radix'] },
    { battle: true, rivals: ['bogo'], n: 8, speed: 0 },
    { battle: true, rivals: ['merge', 'heap', 'insertion', 'shell', 'bubble', 'selection', 'comb', 'cocktail'] },
    { seed: 123456, order: 'nearly', n: 300 },
    { list: [5, 3, 9, 1], n: 64 },
    {
      voice: 'custom',
      synth: {
        wave: 'sawtooth',
        octave: 0,
        dur: 0.4,
        scale: 'major',
        ops: { read: { on: false }, swap: { vol: 10, shift: -7 } },
        finish: { on: true, wave: 'square', gap: 0.2, melody: [12, null, 7, null, null, null, null], chord: [0] },
      },
    },
  ];
  for (const state of states) {
    const clean = sanitize(state);
    const link = toQuery(clean);
    assert.deepEqual(fromQuery(link ? `?${link}` : ''), clean, link);
    assert.deepEqual(sanitize(fromQuery(link ? `?${link}` : '')), clean);
  }
});

test('fromQuery ignores junk and layers on top of the base settings', () => {
  const s = fromQuery('?alg=nope&shape=nope&glyph=nope&n=abc&grad=custom&cg=zzz&rivals=heap,nope&dur=7&lang=de&size=9999');
  assert.equal(s.alg, 'quick');
  assert.equal(s.glyph, 'circle');
  assert.equal(fromQuery('?glyph=triangle').glyph, 'triangle');
  assert.equal(s.n, 64);
  assert.equal(s.gradient, 'custom', 'the custom gradient can still be selected');
  assert.deepEqual(s.custom.stops, DEFAULT_CUSTOM.stops, 'a broken gradient text keeps the base colours');
  assert.deepEqual(s.rivals, ['heap'], 'unknown rivals are dropped');
  assert.equal(s.videoDur, 10);
  assert.equal(s.lang, null);
  assert.equal(s.size, 200);

  const base = sanitize({ alg: 'heap', n: 128, speed: 10 });
  const layered = fromQuery('?speed=90', base);
  assert.equal(layered.alg, 'heap', 'kept from the base');
  assert.equal(layered.n, 128);
  assert.equal(layered.speed, 90, 'overridden by the link');

  assert.equal(fromQuery('?battle=0', { battle: true }).battle, false);
  assert.equal(fromQuery('?sound=1').sound, true);
  assert.equal(fromQuery('?rev=1&grad=custom&cg=ff0000@0,0000ff@1').custom.reverse, true);
  assert.equal(fromQuery('?rev=0&grad=custom&cg=ff0000@0,0000ff@1').custom.reverse, false);
  assert.deepEqual(fromQuery('?grad=custom&cg=ff0000@0,0000ff@1').custom.stops, [
    { c: '#ff0000', p: 0 },
    { c: '#0000ff', p: 1 },
  ]);
  assert.deepEqual(fromQuery(null), sanitize(DEFAULTS));

  // a broken sound in the link leaves the one of the base settings alone
  const mine = sanitize({ synth: { wave: 'square' } });
  for (const broken of ['%7Bnot json', '5', 'null', '%5B%5D']) {
    assert.deepEqual(fromQuery(`?synth=${broken}`, mine).synth, mine.synth, broken);
  }
  assert.deepEqual(fromQuery('?synth=%7B%22wave%22%3A%22triangle%22%7D', mine).synth.wave, 'triangle');
});

test('the seed and a list of your own are kept, shared and restored', () => {
  assert.equal(DEFAULTS.seed, 0);
  assert.deepEqual(DEFAULTS.list, []);
  assert.equal(sanitize({ seed: '000042' }).seed, 42);
  assert.equal(sanitize({ seed: 42 }).seed, 42);
  assert.equal(sanitize({ seed: 1234567 }).seed, 999999);
  assert.equal(sanitize({ seed: -1 }).seed, 0);
  assert.equal(sanitize({ seed: 17.6 }).seed, 18);
  for (const junk of ['abc', '', null, undefined, true, {}, [], NaN]) {
    assert.equal(sanitize({ seed: junk }).seed, 0, String(junk));
  }
  assert.deepEqual(sanitize({ list: '5, 3, 9, 1' }).list, [5, 3, 9, 1]);
  assert.deepEqual(sanitize({ list: [5, 3, 9, 1] }).list, [5, 3, 9, 1]);
  assert.deepEqual(sanitize({ list: '1,2' }).list, []);
  assert.deepEqual(sanitize({ list: [5, 3, 9, 1] }).list, sanitize({ list: [5, 3, 9, 1] }).list);

  // the link
  assert.equal(toQuery({ seed: 0 }), '');
  assert.equal(toQuery({ seed: 42 }), 'seed=000042');
  assert.equal(toQuery({ seed: 123456 }), 'seed=123456');
  assert.equal(toQuery({ list: [5, 3, 9, 1] }), 'list=5%2C3%2C9%2C1');
  const q = new URLSearchParams(toQuery({ seed: 7, list: [1, 2, 3, 4], n: 16 }));
  assert.deepEqual([...q.keys()].sort(), ['list', 'n', 'seed']);
  assert.equal(q.get('seed'), '000007');
  assert.equal(fromQuery('?seed=7').seed, 7);
  assert.equal(fromQuery('?seed=abc').seed, 0);
  assert.deepEqual(fromQuery('?seed=000007&list=1,2,3,4').list, [1, 2, 3, 4]);
  assert.deepEqual(fromQuery('?list=1,2').list, []);
  // a link that says nothing about them keeps the settings it is laid on
  assert.equal(fromQuery('?n=8', { seed: 99, list: [1, 2, 3, 4] }).seed, 99);
  assert.deepEqual(fromQuery('?n=8', { seed: 99, list: [1, 2, 3, 4] }).list, [1, 2, 3, 4]);

  // saved settings
  const storage = mockStorage();
  assert.equal(hasSavedState(storage), false);
  saveState(storage, { seed: 4242, list: [9, 8, 7, 6] });
  assert.equal(hasSavedState(storage), true);
  assert.equal(loadState(storage, '').seed, 4242);
  assert.deepEqual(loadState(storage, '').list, [9, 8, 7, 6]);
  assert.equal(loadState(storage, '?seed=1&list=1,2,3,4').seed, 1);
  assert.deepEqual(loadState(storage, '?seed=1&list=1,2,3,4').list, [1, 2, 3, 4]);
  assert.equal(hasSavedState(null), false);
  assert.equal(
    hasSavedState({
      getItem() {
        throw new Error('denied');
      },
    }),
    false,
  );
});

test('loadState merges saved settings, then the link', () => {
  const storage = mockStorage({
    [STORAGE_KEY]: JSON.stringify({ alg: 'merge', n: 200, sound: true, rivals: ['heap', 'bubble'], custom }),
  });
  const s = loadState(storage, '');
  assert.equal(s.alg, 'merge');
  assert.equal(s.n, 200);
  assert.equal(s.sound, true);
  assert.deepEqual(s.rivals, ['heap', 'bubble']);
  assert.deepEqual(s.custom, custom);
  assert.equal(s.shape, 'wheel', 'unsaved settings stay at their defaults');

  const linked = loadState(storage, '?alg=heap&n=32');
  assert.equal(linked.alg, 'heap');
  assert.equal(linked.n, 32);
  assert.equal(linked.sound, true, 'the link does not reset the rest');

  for (const broken of ['{not json', 'null', '"text"', '[]']) {
    const st = mockStorage({ [STORAGE_KEY]: broken });
    assert.deepEqual(loadState(st, ''), sanitize(DEFAULTS), broken);
  }
  assert.deepEqual(loadState(null, ''), sanitize(DEFAULTS));
  assert.deepEqual(loadState(undefined, undefined), sanitize(DEFAULTS));
});

test('saveState stores a clean copy and never throws', () => {
  const storage = mockStorage();
  saveState(storage, { alg: 'heap', n: 5000, rivals: ['nope'] });
  const saved = JSON.parse(storage.getItem(STORAGE_KEY));
  assert.equal(saved.alg, 'heap');
  assert.equal(saved.n, 1024, 'saved values are already sanitized');
  assert.deepEqual(saved.rivals, ['merge']);
  assert.deepEqual(loadState(storage, ''), saved);

  const failing = {
    setItem() {
      throw new Error('QuotaExceededError');
    },
  };
  assert.doesNotThrow(() => saveState(failing, DEFAULTS));
  assert.doesNotThrow(() => saveState(null, DEFAULTS));
});
