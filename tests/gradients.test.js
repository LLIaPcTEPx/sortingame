import test from 'node:test';
import assert from 'node:assert/strict';

import {
  GRADIENT_PRESETS,
  GRADIENT_BY_ID,
  DEFAULT_CUSTOM,
  MAX_STOPS,
  hexToRgb,
  rgbToHex,
  hslToRgb,
  rgbToOklab,
  oklabToRgb,
  normalizeStops,
  isValidStops,
  sampleGradient,
  sampleGradientHex,
  buildLUT,
  gradientCSS,
  parseStops,
  serializeStops,
  randomGradient,
  addStop,
  removeStop,
} from '../js/gradients.js';
import { mulberry32 } from './helpers.js';

const near = (a, b, eps = 1) => Math.abs(a - b) <= eps;

test('ten presets, all valid and fully translated', () => {
  assert.equal(GRADIENT_PRESETS.length, 10);
  assert.equal(new Set(GRADIENT_PRESETS.map((g) => g.id)).size, 10);
  for (const g of GRADIENT_PRESETS) {
    const stops = normalizeStops(g.stops);
    assert.ok(stops, `${g.id} has usable stops`);
    assert.equal(stops[0].p, 0, `${g.id} starts at 0`);
    assert.equal(stops[stops.length - 1].p, 1, `${g.id} ends at 1`);
    assert.ok(g.name.ru && g.name.en, `${g.id} has both names`);
    assert.equal(GRADIENT_BY_ID[g.id], g);
  }
  for (const id of ['rainbow', 'sunset', 'ocean', 'neon', 'fire', 'aurora', 'candy', 'forest', 'ice', 'mono']) {
    assert.ok(GRADIENT_BY_ID[id], `preset ${id}`);
  }
  assert.ok(isValidStops(DEFAULT_CUSTOM.stops));
});

test('hex helpers', () => {
  assert.deepEqual(hexToRgb('#ff8000'), [255, 128, 0]);
  assert.deepEqual(hexToRgb('0f0'), [0, 255, 0]);
  assert.deepEqual(hexToRgb('  #000000 '), [0, 0, 0]);
  for (const bad of ['', '#12', 'nope', '#12345', null, 42, '#gggggg']) {
    assert.equal(hexToRgb(bad), null);
  }
  assert.equal(rgbToHex(255, 128, 0), '#ff8000');
  assert.equal(rgbToHex(-5, 300, 12.4), '#00ff0c');
  assert.equal(rgbToHex(...hslToRgb(0, 100, 50)), '#ff0000');
  assert.equal(rgbToHex(...hslToRgb(120, 100, 50)), '#00ff00');
  assert.equal(rgbToHex(...hslToRgb(240, 100, 50)), '#0000ff');
});

test('OKLab round trip keeps colours', () => {
  for (const hex of ['#000000', '#ffffff', '#ff3b30', '#34c759', '#32ade6', '#8c8c8c', '#123456']) {
    const rgb = hexToRgb(hex);
    const back = oklabToRgb(rgbToOklab(rgb));
    for (let k = 0; k < 3; k++) assert.ok(near(back[k], rgb[k], 0.01), `${hex} channel ${k}`);
  }
});

test('buildLUT: size, endpoints and reverse', () => {
  const stops = [
    { c: '#ff0000', p: 0 },
    { c: '#0000ff', p: 1 },
  ];
  const lut = buildLUT(stops, 64);
  assert.equal(lut.length, 64 * 3);
  assert.deepEqual([lut[0], lut[1], lut[2]], [255, 0, 0]);
  assert.deepEqual([lut[189], lut[190], lut[191]], [0, 0, 255]);

  const rev = buildLUT(stops, 64, true);
  for (let i = 0; i < 64; i++) {
    for (let k = 0; k < 3; k++) assert.equal(rev[i * 3 + k], lut[(63 - i) * 3 + k]);
  }

  const grey = buildLUT([{ c: '#000000', p: 0 }, { c: '#ffffff', p: 1 }], 128);
  for (let i = 1; i < 128; i++) assert.ok(grey[i * 3] >= grey[(i - 1) * 3], 'monotonic');

  assert.equal(buildLUT('garbage', 4).length, 12);
});

test('sampleGradient hits the stops and clamps outside', () => {
  const stops = [
    { c: '#ff0000', p: 0 },
    { c: '#00ff00', p: 0.5 },
    { c: '#0000ff', p: 1 },
  ];
  assert.deepEqual(sampleGradient(stops, 0), [255, 0, 0]);
  assert.deepEqual(sampleGradient(stops, 0.5), [0, 255, 0]);
  assert.deepEqual(sampleGradient(stops, 1), [0, 0, 255]);
  assert.deepEqual(sampleGradient(stops, -3), [255, 0, 0]);
  assert.deepEqual(sampleGradient(stops, 7), [0, 0, 255]);
  assert.equal(sampleGradientHex(stops, 0.5), '#00ff00');
  assert.deepEqual(sampleGradient('nope', 0.3), [255, 255, 255]);
});

test('normalizeStops sorts, clamps, drops invalid entries and enforces limits', () => {
  const out = normalizeStops([
    { c: '#fff', p: 2 },
    { c: 'not-a-colour', p: 0.2 },
    { c: '#000000', p: -1 },
    { c: '#123456', p: 0.25 },
    { c: '#abcdef', p: 'x' },
  ]);
  assert.deepEqual(out, [
    { c: '#000000', p: 0 },
    { c: '#123456', p: 0.25 },
    { c: '#ffffff', p: 1 },
  ]);
  assert.equal(normalizeStops([{ c: '#fff', p: 0 }]), null);
  assert.equal(normalizeStops(null), null);
  assert.equal(normalizeStops('x'), null);
  const many = Array.from({ length: 20 }, (_, i) => ({ c: '#ffffff', p: i / 19 }));
  assert.equal(normalizeStops(many).length, MAX_STOPS);
  assert.equal(isValidStops(many), true);
});

test('text form survives a round trip', () => {
  const stops = [
    { c: '#ff0000', p: 0 },
    { c: '#00ff00', p: 0.5 },
    { c: '#0000ff', p: 1 },
  ];
  const text = serializeStops(stops);
  assert.equal(text, 'ff0000@0,00ff00@0.5,0000ff@1');
  assert.deepEqual(parseStops(text), stops);
  assert.deepEqual(parseStops('#f00@0, #0f0@0.5, 0000FF@1'), stops);
  for (const bad of ['', 'ff0000', 'ff0000@', 'ff0000@x', 'zzz@0,00ff00@1', 'ff0000@0;00ff00@1', null]) {
    assert.equal(parseStops(bad), null);
  }
  assert.equal(serializeStops('nope'), '');
});

test('randomGradient is valid and deterministic', () => {
  const a = randomGradient(mulberry32(7));
  const b = randomGradient(mulberry32(7));
  assert.deepEqual(a, b);
  assert.ok(a.length >= 3 && a.length <= 5);
  assert.ok(isValidStops(a));
  for (let seed = 0; seed < 50; seed++) {
    const g = randomGradient(mulberry32(seed));
    assert.ok(g.length >= 3 && g.length <= 5, `seed ${seed}`);
    assert.equal(g[0].p, 0);
    assert.equal(g[g.length - 1].p, 1);
  }
});

test('addStop and removeStop', () => {
  const base = [
    { c: '#ff0000', p: 0 },
    { c: '#0000ff', p: 1 },
  ];
  const grown = addStop(base);
  assert.equal(base.length, 2, 'input is not modified');
  assert.equal(grown.length, 3);
  assert.ok(near(grown[1].p, 0.5, 0.001), 'new stop goes into the widest gap');
  assert.equal(grown[1].c, sampleGradientHex(base, 0.5), 'new stop takes the colour the gradient already has there');
  for (const t of [0.2, 0.4, 0.6, 0.8]) {
    const a = sampleGradient(base, t);
    const b = sampleGradient(grown, t);
    for (let k = 0; k < 3; k++) assert.ok(near(a[k], b[k]), `gradient is unchanged at ${t}`);
  }

  // the widest gap is the first one (0 → 0.5), so the new stop lands at 0.25
  const forced = addStop(grown, '#00ff00');
  assert.equal(forced.length, 4);
  assert.equal(forced[1].c, '#00ff00');
  assert.equal(forced[1].p, 0.25);
  assert.equal(addStop(grown, 'nope')[1].c, sampleGradientHex(grown, 0.25), 'an invalid colour falls back to the gradient');

  const full = Array.from({ length: MAX_STOPS }, (_, i) => ({ c: '#ffffff', p: i / (MAX_STOPS - 1) }));
  assert.equal(addStop(full).length, MAX_STOPS);

  assert.equal(removeStop(grown, 1).length, 2);
  assert.equal(removeStop(base, 0).length, 2, 'keeps at least two stops');
  assert.equal(removeStop('nope', 0), null);
});

test('gradientCSS lists every stop', () => {
  const css = gradientCSS([
    { c: '#ff0000', p: 0 },
    { c: '#0000ff', p: 1 },
  ]);
  assert.ok(css.startsWith('linear-gradient(90deg,'));
  assert.ok(css.includes('#ff0000 0%'));
  assert.ok(css.includes('#0000ff 100%'));
  const rev = gradientCSS(
    [
      { c: '#ff0000', p: 0 },
      { c: '#0000ff', p: 1 },
    ],
    { reverse: true, angle: 45 },
  );
  assert.ok(rev.startsWith('linear-gradient(45deg,'));
  assert.ok(rev.indexOf('#0000ff') < rev.indexOf('#ff0000'));
  assert.equal(gradientCSS(null), 'linear-gradient(90deg, #fff, #fff)');
});
