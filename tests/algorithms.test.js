import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALGORITHMS,
  ALG_BY_ID,
  EV,
  Tracked,
  ORDERS,
  makeValues,
  countOps,
  pack,
  evType,
  evI,
  evJ,
} from '../js/algorithms.js';

/** Small deterministic PRNG (mulberry32). */
function rng(seed) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let x = t;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

const isSorted = (v) => v.every((x, i) => i === 0 || v[i - 1] <= x);
const multiset = (v) => v.slice().sort((a, b) => a - b);

/** Run an algorithm to completion, checking every event. */
function run(alg, values, rnd = rng(1), maxOps = 30_000_000) {
  const a = new Tracked(values.slice());
  const it = alg.fn(a, rnd);
  const n = values.length;
  let ops = 0;
  let marks = 0;
  while (true) {
    const r = it.next();
    if (r.done) break;
    const e = r.value;
    assert.ok(Number.isInteger(e) && e >= 0, `${alg.id}: event must be a non-negative integer`);
    const type = evType(e);
    const i = evI(e);
    const j = evJ(e);
    assert.ok(type >= 0 && type <= EV.MARKRANGE, `${alg.id}: unknown event type ${type}`);
    assert.ok(i < n && j < n, `${alg.id}: event index out of range (${i}, ${j}) for n=${n}`);
    if (type === EV.MARK || type === EV.MARKRANGE) {
      marks++;
      if (type === EV.MARKRANGE) assert.ok(i <= j, `${alg.id}: bad mark range`);
      else assert.equal(j, 0, `${alg.id}: MARK must not carry a second index`);
      continue;
    }
    ops++;
    assert.ok(ops <= maxOps, `${alg.id}: did not finish within ${maxOps} operations (n=${n})`);
  }
  return { values: a.v, a, ops, marks };
}

/** Largest size each algorithm is tested on (keeps joke sorts quick). */
const TEST_LIMIT = {
  bogo: 6,
  keepbogo: 10,
  bogobogo: 5,
  bozo: 6,
  slow: 16,
  stooge: 24,
};

const SIZES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 13, 16, 17, 24, 31, 32, 33, 48, 64, 100];

test('event packing round-trips', () => {
  for (const [type, i, j] of [
    [EV.COMPARE, 0, 0],
    [EV.SWAP, 1, 1023],
    [EV.SET, 1023, 0],
    [EV.READ, 4095, 0],
    [EV.MARK, 5, 0],
    [EV.MARKRANGE, 0, 1023],
    [EV.COMPARE, 4095, 4095],
  ]) {
    const e = pack(type, i, j);
    assert.equal(evType(e), type);
    assert.equal(evI(e), i);
    assert.equal(evJ(e), j);
  }
});

test('registry is consistent', () => {
  const ids = new Set();
  for (const alg of ALGORITHMS) {
    assert.ok(!ids.has(alg.id), `duplicate id ${alg.id}`);
    ids.add(alg.id);
    assert.ok(alg.name.ru && alg.name.en, `${alg.id}: missing name`);
    assert.ok(alg.desc.ru && alg.desc.en, `${alg.id}: missing description`);
    assert.ok(alg.complexity, `${alg.id}: missing complexity`);
    assert.equal(typeof alg.fn, 'function');
  }
  assert.equal(ALG_BY_ID.quick.name.en, 'Quick');
});

for (const alg of ALGORITHMS) {
  const limit = TEST_LIMIT[alg.id] ?? Infinity;

  test(`${alg.id}: sorts every starting order`, () => {
    for (const n of SIZES) {
      if (n > limit) continue;
      for (const order of ORDERS) {
        const values = makeValues(n, order, rng(n * 31 + order.length));
        const { values: out, a } = run(alg, values, rng(n * 7 + 3));
        assert.ok(isSorted(out), `${alg.id}: not sorted (n=${n}, order=${order})`);
        assert.deepEqual(multiset(out), multiset(values), `${alg.id}: elements changed (n=${n}, order=${order})`);
        if (n >= 2) {
          assert.ok(a.comparisons + a.writes + a.reads > 0, `${alg.id}: no operations counted`);
        }
      }
    }
  });

  test(`${alg.id}: sorts random permutations`, () => {
    for (let n = 2; n <= Math.min(limit, 80); n++) {
      for (let seed = 1; seed <= 6; seed++) {
        const rnd = rng(seed * 1000 + n);
        const values = makeValues(n, 'shuffle', rnd);
        const { values: out } = run(alg, values, rng(seed + n * 13));
        assert.ok(isSorted(out), `${alg.id}: not sorted (n=${n}, seed=${seed})`);
        assert.deepEqual(multiset(out), multiset(values), `${alg.id}: elements changed (n=${n}, seed=${seed})`);
      }
    }
  });

  test(`${alg.id}: sorts every permutation of up to 7 elements`, () => {
    const maxN = Math.min(limit, 7);
    for (let n = 0; n <= maxN; n++) {
      const values = Array.from({ length: n }, (_, i) => i + 1);
      const permute = (k) => {
        if (k === n) {
          const { values: out } = run(alg, values, rng(n + k));
          assert.ok(isSorted(out), `${alg.id}: not sorted for [${values}]`);
          assert.deepEqual(multiset(out), multiset(values));
          return;
        }
        for (let i = k; i < n; i++) {
          [values[k], values[i]] = [values[i], values[k]];
          permute(k + 1);
          [values[k], values[i]] = [values[i], values[k]];
        }
      };
      permute(0);
    }
  });

  if (!alg.unique) {
    test(`${alg.id}: handles duplicates`, () => {
      const all = [
        [2, 1, 2, 1],
        [1, 1, 1, 1, 1],
        [3, 3, 2, 2, 1, 1],
        [5, 1, 5, 1, 5, 1, 5, 1, 5, 1, 5, 1],
        [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        [9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
        [4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
      ];
      // Randomised sorts would never finish on long inputs.
      const cases = alg.random ? all.filter((v) => v.length <= 5) : all;
      for (const values of cases) {
        const { values: out } = run(alg, values, rng(values.length + 5));
        assert.ok(isSorted(out), `${alg.id}: not sorted for [${values}]`);
        assert.deepEqual(multiset(out), multiset(values), `${alg.id}: elements changed for [${values}]`);
      }
    });
  }
}

test('network sorts handle every permutation of 8 elements', () => {
  const n = 8;
  const values = Array.from({ length: n }, (_, i) => i + 1);
  for (const id of ['bitonic', 'oddevenmerge']) {
    const alg = ALG_BY_ID[id];
    let count = 0;
    const permute = (k) => {
      if (k === n) {
        const { values: out } = run(alg, values);
        assert.ok(isSorted(out), `${id}: not sorted for [${values}]`);
        count++;
        return;
      }
      for (let i = k; i < n; i++) {
        [values[k], values[i]] = [values[i], values[k]];
        permute(k + 1);
        [values[k], values[i]] = [values[i], values[k]];
      }
    };
    permute(0);
    assert.equal(count, 40320);
  }
});

test('non-comparison sorts never compare', () => {
  for (const id of ['radix', 'counting', 'bucket', 'gravity', 'americanflag', 'sleep', 'pigeonhole', 'msdradix']) {
    const values = makeValues(50, 'shuffle', rng(42));
    const { a } = run(ALG_BY_ID[id], values);
    assert.equal(a.comparisons, 0, `${id} should not compare`);
    assert.ok(a.writes >= 50, `${id} should write the result`);
  }
});

test('comparison sorts never write on sorted input when they detect it', () => {
  const values = makeValues(40, 'sorted');
  for (const id of ['insertion', 'selection', 'bubble', 'cocktail', 'binaryinsertion', 'ciura', 'pratt', 'bingo', 'natural', 'shear']) {
    const { a } = run(ALG_BY_ID[id], values);
    assert.equal(a.writes, 0, `${id} should not write on sorted input`);
  }
});

test('deterministic algorithms are repeatable', () => {
  const values = makeValues(64, 'shuffle', rng(7));
  for (const alg of ALGORITHMS.filter((x) => !x.random)) {
    const one = run(alg, values);
    const two = run(alg, values);
    assert.equal(one.ops, two.ops, `${alg.id}: operation count differs between runs`);
    assert.equal(one.a.comparisons, two.a.comparisons);
  }
});

test('quick sort handles large arrays', () => {
  const values = makeValues(1024, 'shuffle', rng(11));
  const { values: out } = run(ALG_BY_ID.quick, values);
  assert.ok(isSorted(out));
  assert.deepEqual(multiset(out), multiset(values));
});

test('makeValues returns permutations', () => {
  for (const order of ORDERS) {
    for (const n of [0, 1, 2, 5, 17, 64, 129]) {
      const values = makeValues(n, order, rng(n + 1));
      assert.equal(values.length, n);
      assert.deepEqual(multiset(values), Array.from({ length: n }, (_, i) => i + 1), `${order} n=${n}`);
    }
  }
  assert.deepEqual(makeValues(5, 'sorted'), [1, 2, 3, 4, 5]);
  assert.deepEqual(makeValues(5, 'reversed'), [5, 4, 3, 2, 1]);
  assert.deepEqual(makeValues(5, 'mountain'), [1, 3, 5, 4, 2]);
  assert.deepEqual(makeValues(5, 'valley'), [4, 2, 1, 3, 5]);
  assert.deepEqual(makeValues(3, 'unknown-order'), [1, 2, 3]);
});

test('countOps matches a real run', () => {
  const values = makeValues(60, 'shuffle', rng(3));
  for (const alg of ALGORITHMS.filter((x) => !x.random)) {
    const counted = countOps(alg.fn, values);
    const { ops, a } = run(alg, values);
    assert.ok(counted.done, `${alg.id}: dry run did not finish`);
    assert.equal(counted.ops, ops, `${alg.id}: op count mismatch`);
    assert.equal(counted.comparisons, a.comparisons);
    assert.equal(counted.writes, a.writes);
  }
  const capped = countOps(ALG_BY_ID.bogo.fn, makeValues(9, 'shuffle', rng(1)), 1000);
  assert.equal(capped.done, false);
  assert.equal(capped.ops, 1000);
});
