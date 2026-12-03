/**
 * Audio files of your own: which kinds of sound they can stand in for, how
 * big they may be, and where they are kept between visits.
 *
 * The files never leave the device. They are stored in IndexedDB (a browser
 * database that can hold tens of megabytes); where the browser gives no
 * database — a private window, a page opened from a file — they are simply
 * kept in memory until the tab is closed.
 *
 * @module samples
 */

/** What a file can be loaded for: every kind of operation, and the finish. */
export const SAMPLE_KINDS = Object.freeze(['compare', 'swap', 'set', 'read', 'mark', 'finish']);

/** Limits on an uploaded file. */
export const SAMPLE_LIMITS = Object.freeze({
  /** Largest file that is accepted, in bytes. */
  maxBytes: 15 * 1024 * 1024,
  /** An operation sound is cut after this many seconds… */
  opSeconds: 1.5,
  /** …and the sound of the finish after these. */
  finishSeconds: 12,
});

export const SAMPLE_DB = 'sortingame-audio';
export const SAMPLE_STORE = 'samples';

/**
 * @typedef {Object} SampleRecord
 * @property {string} kind   one of `SAMPLE_KINDS`
 * @property {string} name   file name, as the visitor sees it
 * @property {string} type   MIME type the browser reported
 * @property {number} size   size of the file in bytes
 * @property {number} duration  length in seconds (0 until it has been decoded)
 * @property {ArrayBuffer} bytes  the file itself
 * @property {boolean} follow  whether the pitch follows the value of the element
 */

const request = (r) =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error || new Error('database request failed'));
  });

function openDb(idb) {
  return new Promise((resolve, reject) => {
    let req;
    try {
      req = idb.open(SAMPLE_DB, 1);
    } catch (err) {
      reject(err);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SAMPLE_STORE)) db.createObjectStore(SAMPLE_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('database could not be opened'));
    req.onblocked = () => reject(new Error('database is blocked'));
  });
}

/** A complete record from whatever was read from the database (or `null` when it makes no sense). */
export function normalizeRecord(kind, raw) {
  if (!SAMPLE_KINDS.includes(kind) || !raw || typeof raw !== 'object') return null;
  const bytes = raw.bytes instanceof ArrayBuffer ? raw.bytes : ArrayBuffer.isView(raw.bytes) ? raw.bytes.buffer : null;
  if (!bytes || !bytes.byteLength) return null;
  const duration = Number(raw.duration);
  return {
    kind,
    name: String(raw.name || '').slice(0, 160),
    type: String(raw.type || ''),
    size: Number(raw.size) > 0 ? Math.floor(Number(raw.size)) : bytes.byteLength,
    duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
    bytes,
    follow: raw.follow !== false,
  };
}

/** A store that keeps everything in memory only. */
function memoryStore() {
  const data = new Map();
  return {
    persistent: false,
    async list() {
      return SAMPLE_KINDS.map((kind) => data.get(kind)).filter(Boolean).map((rec) => ({ ...rec }));
    },
    async put(kind, record) {
      const rec = normalizeRecord(kind, record);
      if (rec) data.set(kind, rec);
      return rec;
    },
    async remove(kind) {
      data.delete(kind);
    },
    async clear() {
      data.clear();
    },
  };
}

/** A store backed by IndexedDB. */
function idbStore(db) {
  /**
   * Run `work` in a transaction. A read is done as soon as its requests have
   * answered; a write only once the transaction has been committed.
   */
  const run = (mode, work) =>
    new Promise((resolve, reject) => {
      let tx;
      try {
        tx = db.transaction(SAMPLE_STORE, mode);
      } catch (err) {
        reject(err);
        return;
      }
      const fail = (err) => reject(err || tx.error || new Error('database transaction failed'));
      const committed = new Promise((resolveTx, rejectTx) => {
        tx.oncomplete = () => resolveTx();
        tx.onerror = () => rejectTx(tx.error || new Error('database transaction failed'));
        tx.onabort = () => rejectTx(tx.error || new Error('database transaction aborted'));
      });
      let workDone;
      try {
        workDone = Promise.resolve(work(tx.objectStore(SAMPLE_STORE)));
      } catch (err) {
        fail(err);
        return;
      }
      // a request that failed leaves nothing half-written behind
      workDone.catch(() => {
        try {
          tx.abort();
        } catch {
          /* already finished */
        }
      });
      Promise.all([workDone, mode === 'readonly' ? null : committed]).then(([value]) => resolve(value), fail);
    });
  return {
    persistent: true,
    async list() {
      const rows = await run('readonly', async (store) => {
        const keys = await request(store.getAllKeys());
        const values = await request(store.getAll());
        return keys.map((key, i) => [key, values[i]]);
      });
      return rows.map(([key, raw]) => normalizeRecord(key, raw)).filter(Boolean);
    },
    async put(kind, record) {
      const rec = normalizeRecord(kind, record);
      if (!rec) return null;
      await run('readwrite', (store) => request(store.put(rec, kind)));
      return rec;
    },
    async remove(kind) {
      await run('readwrite', (store) => request(store.delete(kind)));
    },
    async clear() {
      await run('readwrite', (store) => request(store.clear()));
    },
  };
}

/**
 * Open the store of the uploaded files. It never throws: without IndexedDB
 * (or when the database cannot be opened) the files live in memory only.
 *
 * @param {IDBFactory|undefined} [idb] the database factory (for tests)
 * @returns {Promise<{persistent: boolean, list: () => Promise<SampleRecord[]>, put: (kind: string, record: object) => Promise<SampleRecord|null>, remove: (kind: string) => Promise<void>, clear: () => Promise<void>}>}
 */
export async function openSampleStore(idb = globalThis.indexedDB) {
  if (!idb || typeof idb.open !== 'function') return memoryStore();
  try {
    return idbStore(await openDb(idb));
  } catch {
    return memoryStore();
  }
}

/** The store as the app gets it: the database when it works, memory when it does not. */
let fallback = null;
export function getSampleStore() {
  if (fallback) return fallback;
  fallback = { promise: openSampleStore() };
  fallback.promise.then((store) => {
    fallback.store = store;
  });
  return fallback;
}
