import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SAMPLE_KINDS,
  SAMPLE_LIMITS,
  SAMPLE_DB,
  SAMPLE_STORE,
  normalizeRecord,
  openSampleStore,
} from '../js/samples.js';

/**
 * A minimal IndexedDB stand-in: just the calls the store makes. Requests
 * succeed in a microtask, a transaction completes when none is left.
 */
function fakeIndexedDB({ failOpen = false, failTx = false } = {}) {
  const data = new Map();
  const db = {
    objectStoreNames: { contains: (name) => name === SAMPLE_STORE },
    createObjectStore: () => ({}),
    transaction(name, mode) {
      // the real API takes the store name and the mode
      assert.equal(name, SAMPLE_STORE);
      assert.ok(mode === 'readonly' || mode === 'readwrite');
      const tx = { oncomplete: null, onerror: null, onabort: null, error: null, aborted: false };
      let pending = 0;
      let finished = false;
      const complete = () => {
        if (finished) return;
        // checked a microtask later, so that a request made right after another
        // one has succeeded (as `await` allows) is counted as well
        queueMicrotask(() => {
          if (finished || pending > 0 || !tx.oncomplete) return;
          finished = true;
          tx.oncomplete({ target: tx });
        });
      };
      const makeRequest = (work) => {
        pending++;
        const req = { onsuccess: null, onerror: null, result: undefined };
        queueMicrotask(() => {
          pending--;
          if (failTx) {
            req.error = tx.error = new Error('transaction failed');
            if (req.onerror) req.onerror({ target: req });
            return;
          }
          try {
            req.result = work();
            if (req.onsuccess) req.onsuccess({ target: req });
          } catch (err) {
            req.error = err;
            if (req.onerror) req.onerror({ target: req });
          }
          complete();
        });
        return req;
      };
      tx.abort = () => {
        tx.aborted = true;
        finished = true;
      };
      tx.objectStore = (name) => {
        assert.equal(name, SAMPLE_STORE);
        return {
        getAllKeys: () => makeRequest(() => [...data.keys()]),
        getAll: () => makeRequest(() => [...data.values()]),
        put: (value, key) =>
          makeRequest(() => {
            data.set(key, value);
            return key;
          }),
        delete: (key) =>
          makeRequest(() => {
            data.delete(key);
          }),
        clear: () =>
          makeRequest(() => {
            data.clear();
          }),
        };
      };
      return tx;
    },
  };
  return {
    data,
    open(name, version) {
      const req = { onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null, result: db };
      queueMicrotask(() => {
        if (failOpen) {
          req.error = new Error('cannot open');
          if (req.onerror) req.onerror({ target: req });
          return;
        }
        assert.equal(name, SAMPLE_DB);
        assert.equal(version, 1);
        if (req.onupgradeneeded) req.onupgradeneeded({ target: req });
        if (req.onsuccess) req.onsuccess({ target: req });
      });
      return req;
    },
  };
}

const record = (kind, over = {}) => ({
  kind,
  name: `${kind}.wav`,
  type: 'audio/wav',
  size: 8,
  duration: 0.5,
  bytes: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer,
  follow: true,
  ...over,
});

test('the kinds of sound a file can be loaded for', () => {
  assert.deepEqual(SAMPLE_KINDS, ['compare', 'swap', 'set', 'read', 'mark', 'finish']);
  assert.ok(SAMPLE_LIMITS.maxBytes > 1024 * 1024);
  assert.ok(SAMPLE_LIMITS.opSeconds > 0 && SAMPLE_LIMITS.finishSeconds > SAMPLE_LIMITS.opSeconds);
});

test('normalizeRecord keeps what makes sense and drops the rest', () => {
  const ok = normalizeRecord('swap', record('swap'));
  assert.equal(ok.kind, 'swap');
  assert.equal(ok.name, 'swap.wav');
  assert.equal(ok.bytes.byteLength, 8);
  assert.equal(ok.follow, true);
  assert.equal(normalizeRecord('swap', record('swap', { follow: false })).follow, false);
  assert.equal(normalizeRecord('swap', { bytes: new Uint8Array([1, 2]) }).follow, true, 'follow defaults to on');
  assert.equal(normalizeRecord('swap', { bytes: new Uint8Array([1, 2]) }).size, 2, 'the size falls back to the bytes');
  assert.equal(normalizeRecord('swap', { bytes: new Uint8Array([1, 2]), duration: 'x' }).duration, 0);
  assert.equal(normalizeRecord('swap', { bytes: new Uint8Array([1, 2]), name: 42 }).name, '42');
  assert.equal(normalizeRecord('nope', record('swap')), null, 'an unknown kind');
  assert.equal(normalizeRecord('swap', null), null);
  assert.equal(normalizeRecord('swap', 'x'), null);
  assert.equal(normalizeRecord('swap', {}), null, 'no bytes');
  assert.equal(normalizeRecord('swap', { bytes: new ArrayBuffer(0) }), null, 'an empty file');
});

test('files are kept in IndexedDB between visits', async () => {
  const idb = fakeIndexedDB();
  const store = await openSampleStore(idb);
  assert.equal(store.persistent, true);
  assert.deepEqual(await store.list(), []);

  assert.deepEqual(await store.put('compare', record('compare')), normalizeRecord('compare', record('compare')));
  await store.put('finish', record('finish', { name: 'end.mp3', follow: false }));
  await store.put('nope', record('nope'));
  await store.put('swap', { name: 'broken' });
  const list = await store.list();
  assert.deepEqual(
    list.map((r) => r.kind),
    ['compare', 'finish'],
    'in the order of the kinds, without what is not a sound',
  );
  assert.equal(list[1].name, 'end.mp3');
  assert.equal(list[1].follow, false);
  assert.ok(list[1].bytes instanceof ArrayBuffer);

  // a second visit: a new store over the same database sees the files
  const again = await openSampleStore(idb);
  assert.deepEqual((await again.list()).map((r) => r.kind), ['compare', 'finish']);

  // a file of the same kind replaces the old one
  await again.put('compare', record('compare', { name: 'new.wav' }));
  assert.deepEqual(
    (await again.list()).map((r) => `${r.kind}:${r.name}`),
    ['compare:new.wav', 'finish:end.mp3'],
  );

  await again.remove('compare');
  assert.deepEqual((await again.list()).map((r) => r.kind), ['finish']);
  await again.clear();
  assert.deepEqual(await again.list(), []);
  assert.equal(idb.data.size, 0);
});

test('without a database the files live in memory only', async () => {
  for (const idb of [undefined, null, {}, { open: () => { throw new Error('blocked'); } }, fakeIndexedDB({ failOpen: true })]) {
    const store = await openSampleStore(idb);
    assert.equal(store.persistent, false);
    assert.deepEqual(await store.list(), []);
    await store.put('swap', record('swap'));
    await store.put('nope', record('nope'));
    await store.put('mark', {});
    const list = await store.list();
    assert.deepEqual(list.map((r) => r.kind), ['swap']);
    assert.notEqual(list[0], record('swap'), 'a copy is handed out');
    assert.equal((await store.put('mark', { bytes: new ArrayBuffer(0) })), null);
    await store.remove('swap');
    assert.deepEqual(await store.list(), []);
  }
});

test('a failing transaction rejects instead of hanging', async () => {
  const store = await openSampleStore(fakeIndexedDB({ failTx: true }));
  assert.equal(store.persistent, true);
  await assert.rejects(store.list(), /transaction failed/);
  await assert.rejects(store.put('swap', record('swap')), /transaction failed/);
});
