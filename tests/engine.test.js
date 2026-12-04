import test from 'node:test';
import assert from 'node:assert/strict';

import { Run, speedToOps, opsToSpeed, formatOps, formatTime, formatInt } from '../js/engine.js';
import { EV, makeValues, countOps, getAlgorithm } from '../js/algorithms.js';
import { mulberry32 } from './helpers.js';

const shuffled = (n, seed = 1) => makeValues(n, 'shuffle', mulberry32(seed));

test('a run sorts the array and marks every element final', () => {
  for (const id of ['quick', 'merge', 'heap', 'bubble', 'insertion', 'radix', 'shell', 'zigzag']) {
    const run = new Run(id, shuffled(48));
    run.advance(Infinity, 5000);
    assert.ok(run.finished, `${id} finished`);
    assert.ok(run.isSorted(), `${id} sorted`);
    assert.ok(run.doneMask.every((x) => x === 1), `${id} marks everything`);
    assert.deepEqual(run.hi, []);
    assert.equal(run.hiType, -1);
    assert.equal(run.step(), false, 'stepping a finished run does nothing');
    assert.equal(run.advance(10, 5000), 0);
  }
});

const isMark = (type) => type === EV.MARK || type === EV.MARKRANGE;

test('advance processes exactly the requested number of events', () => {
  const run = new Run('quick', shuffled(32));
  assert.equal(run.advance(10, 5000), 10);
  assert.equal(run.events, 10);
  assert.equal(run.advance(0, 5000), 0);
  assert.equal(run.events, 10);
  assert.equal(run.advance(5, 5000), 5);
  assert.equal(run.events, 15);

  // the same events, stepped one by one, give the same counters
  const slow = new Run('quick', shuffled(32));
  let ops = 0;
  let marks = 0;
  while (slow.events < 15) {
    assert.ok(slow.step());
    if (isMark(slow.hiType)) marks++;
    else ops++;
  }
  assert.equal(run.ops, ops, 'marks are not operations');
  assert.equal(run.events, run.ops + marks);
  assert.equal(run.swaps, slow.swaps);
  assert.deepEqual(run.values, slow.values);
});

test('counters agree with countOps', () => {
  for (const id of ['quick', 'merge', 'heap', 'bubble', 'counting', 'bucket']) {
    const values = shuffled(40, 3);
    const run = new Run(id, values);
    let marks = 0;
    while (run.step()) if (isMark(run.hiType)) marks++;
    const expected = countOps(getAlgorithm(id).fn, values);
    assert.equal(run.ops, expected.ops, `${id} ops`);
    assert.equal(run.comparisons, expected.comparisons, `${id} comparisons`);
    assert.equal(run.writes, expected.writes, `${id} writes`);
    assert.equal(run.reads, expected.reads, `${id} reads`);
    assert.equal(run.events, run.ops + marks, `${id}: every event is an operation or a mark`);
    assert.ok(run.swaps + run.sets <= run.writes, `${id}: swaps and writes are part of the writes`);
  }
});

test('sorted input needs no writes', () => {
  for (const id of ['insertion', 'selection', 'bubble', 'cocktail']) {
    const run = new Run(id, makeValues(40, 'sorted'));
    run.advance(Infinity, 5000);
    assert.ok(run.finished);
    assert.equal(run.writes, 0, `${id} writes`);
    assert.equal(run.swaps, 0, `${id} swaps`);
    assert.ok(run.comparisons > 0, `${id} still compares`);
  }
});

test('the initial array is copied', () => {
  const values = shuffled(16, 9);
  const original = values.slice();
  const run = new Run('quick', values);
  values[0] = 999;
  run.advance(Infinity, 5000);
  assert.ok(run.isSorted());
  assert.deepEqual(run.initial, original);
  assert.notEqual(run.values, values);
});

test('every event updates the highlight and the array consistently', () => {
  const values = shuffled(24, 4);
  const run = new Run('heap', values);
  let prev = values.slice();
  let swaps = 0;
  let marks = 0;
  let guard = 0;
  while (guard++ < 100000) {
    // the generator reports "done" on the call after its last event
    if (!run.step()) break;
    const [i, j] = run.hi;
    assert.ok(run.hi.length === 1 || run.hi.length === 2);
    assert.ok(i >= 0 && i < run.n && (j === undefined || (j >= 0 && j < run.n)));
    if (run.hiType === EV.SWAP) {
      swaps++;
      assert.equal(run.hi.length, 2);
      assert.equal(run.values[i], prev[j]);
      assert.equal(run.values[j], prev[i]);
    } else if (run.hiType === EV.SET) {
      assert.equal(run.hi.length, 1);
    } else if (run.hiType === EV.MARK) {
      marks++;
      assert.equal(run.doneMask[i], 1);
    } else if (run.hiType === EV.MARKRANGE) {
      marks++;
      assert.ok(run.doneMask.subarray(i, j + 1).every((x) => x === 1));
    }
    prev = run.values.slice();
  }
  assert.ok(run.finished);
  assert.equal(run.swaps, swaps);
  assert.ok(marks > 0);
  assert.ok(run.isSorted());
});

test('random algorithms use the provided generator', () => {
  const a = new Run('bogo', [3, 2, 1], mulberry32(5));
  const b = new Run('bogo', [3, 2, 1], mulberry32(5));
  a.advance(Infinity, 5000);
  b.advance(Infinity, 5000);
  assert.equal(a.ops, b.ops);
  assert.deepEqual(a.values, b.values);
  assert.equal(a.alg.id, 'bogo');
});

test('speedToOps maps the slider to operations per second', () => {
  assert.equal(speedToOps(0), 1);
  assert.equal(speedToOps(20), 10);
  assert.equal(speedToOps(40), 100);
  assert.equal(speedToOps(60), 1000);
  assert.equal(speedToOps(100), Infinity);
  assert.equal(speedToOps(140), Infinity);
  assert.equal(speedToOps(-10), 1);
  assert.equal(speedToOps('x'), 1);
  let last = 0;
  for (let s = 0; s < 100; s++) {
    const v = speedToOps(s);
    assert.ok(v > last);
    last = v;
  }
});

test('opsToSpeed is the inverse of speedToOps', () => {
  for (let s = 0; s <= 99; s++) assert.ok(Math.abs(opsToSpeed(speedToOps(s)) - s) < 1e-9, `slider ${s}`);
  assert.equal(opsToSpeed(Infinity), 100);
  assert.equal(opsToSpeed(1e9), 100, 'anything above 100 000 per second is the top of the slider');
  assert.equal(opsToSpeed(1), 0);
  assert.equal(opsToSpeed(0.2), 0);
  assert.equal(opsToSpeed(0), 0);
  assert.equal(opsToSpeed(-5), 0);
  assert.equal(opsToSpeed(NaN), 0);
  assert.equal(opsToSpeed(undefined), 0);
});

test('number formatters', () => {
  assert.equal(formatOps(1), '1');
  assert.equal(formatOps(1.5), '1.5');
  assert.equal(formatOps(150), '150');
  assert.equal(formatOps(1500), '1.5k');
  assert.equal(formatOps(15000), '15k');
  assert.equal(formatOps(1.5e6), '1.5M');
  assert.equal(formatOps(1.5e7), '15M');
  assert.equal(formatOps(Infinity), '∞');

  assert.equal(formatTime(0), '0.0 s');
  assert.equal(formatTime(12.34), '12.3 s');
  assert.equal(formatTime(65), '1:05');
  assert.equal(formatTime(600), '10:00');
  assert.equal(formatTime(3725), '1:02:05');
  assert.equal(formatTime(-5), '0.0 s');
  assert.equal(formatTime(NaN), '0.0 s');

  assert.equal(formatInt(0), '0');
  assert.equal(formatInt(999), '999');
  assert.equal(formatInt(1000), '1 000');
  assert.equal(formatInt(1234567), '1 234 567');
  assert.equal(formatInt(-1234), '-1 234');
});
