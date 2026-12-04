/**
 * Sorting algorithms as generators.
 *
 * Every algorithm is a generator that receives a `Tracked` array and yields one
 * packed event per operation, so the engine can play it back at any speed,
 * count operations and sonify them.
 *
 * Events are packed into a single number:
 *   bits 0..2   type
 *   bits 3..14  first index  (i)
 *   bits 15..26 second index (j)
 *
 * @module algorithms
 */

export const EV = Object.freeze({
  COMPARE: 0, // compared elements i and j
  SWAP: 1, // swapped elements i and j
  SET: 2, // wrote a value into index i
  READ: 3, // read index i (used by non-comparison sorts)
  MARK: 4, // element i reached its final position
  MARKRANGE: 5, // elements i..j reached their final positions
});

const IDX_BITS = 12;
const IDX_MASK = (1 << IDX_BITS) - 1;

/** Pack an event into one number (fits in 27 bits, so bit ops stay exact). */
export function pack(type, i, j = 0) {
  return type | (i << 3) | (j << (3 + IDX_BITS));
}
export const evType = (e) => e & 7;
export const evI = (e) => (e >> 3) & IDX_MASK;
export const evJ = (e) => e >> (3 + IDX_BITS);

/** Largest array size the event encoding supports. */
export const MAX_SIZE = IDX_MASK;

/**
 * Array wrapper that counts operations and yields events.
 * Silent helpers (`get`, `compare` with explicit values) never yield.
 */
export class Tracked {
  /** @param {number[]} values */
  constructor(values) {
    this.v = values;
    this.n = values.length;
    this.comparisons = 0;
    this.writes = 0;
    this.reads = 0;
  }

  get length() {
    return this.n;
  }

  /** Silent read (counts as an access, no event). */
  get(i) {
    this.reads++;
    return this.v[i];
  }

  /** Highlighted read, returns the value. */
  *read(i) {
    this.reads++;
    yield pack(EV.READ, i);
    return this.v[i];
  }

  /**
   * Compare two indices. `vi`/`vj` allow comparing values that are not
   * literally stored at those positions (tournament trees etc.).
   */
  *compare(i, j, vi = this.v[i], vj = this.v[j]) {
    this.comparisons++;
    this.reads += 2;
    yield pack(EV.COMPARE, i, j);
    return vi - vj;
  }

  *lt(i, j) {
    return (yield* this.compare(i, j)) < 0;
  }
  *le(i, j) {
    return (yield* this.compare(i, j)) <= 0;
  }
  *gt(i, j) {
    return (yield* this.compare(i, j)) > 0;
  }
  *ge(i, j) {
    return (yield* this.compare(i, j)) >= 0;
  }

  /** a[i] < x, where x is a literal value (pivot). */
  *ltv(i, x) {
    return (yield* this.compare(i, i, this.v[i], x)) < 0;
  }
  /** a[i] > x, where x is a literal value (pivot). */
  *gtv(i, x) {
    return (yield* this.compare(i, i, this.v[i], x)) > 0;
  }

  *swap(i, j) {
    this.reads += 2;
    this.writes += 2;
    const t = this.v[i];
    this.v[i] = this.v[j];
    this.v[j] = t;
    yield pack(EV.SWAP, i, j);
  }

  *set(i, x) {
    this.writes++;
    this.v[i] = x;
    yield pack(EV.SET, i);
  }

  *mark(i) {
    yield pack(EV.MARK, i);
  }

  *markRange(lo, hi) {
    yield pack(EV.MARKRANGE, lo, hi);
  }
}

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

/** In-place Fisher–Yates shuffle of a[lo..hi]. */
function* shuffleRange(a, lo, hi, rnd = Math.random) {
  for (let i = hi; i > lo; i--) {
    const j = lo + Math.floor(rnd() * (i - lo + 1));
    if (j !== i) yield* a.swap(i, j);
  }
}

/** Yields true once the array is sorted. */
function* isSorted(a) {
  for (let i = 0; i < a.n - 1; i++) {
    if (yield* a.gt(i, i + 1)) return false;
  }
  return true;
}

function* insertionRange(a, lo, hi) {
  for (let i = lo + 1; i <= hi; i++) {
    let j = i;
    while (j > lo && (yield* a.gt(j - 1, j))) {
      yield* a.swap(j - 1, j);
      j--;
    }
  }
}

function* binaryInsertionRange(a, lo, hi) {
  for (let i = lo + 1; i <= hi; i++) {
    let l = lo;
    let r = i;
    while (l < r) {
      const m = (l + r) >> 1;
      if (yield* a.gt(m, i)) r = m;
      else l = m + 1;
    }
    for (let k = i; k > l; k--) yield* a.swap(k - 1, k);
  }
}

/** Merge a[lo..mid] and a[mid+1..hi]. */
function* mergeAdjacent(a, lo, mid, hi) {
  if (lo >= hi) return;
  const buf = a.v.slice(lo, hi + 1);
  a.reads += hi - lo + 1;
  let i = lo;
  let j = mid + 1;
  let k = lo;
  while (i <= mid && j <= hi) {
    // The main array is being overwritten, so compare the buffered values.
    if ((yield* a.compare(i, j, buf[i - lo], buf[j - lo])) <= 0) {
      yield* a.set(k++, buf[i++ - lo]);
    } else {
      yield* a.set(k++, buf[j++ - lo]);
    }
  }
  while (i <= mid) yield* a.set(k++, buf[i++ - lo]);
  while (j <= hi) yield* a.set(k++, buf[j++ - lo]);
}

/** Sift the element at `root` down in the heap a[base..end] (max-heap). */
function* siftDown(a, base, root, end) {
  while (true) {
    let child = base + 2 * (root - base) + 1;
    if (child > end) break;
    if (child + 1 <= end && (yield* a.lt(child, child + 1))) child++;
    if (yield* a.lt(root, child)) yield* a.swap(root, child);
    else break;
    root = child;
  }
}

/** Heapsort a[lo..hi] in place. */
function* heapRange(a, lo, hi, mark = false) {
  const len = hi - lo + 1;
  for (let i = (len >> 1) - 1; i >= 0; i--) yield* siftDown(a, lo, lo + i, hi);
  for (let end = hi; end > lo; end--) {
    yield* a.swap(lo, end);
    if (mark) yield* a.mark(end);
    yield* siftDown(a, lo, lo, end - 1);
  }
  if (mark) yield* a.mark(lo);
}

/**
 * Hoare partition of a[lo..hi] with a median-of-three pivot moved to `lo`.
 * Returns j such that a[lo..j] and a[j+1..hi] are the two partitions.
 */
function* hoare(a, lo, hi) {
  const mid = (lo + hi) >> 1;
  if (yield* a.gt(lo, mid)) yield* a.swap(lo, mid);
  if (yield* a.gt(mid, hi)) {
    yield* a.swap(mid, hi);
    if (yield* a.gt(lo, mid)) yield* a.swap(lo, mid);
  }
  const pivot = a.get(lo);
  let i = lo - 1;
  let j = hi + 1;
  while (true) {
    do i++;
    while (yield* a.ltv(i, pivot));
    do j--;
    while (yield* a.gtv(j, pivot));
    if (i >= j) return j;
    yield* a.swap(i, j);
  }
}

function* flip(a, k) {
  for (let i = 0, j = k; i < j; i++, j--) yield* a.swap(i, j);
}

/* ------------------------------------------------------------------ */
/* Fast                                                                */
/* ------------------------------------------------------------------ */

function* quick(a) {
  const n = a.n;
  if (n < 2) return;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [lo, hi] = stack.pop();
    if (lo > hi) continue;
    if (lo === hi) {
      yield* a.mark(lo);
      continue;
    }
    const p = yield* hoare(a, lo, hi);
    // Push the larger part first so the smaller one is handled next (shallow stack).
    if (p - lo > hi - (p + 1)) {
      stack.push([lo, p], [p + 1, hi]);
    } else {
      stack.push([p + 1, hi], [lo, p]);
    }
  }
}

function* mergeSortRec(a, buf, lo, hi) {
  if (lo >= hi) return;
  const mid = (lo + hi) >> 1;
  yield* mergeSortRec(a, buf, lo, mid);
  yield* mergeSortRec(a, buf, mid + 1, hi);
  for (let i = lo; i <= hi; i++) buf[i] = a.get(i);
  let i = lo;
  let j = mid + 1;
  let k = lo;
  while (i <= mid && j <= hi) {
    if ((yield* a.compare(i, j, buf[i], buf[j])) <= 0) yield* a.set(k++, buf[i++]);
    else yield* a.set(k++, buf[j++]);
  }
  while (i <= mid) yield* a.set(k++, buf[i++]);
  while (j <= hi) yield* a.set(k++, buf[j++]);
}

function* merge(a) {
  const n = a.n;
  if (n < 2) return;
  yield* mergeSortRec(a, new Array(n), 0, n - 1);
}

function* heap(a) {
  const n = a.n;
  if (n < 2) return;
  yield* heapRange(a, 0, n - 1, true);
}

function* intro(a) {
  const n = a.n;
  if (n < 2) return;
  const maxDepth = 2 * Math.floor(Math.log2(n));
  // Stack entries are pushed as (hi, lo, depth) and popped in reverse order.
  const stack = [n - 1, 0, maxDepth];
  while (stack.length) {
    let depth = stack.pop();
    let lo = stack.pop();
    let hi = stack.pop();
    while (hi - lo + 1 > 16) {
      if (depth === 0) {
        yield* heapRange(a, lo, hi);
        lo = hi + 1;
        break;
      }
      depth--;
      const p = yield* hoare(a, lo, hi);
      if (p - lo < hi - (p + 1)) {
        stack.push(hi, p + 1, depth);
        hi = p;
      } else {
        stack.push(p, lo, depth);
        lo = p + 1;
      }
    }
    if (lo <= hi) yield* insertionRange(a, lo, hi);
  }
  // Everything is sorted by now except tiny disorder between partitions.
  yield* insertionRange(a, 0, n - 1);
}

function* tournament(a) {
  const n = a.n;
  if (n < 2) return;
  const vals = a.v.slice();
  a.reads += n;
  const tree = new Int32Array(2 * n);
  for (let i = 0; i < n; i++) tree[n + i] = i;
  for (let i = n - 1; i > 0; i--) {
    const l = tree[2 * i];
    const r = tree[2 * i + 1];
    tree[i] = (yield* a.compare(l, r, vals[l], vals[r])) <= 0 ? l : r;
  }
  const out = new Array(n);
  for (let k = 0; k < n; k++) {
    const w = tree[1];
    out[k] = vals[w];
    vals[w] = Infinity;
    for (let i = (n + w) >> 1; i >= 1; i >>= 1) {
      const l = tree[2 * i];
      const r = tree[2 * i + 1];
      tree[i] = (yield* a.compare(l, r, vals[l], vals[r])) <= 0 ? l : r;
    }
  }
  for (let k = 0; k < n; k++) yield* a.set(k, out[k]);
}

function* patience(a) {
  const n = a.n;
  if (n < 2) return;
  let piles = [];
  for (let i = 0; i < n; i++) {
    const v = yield* a.read(i);
    let lo = 0;
    let hi = piles.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const top = piles[mid][piles[mid].length - 1];
      if (top < v) lo = mid + 1;
      else hi = mid;
    }
    if (lo === piles.length) piles.push([v]);
    else piles[lo].push(v);
  }
  // Each pile is non-increasing from bottom to top: flip it to get a sorted run.
  for (const pile of piles) pile.reverse();
  while (piles.length > 1) {
    const next = [];
    for (let i = 0; i < piles.length; i += 2) {
      if (i + 1 === piles.length) {
        next.push(piles[i]);
        break;
      }
      const x = piles[i];
      const y = piles[i + 1];
      const m = [];
      let p = 0;
      let q = 0;
      while (p < x.length && q < y.length) m.push(x[p] <= y[q] ? x[p++] : y[q++]);
      while (p < x.length) m.push(x[p++]);
      while (q < y.length) m.push(y[q++]);
      next.push(m);
    }
    piles = next;
  }
  const out = piles[0];
  for (let k = 0; k < n; k++) yield* a.set(k, out[k]);
}

function* tree(a) {
  const n = a.n;
  if (n < 2) return;
  const left = new Int32Array(n).fill(-1);
  const right = new Int32Array(n).fill(-1);
  const val = new Float64Array(n);
  const src = new Int32Array(n);
  val[0] = a.get(0);
  src[0] = 0;
  for (let i = 1; i < n; i++) {
    const v = a.get(i);
    let node = 0;
    while (true) {
      const goRight = (yield* a.compare(src[node], i, val[node], v)) <= 0;
      const next = goRight ? right[node] : left[node];
      if (next === -1) {
        val[i] = v;
        src[i] = i;
        if (goRight) right[node] = i;
        else left[node] = i;
        break;
      }
      node = next;
    }
  }
  const out = new Array(n);
  let k = 0;
  const stack = [];
  let cur = 0;
  while (cur !== -1 || stack.length) {
    while (cur !== -1) {
      stack.push(cur);
      cur = left[cur];
    }
    cur = stack.pop();
    out[k++] = val[cur];
    cur = right[cur];
  }
  for (let i = 0; i < n; i++) yield* a.set(i, out[i]);
}

function* flash(a) {
  const n = a.n;
  if (n < 2) return;
  let min = a.get(0);
  let max = a.get(0);
  let maxIdx = 0;
  for (let i = 1; i < n; i++) {
    const v = yield* a.read(i);
    if (v < min) min = v;
    if (v > max) {
      max = v;
      maxIdx = i;
    }
  }
  if (min === max) return;
  const m = Math.max(2, Math.floor(0.45 * n));
  const l = new Int32Array(m);
  const c1 = (m - 1) / (max - min);
  for (let i = 0; i < n; i++) l[Math.floor(c1 * ((yield* a.read(i)) - min))]++;
  for (let k = 1; k < m; k++) l[k] += l[k - 1];
  yield* a.swap(0, maxIdx);
  let nmove = 0;
  let j = 0;
  let k = m - 1;
  while (nmove < n - 1) {
    while (j > l[k] - 1) {
      k--;
      j++;
      if (k < 0) break;
    }
    if (k < 0) break;
    let flashVal = a.get(j);
    while (j !== l[k]) {
      k = Math.floor(c1 * (flashVal - min));
      const hold = a.get(l[k] - 1);
      yield* a.set(l[k] - 1, flashVal);
      l[k]--;
      flashVal = hold;
      nmove++;
    }
    j++;
  }
  yield* insertionRange(a, 0, n - 1);
}

/* ------------------------------------------------------------------ */
/* Gap-based and network sorts                                         */
/* ------------------------------------------------------------------ */

function* shell(a) {
  const n = a.n;
  for (let gap = n >> 1; gap > 0; gap >>= 1) {
    for (let i = gap; i < n; i++) {
      let j = i;
      while (j >= gap && (yield* a.gt(j - gap, j))) {
        yield* a.swap(j - gap, j);
        j -= gap;
      }
    }
  }
}

function* comb(a) {
  const n = a.n;
  if (n < 2) return;
  let gap = n;
  let swapped = true;
  while (gap > 1 || swapped) {
    gap = Math.max(1, Math.floor(gap / 1.3));
    swapped = false;
    for (let i = 0; i + gap < n; i++) {
      if (yield* a.gt(i, i + gap)) {
        yield* a.swap(i, i + gap);
        swapped = true;
      }
    }
  }
}

/**
 * Bitonic merge of `len` elements starting at `lo` with the given stride,
 * generalised to any length: the even and odd positions are merged separately,
 * then neighbouring pairs are compared. For odd lengths every neighbouring
 * pair is compared, for even ones every other pair (the classic network).
 */
function* bitonicMerge(a, lo, len, stride, dir) {
  if (len <= 1) return;
  if (len === 2) {
    if (dir ? yield* a.gt(lo, lo + stride) : yield* a.lt(lo, lo + stride)) {
      yield* a.swap(lo, lo + stride);
    }
    return;
  }
  yield* bitonicMerge(a, lo, (len + 1) >> 1, stride * 2, dir);
  yield* bitonicMerge(a, lo + stride, len >> 1, stride * 2, dir);
  const end = lo + len * stride;
  const step = len & 1 ? stride : stride * 2;
  for (let i = lo; i + stride < end; i += step) {
    if (dir ? yield* a.gt(i, i + stride) : yield* a.lt(i, i + stride)) {
      yield* a.swap(i, i + stride);
    }
  }
}

function* bitonicRec(a, lo, len, dir) {
  if (len <= 1) return;
  const m = (len + 1) >> 1;
  yield* bitonicRec(a, lo, m, true);
  yield* bitonicRec(a, lo + m, len - m, false);
  yield* bitonicMerge(a, lo, len, 1, dir);
}

function* bitonic(a) {
  yield* bitonicRec(a, 0, a.n, true);
}

/**
 * Odd-even merge of two sorted sequences that occupy `len` positions starting
 * at `lo` with the given stride: the first `f` positions and the remaining
 * `len - f` positions.
 *
 * Unless the sequences are already `paired` (first[k] <= second[k] for every
 * shared k), element k of the first is compared with element k of the second;
 * afterwards both positional halves are sorted and paired. The even and odd
 * positions are then merged separately — the even ones are always paired, the
 * odd ones only when `f` is even — and the remaining disorder is fixed by
 * comparing (1,2), (3,4), ... or, when `f` is odd, (0,1), (2,3), ...
 *
 * This is Batcher's odd-even merge generalised to any length; for powers of
 * two it produces the classic 3-, 9-, 25-comparator merge networks.
 */
function* oddEvenMergeRec(a, lo, len, stride, f, paired) {
  if (len < 2 || f === 0 || f === len) return;
  if (!paired) {
    const shared = Math.min(f, len - f);
    for (let k = 0; k < shared; k++) {
      const i = lo + k * stride;
      const j = lo + (f + k) * stride;
      if (yield* a.gt(i, j)) yield* a.swap(i, j);
    }
  }
  if (len === 2) return;
  yield* oddEvenMergeRec(a, lo, (len + 1) >> 1, stride * 2, (f + 1) >> 1, true);
  yield* oddEvenMergeRec(a, lo + stride, len >> 1, stride * 2, f >> 1, (f & 1) === 0);
  const end = lo + len * stride;
  const first = f & 1 ? lo : lo + stride;
  for (let i = first; i + stride < end; i += stride * 2) {
    if (yield* a.gt(i, i + stride)) yield* a.swap(i, i + stride);
  }
}

/** Batcher's odd-even mergesort: both halves are sorted upwards, then merged. */
function* oddEvenMergeSortRec(a, lo, len) {
  if (len <= 1) return;
  const f = (len + 1) >> 1;
  yield* oddEvenMergeSortRec(a, lo, f);
  yield* oddEvenMergeSortRec(a, lo + f, len - f);
  yield* oddEvenMergeRec(a, lo, len, 1, f, false);
}

function* oddEvenMerge(a) {
  yield* oddEvenMergeSortRec(a, 0, a.n);
}

/* ------------------------------------------------------------------ */
/* Slow and simple                                                     */
/* ------------------------------------------------------------------ */

function* insertion(a) {
  yield* insertionRange(a, 0, a.n - 1);
}

function* selection(a) {
  const n = a.n;
  for (let i = 0; i < n - 1; i++) {
    let m = i;
    for (let j = i + 1; j < n; j++) {
      if (yield* a.lt(j, m)) m = j;
    }
    if (m !== i) yield* a.swap(i, m);
    yield* a.mark(i);
  }
  if (n > 0) yield* a.mark(n - 1);
}

function* bubble(a) {
  const n = a.n;
  for (let i = n - 1; i > 0; i--) {
    let swapped = false;
    for (let j = 0; j < i; j++) {
      if (yield* a.gt(j, j + 1)) {
        yield* a.swap(j, j + 1);
        swapped = true;
      }
    }
    yield* a.mark(i);
    if (!swapped) {
      yield* a.markRange(0, i - 1);
      break;
    }
  }
  if (n > 0) yield* a.mark(0);
}

function* cocktail(a) {
  const n = a.n;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    let swapped = false;
    for (let j = lo; j < hi; j++) {
      if (yield* a.gt(j, j + 1)) {
        yield* a.swap(j, j + 1);
        swapped = true;
      }
    }
    yield* a.mark(hi);
    hi--;
    if (!swapped) break;
    swapped = false;
    for (let j = hi; j > lo; j--) {
      if (yield* a.gt(j - 1, j)) {
        yield* a.swap(j - 1, j);
        swapped = true;
      }
    }
    yield* a.mark(lo);
    lo++;
    if (!swapped) break;
  }
  if (n > 0 && lo <= hi) yield* a.markRange(lo, hi);
}

function* gnome(a) {
  const n = a.n;
  let i = 1;
  while (i < n) {
    if (i === 0 || !(yield* a.gt(i - 1, i))) i++;
    else {
      yield* a.swap(i - 1, i);
      i--;
    }
  }
}

function* oddEven(a) {
  const n = a.n;
  let sorted = false;
  while (!sorted) {
    sorted = true;
    for (let i = 1; i < n - 1; i += 2) {
      if (yield* a.gt(i, i + 1)) {
        yield* a.swap(i, i + 1);
        sorted = false;
      }
    }
    for (let i = 0; i < n - 1; i += 2) {
      if (yield* a.gt(i, i + 1)) {
        yield* a.swap(i, i + 1);
        sorted = false;
      }
    }
  }
}

function* cycle(a) {
  const n = a.n;
  for (let start = 0; start < n - 1; start++) {
    let item = a.get(start);
    let pos = start;
    for (let i = start + 1; i < n; i++) {
      if (yield* a.ltv(i, item)) pos++;
    }
    if (pos === start) {
      yield* a.mark(start);
      continue;
    }
    while (pos !== start) {
      while (pos < n && item === a.get(pos)) pos++;
      if (pos >= n) break;
      const tmp = a.get(pos);
      yield* a.set(pos, item);
      item = tmp;
      pos = start;
      for (let i = start + 1; i < n; i++) {
        if (yield* a.ltv(i, item)) pos++;
      }
    }
    if (pos === start) yield* a.set(start, item);
    yield* a.mark(start);
  }
  if (n > 0) yield* a.mark(n - 1);
}

function* pancake(a) {
  const n = a.n;
  for (let size = n; size > 1; size--) {
    let m = 0;
    for (let i = 1; i < size; i++) {
      if (yield* a.gt(i, m)) m = i;
    }
    if (m !== size - 1) {
      yield* flip(a, m);
      yield* flip(a, size - 1);
    }
    yield* a.mark(size - 1);
  }
  if (n > 0) yield* a.mark(0);
}

function* exchange(a) {
  const n = a.n;
  for (let i = 0; i < n - 1; i++) {
    for (let j = i + 1; j < n; j++) {
      if (yield* a.gt(i, j)) yield* a.swap(i, j);
    }
    yield* a.mark(i);
  }
  if (n > 0) yield* a.mark(n - 1);
}

function* doubleSelection(a) {
  const n = a.n;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    let min = lo;
    let max = lo;
    for (let i = lo + 1; i <= hi; i++) {
      if (yield* a.lt(i, min)) min = i;
      if (yield* a.gt(i, max)) max = i;
    }
    if (min !== lo) yield* a.swap(lo, min);
    if (max === lo) max = min;
    if (max !== hi) yield* a.swap(hi, max);
    yield* a.mark(lo);
    yield* a.mark(hi);
    lo++;
    hi--;
  }
  if (lo === hi) yield* a.mark(lo);
}

function* strand(a) {
  const n = a.n;
  if (n < 2) return;
  const used = new Uint8Array(n);
  let out = [];
  let remaining = n;
  while (remaining > 0) {
    const strandRun = [];
    let last = -Infinity;
    for (let i = 0; i < n; i++) {
      if (used[i]) continue;
      const v = yield* a.read(i);
      if (v >= last) {
        strandRun.push(v);
        used[i] = 1;
        last = v;
        remaining--;
      }
    }
    const merged = [];
    let i = 0;
    let j = 0;
    while (i < out.length && j < strandRun.length) {
      merged.push(strandRun[j] < out[i] ? strandRun[j++] : out[i++]);
    }
    while (i < out.length) merged.push(out[i++]);
    while (j < strandRun.length) merged.push(strandRun[j++]);
    out = merged;
  }
  for (let k = 0; k < n; k++) yield* a.set(k, out[k]);
}

/* ------------------------------------------------------------------ */
/* Non-comparison sorts                                                */
/* ------------------------------------------------------------------ */

function* radix(a) {
  const n = a.n;
  if (n < 2) return;
  let max = 0;
  for (let i = 0; i < n; i++) {
    const v = yield* a.read(i);
    if (v > max) max = v;
  }
  const out = new Array(n);
  for (let exp = 1; Math.floor(max / exp) > 0; exp *= 10) {
    const count = new Int32Array(10);
    for (let i = 0; i < n; i++) count[Math.floor((yield* a.read(i)) / exp) % 10]++;
    for (let d = 1; d < 10; d++) count[d] += count[d - 1];
    for (let i = n - 1; i >= 0; i--) {
      const v = yield* a.read(i);
      out[--count[Math.floor(v / exp) % 10]] = v;
    }
    for (let i = 0; i < n; i++) yield* a.set(i, out[i]);
  }
}

function* counting(a) {
  const n = a.n;
  if (n === 0) return;
  let max = 0;
  for (let i = 0; i < n; i++) {
    const v = yield* a.read(i);
    if (v > max) max = v;
  }
  const count = new Int32Array(max + 1);
  for (let i = 0; i < n; i++) count[yield* a.read(i)]++;
  let k = 0;
  for (let v = 0; v <= max; v++) {
    while (count[v]-- > 0) yield* a.set(k++, v);
  }
}

function* bucket(a) {
  const n = a.n;
  if (n < 2) return;
  let max = 0;
  for (let i = 0; i < n; i++) {
    const v = yield* a.read(i);
    if (v > max) max = v;
  }
  const b = Math.max(1, Math.floor(Math.sqrt(n)));
  const buckets = Array.from({ length: b }, () => []);
  for (let i = 0; i < n; i++) {
    const v = yield* a.read(i);
    buckets[Math.min(b - 1, Math.floor((v / (max + 1)) * b))].push(v);
  }
  let k = 0;
  for (const bucketOf of buckets) {
    for (let i = 1; i < bucketOf.length; i++) {
      const x = bucketOf[i];
      let j = i - 1;
      while (j >= 0 && bucketOf[j] > x) {
        bucketOf[j + 1] = bucketOf[j];
        j--;
      }
      bucketOf[j + 1] = x;
    }
    for (const v of bucketOf) yield* a.set(k++, v);
  }
}

function* gravity(a) {
  const n = a.n;
  if (n < 2) return;
  let max = 0;
  for (let i = 0; i < n; i++) {
    const v = yield* a.read(i);
    if (v > max) max = v;
  }
  // Row r (from the bottom) keeps as many beads as there are values >= r.
  // After falling, row r is filled from the right, so column j holds
  // #{ r : rows[r] >= n - j } beads.
  const rows = new Int32Array(max + 1);
  for (let r = 1; r <= max; r++) {
    let c = 0;
    for (let i = 0; i < n; i++) {
      if ((yield* a.read(i)) >= r) c++;
    }
    rows[r] = c;
  }
  const out = new Array(n);
  for (let j = 0; j < n; j++) {
    let v = 0;
    for (let r = 1; r <= max; r++) if (rows[r] >= n - j) v++;
    out[j] = v;
  }
  for (let j = 0; j < n; j++) yield* a.set(j, out[j]);
}

function* flagPass(a, lo, hi, exp) {
  if (lo >= hi || exp < 1) return;
  const cnt = new Int32Array(10);
  for (let i = lo; i <= hi; i++) cnt[Math.floor((yield* a.read(i)) / exp) % 10]++;
  const start = new Int32Array(11);
  for (let d = 0, s = lo; d < 10; d++) {
    start[d] = s;
    s += cnt[d];
  }
  start[10] = hi + 1;
  const next = start.slice(0, 10);
  for (let b = 0; b < 10; b++) {
    for (let i = start[b]; i < start[b + 1]; i++) {
      let cur = a.get(i);
      if (Math.floor(cur / exp) % 10 === b) {
        if (next[b] === i) next[b] = i + 1;
        continue;
      }
      while (true) {
        const tb = Math.floor(cur / exp) % 10;
        const pos = next[tb]++;
        const displaced = a.get(pos);
        yield* a.set(pos, cur);
        cur = displaced;
        if (Math.floor(cur / exp) % 10 === b) break;
      }
      yield* a.set(i, cur);
      if (next[b] === i) next[b] = i + 1;
    }
  }
  const nextExp = Math.floor(exp / 10);
  for (let b = 0; b < 10; b++) {
    if (cnt[b] > 1) yield* flagPass(a, start[b], start[b + 1] - 1, nextExp);
  }
}

function* americanFlag(a) {
  const n = a.n;
  if (n < 2) return;
  let max = 0;
  for (let i = 0; i < n; i++) {
    const v = yield* a.read(i);
    if (v > max) max = v;
  }
  let exp = 1;
  while (Math.floor(max / exp) >= 10) exp *= 10;
  yield* flagPass(a, 0, n - 1, exp);
}

/* ------------------------------------------------------------------ */
/* Just for fun                                                        */
/* ------------------------------------------------------------------ */

function* bogo(a, rnd = Math.random) {
  while (!(yield* isSorted(a))) yield* shuffleRange(a, 0, a.n - 1, rnd);
}

function* keepBogo(a, rnd = Math.random) {
  const n = a.n;
  let start = 0;
  while (true) {
    let i = start;
    while (i < n - 1 && !(yield* a.gt(i, i + 1))) i++;
    if (i >= n - 1) return;
    yield* shuffleRange(a, i, n - 1, rnd);
    start = Math.max(0, i - 1);
  }
}

function* bogoBogo(a, m, rnd = Math.random) {
  if (m <= 1) return;
  while (true) {
    yield* bogoBogo(a, m - 1, rnd);
    if (!(yield* a.lt(m - 1, m - 2))) return;
    yield* shuffleRange(a, 0, a.n - 1, rnd);
  }
}

function* bogobogo(a, rnd = Math.random) {
  yield* bogoBogo(a, a.n, rnd);
}

function* stoogeRec(a, lo, hi) {
  if (lo >= hi) return;
  if (yield* a.gt(lo, hi)) yield* a.swap(lo, hi);
  if (hi - lo + 1 > 2) {
    const t = Math.floor((hi - lo + 1) / 3);
    yield* stoogeRec(a, lo, hi - t);
    yield* stoogeRec(a, lo + t, hi);
    yield* stoogeRec(a, lo, hi - t);
  }
}

function* stooge(a) {
  yield* stoogeRec(a, 0, a.n - 1);
}

function* slowRec(a, i, j) {
  if (i >= j) return;
  const m = (i + j) >> 1;
  yield* slowRec(a, i, m);
  yield* slowRec(a, m + 1, j);
  if (yield* a.gt(m, j)) yield* a.swap(m, j);
  yield* slowRec(a, i, j - 1);
}

function* slow(a) {
  yield* slowRec(a, 0, a.n - 1);
}

function* sleep(a) {
  const n = a.n;
  if (n < 2) return;
  const snapshot = a.v.slice();
  a.reads += n;
  let min = Infinity;
  let max = -Infinity;
  for (const v of snapshot) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  let k = 0;
  for (let t = min; t <= max; t++) {
    for (let i = 0; i < n; i++) {
      a.reads++;
      if (snapshot[i] === t) yield* a.set(k++, t);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Original variants                                                   */
/* ------------------------------------------------------------------ */

/** Bidirectional comb sort: every pass sweeps in the opposite direction. */
function* zigzag(a) {
  const n = a.n;
  if (n < 2) return;
  let gap = n;
  let swapped = true;
  let forward = true;
  while (gap > 1 || swapped) {
    gap = Math.max(1, Math.floor(gap / 1.3));
    swapped = false;
    if (forward) {
      for (let i = 0; i + gap < n; i++) {
        if (yield* a.gt(i, i + gap)) {
          yield* a.swap(i, i + gap);
          swapped = true;
        }
      }
    } else {
      for (let i = n - 1 - gap; i >= 0; i--) {
        if (yield* a.gt(i, i + gap)) {
          yield* a.swap(i, i + gap);
          swapped = true;
        }
      }
    }
    forward = !forward;
  }
}

/**
 * A sorted core grows from the middle outwards; elements are taken from the
 * two unsorted ends in turn and inserted with a binary search.
 */
function* core(a) {
  const n = a.n;
  if (n < 2) return;
  let L = (n - 1) >> 1;
  let R = L;
  let takeLeft = true;
  while (L > 0 || R < n - 1) {
    const fromLeft = L > 0 && (takeLeft || R >= n - 1);
    if (fromLeft) {
      const i = L - 1;
      let l = L;
      let r = R + 1;
      while (l < r) {
        const m = (l + r) >> 1;
        if (yield* a.gt(m, i)) r = m;
        else l = m + 1;
      }
      for (let k = i; k < l - 1; k++) yield* a.swap(k, k + 1);
      L--;
    } else {
      const i = R + 1;
      let l = L;
      let r = R + 1;
      while (l < r) {
        const m = (l + r) >> 1;
        if (yield* a.gt(m, i)) r = m;
        else l = m + 1;
      }
      for (let k = i; k > l; k--) yield* a.swap(k - 1, k);
      R++;
    }
    takeLeft = !fromLeft;
  }
}

/**
 * Randomised odd-even transposition: on every round the pairs of one parity
 * each "twinkle" (compare-exchange) with probability 0.8, the rest sleeps.
 */
function* fireflies(a, rnd = Math.random) {
  const n = a.n;
  if (n < 2) return;
  let parity = 0;
  while (true) {
    let swaps = 0;
    for (let i = parity; i < n - 1; i += 2) {
      if (rnd() < 0.8 && (yield* a.gt(i, i + 1))) {
        yield* a.swap(i, i + 1);
        swaps++;
      }
    }
    parity ^= 1;
    if (swaps === 0 && (yield* isSorted(a))) return;
  }
}

/* ------------------------------------------------------------------ */
/* Tim sort                                                            */
/* ------------------------------------------------------------------ */

function calcMinrun(n) {
  let r = 0;
  while (n >= 64) {
    r |= n & 1;
    n >>= 1;
  }
  return n + r;
}

function* mergeRuns(a, runs, i) {
  const x = runs[i];
  const y = runs[i + 1];
  yield* mergeAdjacent(a, x.lo, x.lo + x.len - 1, y.lo + y.len - 1);
  x.len += y.len;
  runs.splice(i + 1, 1);
}

function* mergeCollapse(a, runs, force) {
  while (runs.length > 1) {
    const k = runs.length;
    if (k >= 3 && runs[k - 3].len <= runs[k - 2].len + runs[k - 1].len) {
      if (runs[k - 3].len < runs[k - 1].len) yield* mergeRuns(a, runs, k - 3);
      else yield* mergeRuns(a, runs, k - 2);
    } else if (runs[k - 2].len <= runs[k - 1].len) {
      yield* mergeRuns(a, runs, k - 2);
    } else if (force) {
      yield* mergeRuns(a, runs, k - 2);
    } else {
      break;
    }
  }
}

function* tim(a) {
  const n = a.n;
  if (n < 2) return;
  const minrun = calcMinrun(n);
  const runs = [];
  for (let lo = 0; lo < n; lo += minrun) {
    const hi = Math.min(lo + minrun, n) - 1;
    yield* binaryInsertionRange(a, lo, hi);
    runs.push({ lo, len: hi - lo + 1 });
    yield* mergeCollapse(a, runs, false);
  }
  yield* mergeCollapse(a, runs, true);
}

/* ------------------------------------------------------------------ */
/* registry                                                            */
/* ------------------------------------------------------------------ */

/**
 * @typedef {Object} Algorithm
 * @property {string} id
 * @property {'fast'|'gap'|'simple'|'nocompare'|'fun'|'own'} cat
 * @property {{ru: string, en: string}} name
 * @property {string} complexity
 * @property {{ru: string, en: string}} desc
 * @property {(a: Tracked, rnd?: () => number) => Generator<number>} fn
 * @property {number} [cap]  largest sensible array size (for joke sorts)
 * @property {boolean} [random]
 * @property {boolean} [unique] only works on arrays with distinct values
 */

/** @type {Algorithm[]} */
/* ------------------------------------------------------------------ */
/* more fast sorts                                                     */
/* ------------------------------------------------------------------ */

/** Three-way quicksort: the elements equal to the pivot are final at once. */
function* quick3(a) {
  const n = a.n;
  if (n < 2) return;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [lo, hi] = stack.pop();
    if (lo > hi) continue;
    if (lo === hi) {
      yield* a.mark(lo);
      continue;
    }
    const mid = (lo + hi) >> 1;
    if (yield* a.gt(lo, mid)) yield* a.swap(lo, mid);
    if (yield* a.gt(mid, hi)) {
      yield* a.swap(mid, hi);
      if (yield* a.gt(lo, mid)) yield* a.swap(lo, mid);
    }
    const pivot = a.get(mid);
    // [lo..lt-1] < pivot, [lt..gt] = pivot, [gt+1..hi] > pivot
    let lt = lo;
    let i = lo;
    let gt = hi;
    while (i <= gt) {
      if (yield* a.ltv(i, pivot)) {
        if (i !== lt) yield* a.swap(lt, i);
        lt++;
        i++;
      } else if (yield* a.gtv(i, pivot)) {
        yield* a.swap(i, gt);
        gt--;
      } else i++;
    }
    yield* a.markRange(lt, gt);
    // Push the larger part first so the smaller one is handled next (shallow stack).
    if (lt - 1 - lo > hi - (gt + 1)) {
      stack.push([lo, lt - 1], [gt + 1, hi]);
    } else {
      stack.push([gt + 1, hi], [lo, lt - 1]);
    }
  }
}

/** Dual-pivot quicksort: two pivots split the array into three parts at once. */
function* dualPivot(a) {
  const n = a.n;
  if (n < 2) return;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [lo, hi] = stack.pop();
    if (lo > hi) continue;
    if (lo === hi) {
      yield* a.mark(lo);
      continue;
    }
    // the element a quarter of the way in becomes the first pivot, the last one the second
    const third = lo + ((hi - lo) >> 2);
    if (yield* a.gt(third, hi)) yield* a.swap(third, hi);
    if (yield* a.gt(lo, third)) yield* a.swap(lo, third);
    if (yield* a.gt(third, hi)) {
      yield* a.swap(third, hi);
      if (yield* a.gt(lo, third)) yield* a.swap(lo, third);
    }
    const p = a.get(lo);
    const q = a.get(hi);
    // [lo+1..lt-1] < p, [lt..gt] between the pivots, [gt+1..hi-1] > q
    let lt = lo + 1;
    let gt = hi - 1;
    let i = lo + 1;
    while (i <= gt) {
      if (yield* a.ltv(i, p)) {
        if (i !== lt) yield* a.swap(i, lt);
        lt++;
        i++;
      } else if (yield* a.gtv(i, q)) {
        while (i <= gt && (yield* a.gtv(i, q))) {
          if (i !== gt) yield* a.swap(i, gt);
          gt--;
        }
        if (i > gt) break;
        if (yield* a.ltv(i, p)) {
          if (i !== lt) yield* a.swap(i, lt);
          lt++;
        }
        i++;
      } else i++;
    }
    if (lt - 1 !== lo) yield* a.swap(lo, lt - 1);
    if (gt + 1 !== hi) yield* a.swap(hi, gt + 1);
    yield* a.mark(lt - 1);
    yield* a.mark(gt + 1);
    stack.push([lo, lt - 2], [lt, gt], [gt + 2, hi]);
  }
}

/** Bottom-up merge sort: short runs first, then merge them two at a time. */
function* bottomUp(a) {
  const n = a.n;
  if (n < 2) return;
  const RUN = 8;
  for (let lo = 0; lo < n; lo += RUN) yield* insertionRange(a, lo, Math.min(n - 1, lo + RUN - 1));
  for (let width = RUN; width < n; width *= 2) {
    for (let lo = 0; lo + width < n; lo += 2 * width) {
      yield* mergeAdjacent(a, lo, lo + width - 1, Math.min(n - 1, lo + 2 * width - 1));
    }
  }
}

/** Natural merge sort: the array already consists of sorted runs, they only need merging. */
function* natural(a) {
  const n = a.n;
  if (n < 2) return;
  let runs = [];
  for (let start = 0; start < n; ) {
    let end = start;
    while (end + 1 < n && (yield* a.le(end, end + 1))) end++;
    runs.push([start, end]);
    start = end + 1;
  }
  while (runs.length > 1) {
    const next = [];
    for (let i = 0; i < runs.length; i += 2) {
      if (i + 1 === runs.length) {
        next.push(runs[i]);
        break;
      }
      const [lo, mid] = runs[i];
      const hi = runs[i + 1][1];
      yield* mergeAdjacent(a, lo, mid, hi);
      next.push([lo, hi]);
    }
    runs = next;
  }
}

/* ------------------------------------------------------------------ */
/* more gap-based and network sorts                                    */
/* ------------------------------------------------------------------ */

/** Ciura's gap sequence, the one that works best in practice. */
const CIURA = [1, 4, 10, 23, 57, 132, 301, 701, 1750, 4536, 11848, 30960, 80701, 210590, 549150, 1433907, 3739877];

function* ciura(a) {
  const n = a.n;
  let g = 0;
  while (g + 1 < CIURA.length && CIURA[g + 1] < n) g++;
  for (; g >= 0; g--) {
    const gap = CIURA[g];
    for (let i = gap; i < n; i++) {
      let j = i;
      while (j >= gap && (yield* a.gt(j - gap, j))) {
        yield* a.swap(j - gap, j);
        j -= gap;
      }
    }
  }
}

/**
 * Shell sort with Pratt's gaps: every number of the form 2^p · 3^q below n,
 * from the largest to the smallest. It is the gap sequence that makes Shell
 * sort run in n log² n in the worst case.
 */
function* pratt(a) {
  const n = a.n;
  if (n < 2) return;
  const gaps = [];
  for (let p = 1; p < n; p *= 2) {
    for (let q = p; q < n; q *= 3) gaps.push(q);
  }
  gaps.sort((x, y) => y - x);
  for (const gap of gaps) {
    for (let i = gap; i < n; i++) {
      let j = i;
      while (j >= gap && (yield* a.gt(j - gap, j))) {
        yield* a.swap(j - gap, j);
        j -= gap;
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* more simple sorts                                                   */
/* ------------------------------------------------------------------ */

function* binaryInsertion(a) {
  yield* binaryInsertionRange(a, 0, a.n - 1);
}

/**
 * Bingo sort: a selection sort for arrays with many repeated values. All
 * copies of the current smallest value are put in place in one pass.
 */
function* bingo(a) {
  const n = a.n;
  if (n < 2) return;
  let bingo = Infinity;
  let max = -Infinity;
  for (let i = 0; i < n; i++) {
    const v = yield* a.read(i);
    if (v < bingo) bingo = v;
    if (v > max) max = v;
  }
  let next = max;
  let start = 0;
  let i = 0;
  while (start < n) {
    for (; i < n; i++) {
      if (!(yield* a.ltv(i, bingo)) && !(yield* a.gtv(i, bingo))) {
        // another copy of the current value
        if (i !== start) yield* a.swap(i, start);
        start++;
        if (start === n) break;
      } else if (yield* a.ltv(i, next)) next = a.get(i);
    }
    if (start === n) break;
    // the whole rest has been seen: the smallest value left is the next one to place
    bingo = next;
    next = max;
    i = start;
  }
}

/* ------------------------------------------------------------------ */
/* more non-comparison sorts                                           */
/* ------------------------------------------------------------------ */

/** Pigeonhole sort: one hole per value, then walk along the holes. */
function* pigeonhole(a) {
  const n = a.n;
  if (n < 2) return;
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < n; i++) {
    const v = yield* a.read(i);
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const holes = Array.from({ length: max - min + 1 }, () => []);
  for (let i = 0; i < n; i++) {
    const v = yield* a.read(i);
    holes[v - min].push(v);
    a.writes++;
  }
  let k = 0;
  for (const hole of holes) {
    for (const v of hole) yield* a.set(k++, v);
  }
}

function* msdRadixRec(a, lo, hi, exp) {
  if (lo >= hi) return;
  if (exp === 0) {
    // every digit is the same: the values are equal
    yield* a.markRange(lo, hi);
    return;
  }
  const buf = a.v.slice(lo, hi + 1);
  a.reads += hi - lo + 1;
  const count = new Int32Array(11);
  for (const v of buf) count[Math.floor(v / exp) % 10 + 1]++;
  for (let d = 1; d <= 10; d++) count[d] += count[d - 1];
  // count[d] is where bucket d starts, count[d + 1] where it ends
  const starts = Array.from(count.subarray(0, 10));
  const out = new Array(buf.length);
  for (const v of buf) out[starts[Math.floor(v / exp) % 10]++] = v;
  for (let i = 0; i < out.length; i++) yield* a.set(lo + i, out[i]);
  for (let d = 0; d < 10; d++) {
    if (count[d + 1] - count[d] > 1) yield* msdRadixRec(a, lo + count[d], lo + count[d + 1] - 1, Math.floor(exp / 10));
  }
}

/** Radix sort from the most significant digit: buckets first, then each bucket on its own. */
function* msdradix(a) {
  const n = a.n;
  if (n < 2) return;
  let max = 0;
  for (let i = 0; i < n; i++) {
    const v = yield* a.read(i);
    if (v > max) max = v;
  }
  let exp = 1;
  while (exp * 10 <= max) exp *= 10;
  yield* msdRadixRec(a, 0, n - 1, exp);
}

/* ------------------------------------------------------------------ */
/* more joke sorts                                                     */
/* ------------------------------------------------------------------ */

/** Bozo sort: swap two random elements until the array happens to be sorted. */
function* bozo(a, rnd = Math.random) {
  const n = a.n;
  if (n < 2) return;
  while (!(yield* isSorted(a))) {
    const i = Math.floor(rnd() * n);
    const j = Math.floor(rnd() * n);
    if (i !== j) yield* a.swap(i, j);
  }
}

/* ------------------------------------------------------------------ */
/* more original variants                                              */
/* ------------------------------------------------------------------ */

/**
 * Shear sort: lay the array out as a square, sort the rows in snake order,
 * sort the columns, and repeat until a pass over the rows changes nothing.
 */
function* shear(a) {
  const n = a.n;
  if (n < 2) return;
  const cols = Math.max(1, Math.ceil(Math.sqrt(n)));
  const rows = Math.ceil(n / cols);
  const last = (rows - 1) * cols;
  const rest = n - last;
  // In snake order an odd row runs right to left, so the gaps of a short last row are on its left.
  const shift = (rows - 1) % 2 === 1 ? cols - rest : 0;
  // Sort the rows; with `snake`, even rows grow to the right and odd rows to the left.
  // Tells whether anything moved.
  const sortRows = function* (snake) {
    let dirty = false;
    for (let r = 0; r < rows; r++) {
      const lo = r * cols;
      const hi = Math.min(n, lo + cols) - 1;
      const up = !snake || r % 2 === 0;
      for (let i = lo + 1; i <= hi; i++) {
        let j = i;
        while (j > lo && (up ? yield* a.gt(j - 1, j) : yield* a.lt(j - 1, j))) {
          yield* a.swap(j - 1, j);
          j--;
          dirty = true;
        }
      }
    }
    return dirty;
  };
  // An array that is already sorted is sorted in snake order too: nothing to do.
  if (yield* isSorted(a)) return;
  yield* sortRows(true);
  // After the columns are sorted, rows that stay as they are mean the array is sorted in snake order.
  for (let round = 0; round < 64; round++) {
    for (let c = 0; c < cols; c++) {
      // the cells of this column, from the top row to the bottom one
      const cells = [];
      for (let r = 0; r < rows - 1; r++) cells.push(r * cols + c);
      const q = c - shift;
      if (q >= 0 && q < rest) cells.push(last + q);
      for (let k = 1; k < cells.length; k++) {
        let j = k;
        while (j > 0 && (yield* a.gt(cells[j - 1], cells[j]))) {
          yield* a.swap(cells[j - 1], cells[j]);
          j--;
        }
      }
    }
    if (!(yield* sortRows(true))) break;
  }
  // In snake order the values rise row by row; every row the usual way round finishes the sort.
  yield* sortRows(false);
  // Safety net for sizes the rounds above do not converge on.
  if (!(yield* isSorted(a))) yield* insertionRange(a, 0, n - 1);
}

export const ALGORITHMS = [
  // ---- fast ----
  {
    id: 'quick', cat: 'fast', complexity: 'n log n', fn: quick,
    name: { ru: 'Быстрая', en: 'Quick' },
    desc: {
      ru: 'Делит массив вокруг опорного элемента (медиана из трёх) и сортирует обе части.',
      en: 'Partitions the array around a pivot (median of three) and sorts both parts.',
    },
  },
  {
    id: 'merge', cat: 'fast', complexity: 'n log n', fn: merge,
    name: { ru: 'Слиянием', en: 'Merge' },
    desc: {
      ru: 'Делит массив пополам, сортирует половины и сливает их в один отсортированный массив.',
      en: 'Splits the array in half, sorts both halves and merges them back together.',
    },
  },
  {
    id: 'heap', cat: 'fast', complexity: 'n log n', fn: heap,
    name: { ru: 'Пирамидальная', en: 'Heap' },
    desc: {
      ru: 'Строит кучу и по одному переносит максимум в конец массива.',
      en: 'Builds a heap and moves the maximum to the end, one element at a time.',
    },
  },
  {
    id: 'tim', cat: 'fast', complexity: 'n log n', fn: tim,
    name: { ru: 'Тимсорт', en: 'Tim' },
    desc: {
      ru: 'Гибрид: короткие серии сортирует вставками, а затем сливает их по правилам Тима (упрощённая версия).',
      en: 'Hybrid: sorts short runs with insertion, then merges them by Tim’s rules (simplified).',
    },
  },
  {
    id: 'intro', cat: 'fast', complexity: 'n log n', fn: intro,
    name: { ru: 'Инросорт', en: 'Intro' },
    desc: {
      ru: 'Быстрая сортировка, которая при глубокой рекурсии переключается на пирамидальную, а мелкие части доделывает вставками.',
      en: 'Quicksort that switches to heapsort on deep recursion and finishes small parts with insertion.',
    },
  },
  {
    id: 'tournament', cat: 'fast', complexity: 'n log n', fn: tournament,
    name: { ru: 'Турнирная', en: 'Tournament' },
    desc: {
      ru: 'Элементы играют турнир на выбывание: победитель (минимум) выходит в ответ, а турнир переигрывается.',
      en: 'Elements play a knockout tournament: the winner (minimum) is output and the tournament is replayed.',
    },
  },
  {
    id: 'patience', cat: 'fast', complexity: 'n log n', fn: patience,
    name: { ru: 'Терпеливая', en: 'Patience' },
    desc: {
      ru: 'Раскладывает элементы по стопкам, как карты в пасьянсе, а затем сливает стопки.',
      en: 'Deals elements into piles like a solitaire, then merges the piles.',
    },
  },
  {
    id: 'tree', cat: 'fast', complexity: 'n log n', fn: tree,
    name: { ru: 'Деревом', en: 'Tree' },
    desc: {
      ru: 'Вставляет элементы в двоичное дерево поиска и обходит его по порядку. На отсортированных данных вырождается в n².',
      en: 'Inserts elements into a binary search tree and walks it in order. Degenerates to n² on sorted data.',
    },
  },
  {
    id: 'flash', cat: 'fast', complexity: 'n', fn: flash,
    name: { ru: 'Вспышка', en: 'Flash' },
    desc: {
      ru: 'Оценивает позицию элемента по его значению (интерполяция), расставляет элементы по классам и доводит вставками.',
      en: 'Estimates each position from the value (interpolation), permutes by class and finishes with insertion.',
    },
  },

  {
    id: 'quick3', cat: 'fast', complexity: 'n log n', fn: quick3,
    name: { ru: 'Быстрая 3-way', en: 'Quick 3-way' },
    desc: {
      ru: 'Быстрая сортировка, которая делит массив на три части: меньше опорного, равные ему и больше. Равные сразу считаются готовыми.',
      en: 'A quicksort that splits the array in three: below the pivot, equal to it and above. The equal ones are final at once.',
    },
  },
  {
    id: 'dualpivot', cat: 'fast', complexity: 'n log n', fn: dualPivot,
    name: { ru: 'Двухопорная', en: 'Dual-pivot' },
    desc: {
      ru: 'Быстрая сортировка с двумя опорными элементами: за один проход массив делится на три части.',
      en: 'A quicksort with two pivots: one pass splits the array into three parts.',
    },
  },
  {
    id: 'bottomup', cat: 'fast', complexity: 'n log n', fn: bottomUp,
    name: { ru: 'Слиянием снизу', en: 'Bottom-up merge' },
    desc: {
      ru: 'Сначала сортирует вставками короткие куски, затем сливает их попарно, каждый раз удваивая длину.',
      en: 'Sorts short chunks with insertion first, then merges them two at a time, doubling the length each round.',
    },
  },
  {
    id: 'natural', cat: 'fast', complexity: 'n log n', fn: natural,
    name: { ru: 'Естественное слияние', en: 'Natural merge' },
    desc: {
      ru: 'Находит уже отсортированные серии и сливает только их: отсортированный массив не трогает вовсе.',
      en: 'Finds the runs that are already sorted and merges only those: a sorted array is left untouched.',
    },
  },
  // ---- gap-based and network sorts ----
  {
    id: 'shell', cat: 'gap', complexity: 'n^1.5', fn: shell,
    name: { ru: 'Шелла', en: 'Shell' },
    desc: {
      ru: 'Сортировка вставками с постепенно уменьшающимся шагом: сначала далёкие элементы, потом соседние.',
      en: 'Insertion sort with a shrinking gap: far-apart elements first, neighbours last.',
    },
  },
  {
    id: 'comb', cat: 'gap', complexity: 'n²/2^p', fn: comb,
    name: { ru: 'Расчёска', en: 'Comb' },
    desc: {
      ru: 'Пузырёк с большим шагом, который каждый проход уменьшается в 1,3 раза.',
      en: 'Bubble sort with a large gap that shrinks by 1.3 on every pass.',
    },
  },
  {
    id: 'bitonic', cat: 'gap', complexity: 'n log² n', fn: bitonic,
    name: { ru: 'Битонная', en: 'Bitonic' },
    desc: {
      ru: 'Строит битонные последовательности (растёт, затем падает) и сливает их, как в сортирующей сети.',
      en: 'Builds bitonic sequences (up, then down) and merges them like a sorting network.',
    },
  },
  {
    id: 'oddevenmerge', cat: 'gap', complexity: 'n log² n', fn: oddEvenMerge,
    name: { ru: 'Чётно-нечётное слияние', en: 'Odd-Even Merge' },
    desc: {
      ru: 'Сортирующая сеть Бэтчера: сливает отсортированные половины, сравнивая элементы через один.',
      en: 'Batcher’s sorting network: merges sorted halves by comparing elements one apart.',
    },
  },

  {
    id: 'ciura', cat: 'gap', complexity: 'n^1.25', fn: ciura,
    name: { ru: 'Шелла — Циура', en: 'Shell — Ciura' },
    desc: {
      ru: 'Сортировка Шелла с последовательностью шагов Циуры (1, 4, 10, 23, 57, 132…): на практике самая быстрая из «шаговых».',
      en: 'Shell sort with Ciura’s gap sequence (1, 4, 10, 23, 57, 132…): the fastest of the gap sorts in practice.',
    },
  },
  {
    id: 'pratt', cat: 'gap', complexity: 'n log² n', fn: pratt,
    name: { ru: 'Шелла — Пратт', en: 'Shell — Pratt' },
    desc: {
      ru: 'Сортировка Шелла с шагами Пратта: все числа вида 2^p · 3^q, от большего к меньшему. В худшем случае работает за n log² n.',
      en: 'Shell sort with Pratt’s gaps: every number of the form 2^p · 3^q, largest first. It runs in n log² n in the worst case.',
    },
  },
  // ---- slow and simple ----
  {
    id: 'insertion', cat: 'simple', complexity: 'n²', fn: insertion,
    name: { ru: 'Вставками', en: 'Insertion' },
    desc: {
      ru: 'Берёт следующий элемент и вставляет его на нужное место в уже отсортированной части.',
      en: 'Takes the next element and inserts it into its place in the sorted prefix.',
    },
  },
  {
    id: 'selection', cat: 'simple', complexity: 'n²', fn: selection,
    name: { ru: 'Выбором', en: 'Selection' },
    desc: {
      ru: 'Находит минимум в неотсортированной части и ставит его в начало.',
      en: 'Finds the minimum of the unsorted part and moves it to the front.',
    },
  },
  {
    id: 'bubble', cat: 'simple', complexity: 'n²', fn: bubble,
    name: { ru: 'Пузырьком', en: 'Bubble' },
    desc: {
      ru: 'Сравнивает соседей и меняет их местами: наибольшие элементы «всплывают» в конец.',
      en: 'Compares neighbours and swaps them: the largest values bubble to the end.',
    },
  },
  {
    id: 'cocktail', cat: 'simple', complexity: 'n²', fn: cocktail,
    name: { ru: 'Коктейльная', en: 'Cocktail Shaker' },
    desc: {
      ru: 'Пузырёк в обе стороны: проход вперёд ставит максимум, проход назад — минимум.',
      en: 'Bubble sort in both directions: a forward pass places the maximum, a backward pass the minimum.',
    },
  },
  {
    id: 'gnome', cat: 'simple', complexity: 'n²', fn: gnome,
    name: { ru: 'Гномья', en: 'Gnome' },
    desc: {
      ru: 'Гном идёт вперёд, а если соседи стоят неправильно — меняет их и делает шаг назад.',
      en: 'A gnome walks forward; if two neighbours are out of order it swaps them and steps back.',
    },
  },
  {
    id: 'oddeven', cat: 'simple', complexity: 'n²', fn: oddEven,
    name: { ru: 'Чётно-нечётная', en: 'Odd-Even' },
    desc: {
      ru: 'Поочерёдно сравнивает пары с чётными и нечётными индексами.',
      en: 'Alternates between comparing even-indexed and odd-indexed pairs.',
    },
  },
  {
    id: 'cycle', cat: 'simple', complexity: 'n²', fn: cycle,
    name: { ru: 'Циклическая', en: 'Cycle' },
    desc: {
      ru: 'Для каждого элемента считает, сколько элементов меньше него, и сразу ставит его на это место — минимум записей.',
      en: 'Counts how many elements are smaller than each item and places it directly there — minimal writes.',
    },
  },
  {
    id: 'pancake', cat: 'simple', complexity: 'n²', fn: pancake,
    name: { ru: 'Блинами', en: 'Pancake' },
    desc: {
      ru: 'Переворачивает префиксы массива, как стопку блинов, чтобы поставить максимум на место.',
      en: 'Flips prefixes like a stack of pancakes to move the maximum into place.',
    },
  },
  {
    id: 'exchange', cat: 'simple', complexity: 'n²', fn: exchange,
    name: { ru: 'Обменная', en: 'Exchange' },
    desc: {
      ru: 'Каждый элемент сравнивается со всеми последующими и сразу меняется местами, если он больше.',
      en: 'Every element is compared with all following ones and swapped immediately if larger.',
    },
  },
  {
    id: 'doubleselection', cat: 'simple', complexity: 'n²', fn: doubleSelection,
    name: { ru: 'Двойной выбор', en: 'Double Selection' },
    desc: {
      ru: 'За один проход находит и минимум, и максимум и ставит их по краям.',
      en: 'Finds both the minimum and the maximum in one pass and puts them at the two ends.',
    },
  },
  {
    id: 'strand', cat: 'simple', complexity: 'n²', fn: strand,
    name: { ru: 'Пряди', en: 'Strand' },
    desc: {
      ru: 'Вытягивает из массива возрастающие «пряди» и сливает их с уже готовым результатом.',
      en: 'Pulls increasing strands out of the array and merges them into the result.',
    },
  },

  {
    id: 'binaryinsertion', cat: 'simple', complexity: 'n²', fn: binaryInsertion,
    name: { ru: 'Бинарная вставка', en: 'Binary insertion' },
    desc: {
      ru: 'Сортировка вставками, которая ищет место для элемента бинарным поиском, а затем сдвигает его туда.',
      en: 'Insertion sort that looks for the place of an element with a binary search, then shifts it there.',
    },
  },
  {
    id: 'bingo', cat: 'simple', complexity: 'n²', fn: bingo,
    name: { ru: 'Бинго', en: 'Bingo' },
    desc: {
      ru: 'Сортировка выбором для массивов с повторами: все копии текущего наименьшего значения ставятся на место за один проход.',
      en: 'A selection sort for arrays with repeats: every copy of the current smallest value is put in place in one pass.',
    },
  },
  // ---- no comparing ----
  {
    id: 'radix', cat: 'nocompare', complexity: 'n·k', fn: radix,
    name: { ru: 'Поразрядная', en: 'Radix' },
    desc: {
      ru: 'Сортирует по цифрам справа налево, не сравнивая элементы между собой.',
      en: 'Sorts digit by digit from the least significant one, without comparing elements.',
    },
  },
  {
    id: 'counting', cat: 'nocompare', complexity: 'n + k', fn: counting,
    name: { ru: 'Подсчётом', en: 'Counting' },
    desc: {
      ru: 'Считает, сколько раз встречается каждое значение, и выписывает значения по порядку.',
      en: 'Counts how often each value occurs and writes the values out in order.',
    },
  },
  {
    id: 'bucket', cat: 'nocompare', complexity: 'n + k', fn: bucket,
    name: { ru: 'Блочная', en: 'Bucket' },
    desc: {
      ru: 'Раскладывает элементы по корзинам, сортирует каждую вставками и выписывает по порядку.',
      en: 'Scatters elements into buckets, sorts each with insertion and writes them out in order.',
    },
  },
  {
    id: 'gravity', cat: 'nocompare', complexity: 'S', fn: gravity, unique: true,
    name: { ru: 'Гравитационная', en: 'Gravity' },
    desc: {
      ru: 'Бусины на спицах падают под действием тяжести — и получается отсортированный массив. Только для уникальных значений.',
      en: 'Beads on rods fall under gravity and the result is sorted. Unique values only.',
    },
  },
  {
    id: 'americanflag', cat: 'nocompare', complexity: 'n·k', fn: americanFlag,
    name: { ru: 'Американский флаг', en: 'American Flag' },
    desc: {
      ru: 'Поразрядная сортировка на месте: элементы переставляются по «полосам флага» от старшего разряда к младшему.',
      en: 'In-place radix sort: elements are permuted into flag stripes from the most significant digit down.',
    },
  },

  {
    id: 'pigeonhole', cat: 'nocompare', complexity: 'n + k', fn: pigeonhole,
    name: { ru: 'Голубятня', en: 'Pigeonhole' },
    desc: {
      ru: 'Для каждого значения заводит отдельную «ячейку», раскладывает элементы по ячейкам и выписывает их по порядку.',
      en: 'Gives every value a hole of its own, drops the elements into the holes and writes them out in order.',
    },
  },
  {
    id: 'msdradix', cat: 'nocompare', complexity: 'n·k', fn: msdradix,
    name: { ru: 'Поразрядная MSD', en: 'MSD radix' },
    desc: {
      ru: 'Поразрядная сортировка со старшего разряда: раскладывает по корзинам, затем каждую корзину сортирует отдельно.',
      en: 'Radix sort from the most significant digit: distributes into buckets, then sorts each bucket on its own.',
    },
  },
  // ---- just for fun ----
  {
    id: 'bogo', cat: 'fun', complexity: 'n·n!', fn: bogo, random: true, cap: 8,
    name: { ru: 'Бого', en: 'Bogo' },
    desc: {
      ru: 'Перемешивает массив, пока он случайно не окажется отсортированным.',
      en: 'Shuffles the array until it happens to be sorted.',
    },
  },
  {
    id: 'keepbogo', cat: 'fun', complexity: 'n²', fn: keepBogo, random: true, cap: 12,
    name: { ru: 'Бого с памятью', en: 'Keep Bogo' },
    desc: {
      ru: 'Бого, который не трогает уже отсортированный префикс и перемешивает только хвост.',
      en: 'Bogo sort that keeps the sorted prefix and shuffles only the tail.',
    },
  },
  {
    id: 'bogobogo', cat: 'fun', complexity: 'n·n!', fn: bogobogo, random: true, cap: 6,
    name: { ru: 'Богобого', en: 'Bogobogo' },
    desc: {
      ru: 'Рекурсивный бого: сортирует первые n−1 элементов, а если последний не на месте — перемешивает всё и начинает заново.',
      en: 'Recursive bogo: sorts the first n−1 elements; if the last one is out of place, shuffles everything and restarts.',
    },
  },
  {
    id: 'stooge', cat: 'fun', complexity: 'n^2.71', fn: stooge, cap: 128,
    name: { ru: 'Студж', en: 'Stooge' },
    desc: {
      ru: 'Сортирует первые 2/3, последние 2/3 и снова первые 2/3. Ужасно медленно, но работает.',
      en: 'Sorts the first 2/3, the last 2/3, then the first 2/3 again. Awfully slow but correct.',
    },
  },
  {
    id: 'slow', cat: 'fun', complexity: 'n^log n', fn: slow, cap: 32,
    name: { ru: 'Медленная', en: 'Slow' },
    desc: {
      ru: '«Умножай и сдавайся»: рекурсивная шутка со сложностью n^(log n).',
      en: 'Multiply and surrender: a recursive joke with n^(log n) complexity.',
    },
  },
  {
    id: 'sleep', cat: 'fun', complexity: 'n·k', fn: sleep,
    name: { ru: 'Сонная', en: 'Sleep' },
    desc: {
      ru: 'Шутка: каждый элемент «спит» пропорционально значению и просыпается в отсортированном порядке.',
      en: 'A joke: every element sleeps in proportion to its value and wakes up in sorted order.',
    },
  },

  {
    id: 'bozo', cat: 'fun', complexity: 'n·n!', fn: bozo, random: true, cap: 7,
    name: { ru: 'Бозо', en: 'Bozo' },
    desc: {
      ru: 'Меняет местами два случайных элемента, пока массив случайно не окажется отсортированным.',
      en: 'Swaps two random elements until the array happens to be sorted.',
    },
  },
  // ---- original variants ----
  {
    id: 'zigzag', cat: 'own', complexity: 'n²/2^p', fn: zigzag,
    name: { ru: 'Зигзаг', en: 'Zigzag' },
    desc: {
      ru: 'Расчёска, которая ходит по массиву туда-сюда, каждый раз уменьшая шаг.',
      en: 'A comb sort that sweeps back and forth, shrinking the gap each pass.',
    },
  },
  {
    id: 'core', cat: 'own', complexity: 'n²', fn: core,
    name: { ru: 'Сердцевина', en: 'Core' },
    desc: {
      ru: 'Отсортированное «ядро» растёт из центра наружу: элементы с краёв вставляются в него бинарным поиском.',
      en: 'A sorted core grows from the middle outwards: elements from the edges are inserted with a binary search.',
    },
  },
  {
    id: 'fireflies', cat: 'own', complexity: 'n²', fn: fireflies, random: true,
    name: { ru: 'Светлячки', en: 'Fireflies' },
    desc: {
      ru: 'Случайные соседние пары «мерцают»: сравниваются и меняются местами, пока массив не станет отсортированным.',
      en: 'Random neighbouring pairs twinkle: they compare and swap until the array is sorted.',
    },
  },
  {
    id: 'shear', cat: 'own', complexity: 'n log² n', fn: shear,
    name: { ru: 'Змейка', en: 'Shear' },
    desc: {
      ru: 'Раскладывает массив в квадрат: сортирует строки «змейкой», затем столбцы, и повторяет, пока что-то меняется.',
      en: 'Lays the array out as a square: sorts the rows in snake order, then the columns, and repeats while anything moves.',
    },
  },
];

export const CATEGORIES = ['fast', 'gap', 'simple', 'nocompare', 'fun', 'own'];

/** @type {Record<string, Algorithm>} */
export const ALG_BY_ID = Object.fromEntries(ALGORITHMS.map((alg) => [alg.id, alg]));

export function getAlgorithm(id) {
  return ALG_BY_ID[id] || ALG_BY_ID.quick;
}

/* ------------------------------------------------------------------ */
/* data generation & utilities                                         */
/* ------------------------------------------------------------------ */

export const ORDERS = [
  'shuffle', 'reversed', 'nearly', 'sawtooth', 'sine', 'organ', 'mountain', 'valley', 'sorted',
];

/**
 * Build a permutation of 1..n in the requested starting order.
 * @param {number} n
 * @param {string} order one of ORDERS
 * @param {() => number} [rnd]
 * @returns {number[]}
 */
export function makeValues(n, order = 'shuffle', rnd = Math.random) {
  const idx = Array.from({ length: n }, (_, i) => i);
  if (n === 0) return [];
  switch (order) {
    case 'sorted':
      return idx.map((i) => i + 1);
    case 'reversed':
      return idx.map((i) => n - i);
    case 'shuffle': {
      for (let i = n - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [idx[i], idx[j]] = [idx[j], idx[i]];
      }
      return idx.map((i) => i + 1);
    }
    case 'nearly': {
      const swaps = Math.max(1, Math.round(n * 0.05));
      for (let s = 0; s < swaps; s++) {
        const i = Math.floor(rnd() * n);
        const j = Math.floor(rnd() * n);
        [idx[i], idx[j]] = [idx[j], idx[i]];
      }
      return idx.map((i) => i + 1);
    }
    default:
      break;
  }
  const TAU = Math.PI * 2;
  const center = (n - 1) / 2;
  let pri;
  switch (order) {
    case 'sawtooth': {
      const k = Math.max(2, Math.round(Math.sqrt(n)));
      pri = (i) => i % k;
      break;
    }
    case 'sine':
      pri = (i) => Math.sin((i / n) * TAU);
      break;
    case 'organ': {
      const m = Math.max(2, Math.ceil(n / 3));
      pri = (i) => Math.abs((i % m) - (m - 1) / 2);
      break;
    }
    case 'mountain':
      pri = (i) => -Math.abs(i - center);
      break;
    case 'valley':
      pri = (i) => Math.abs(i - center);
      break;
    default:
      pri = (i) => i;
  }
  const sortedIdx = idx.slice().sort((a, b) => pri(a) - pri(b) || a - b);
  const values = new Array(n);
  sortedIdx.forEach((pos, rank) => {
    values[pos] = rank + 1;
  });
  return values;
}

/** The starting orders that depend on the random generator, and so on the seed. */
export const SEEDED_ORDERS = ['shuffle', 'nearly'];

/** A seed is six decimal digits: 0 … 999999. */
export const SEED_MAX = 999999;

/** A seed as the six digits it is written with: 42 → `000042`. */
export const formatSeed = (seed) => String(seed).padStart(6, '0');

/**
 * Read a seed: `42` and `"000042"` both give 42, `"1234567"` gives 999999,
 * anything that is not a number gives `null`.
 */
export function parseSeed(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? Math.min(SEED_MAX, Math.max(0, Math.round(value))) : null;
  }
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!/^\d+$/.test(text)) return null;
  return Math.min(SEED_MAX, Number(text));
}

/**
 * Deterministic generator of numbers in [0, 1) for a seed (mulberry32): the
 * same seed always gives the same sequence, and so the same layout.
 */
export function seededRandom(seed) {
  let a = (Number(seed) || 0) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Number of pairs that are out of order — how far an array is from being
 * sorted: 0 for a sorted one, n(n−1)/2 for a reversed one.
 */
export function countInversions(values) {
  let count = 0;
  for (let i = 0; i < values.length; i++) {
    for (let j = i + 1; j < values.length; j++) if (values[i] > values[j]) count++;
  }
  return count;
}

/* a list of numbers of your own -------------------------------------- */

/** A list of your own holds between 4 and 256 different numbers. */
export const LIST_MIN = 4;
export const LIST_MAX = 256;

const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

/**
 * Read a list of numbers written the way people write them: separated by
 * commas, spaces, semicolons or line breaks.
 *
 * @param {string} text
 * @returns {{ok: true, values: number[]} | {ok: false, error: 'empty'|'number'|'count'|'same', token?: string}}
 */
export function parseList(text) {
  const tokens = String(text ?? '')
    .split(/[\s,;]+/)
    .filter(Boolean);
  if (!tokens.length) return { ok: false, error: 'empty' };
  const values = [];
  for (const token of tokens) {
    const v = NUMBER.test(token) ? Number(token) : NaN;
    if (!Number.isFinite(v)) return { ok: false, error: 'number', token };
    values.push(v);
  }
  if (values.length < LIST_MIN || values.length > LIST_MAX) return { ok: false, error: 'count' };
  if (new Set(values).size !== values.length) return { ok: false, error: 'same' };
  return { ok: true, values };
}

/** A valid list out of anything; a list that is not valid gives an empty one. */
export function sanitizeList(raw) {
  let values = null;
  if (Array.isArray(raw)) values = raw;
  else if (typeof raw === 'string') {
    const parsed = parseList(raw);
    values = parsed.ok ? parsed.values : null;
  }
  if (!values || !values.every((v) => typeof v === 'number' && Number.isFinite(v))) return [];
  if (values.length < LIST_MIN || values.length > LIST_MAX) return [];
  return new Set(values).size === values.length ? values.slice() : [];
}

/**
 * The array to sort for a list of your own: the numbers in the order they
 * were written, each replaced by its rank (1 is the smallest), so that the
 * shapes, the colours and the sounds work on any numbers.
 */
export function listToValues(list) {
  const order = list.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const values = new Array(list.length);
  order.forEach(([, i], rank) => {
    values[i] = rank + 1;
  });
  return values;
}

/**
 * Run an algorithm to completion on a copy of `values` and count operations.
 * @returns {{ops: number, done: boolean, comparisons: number, writes: number, reads: number}}
 */
export function countOps(fn, values, cap = 5_000_000) {
  const a = new Tracked(values.slice());
  const it = fn(a);
  let ops = 0;
  while (ops < cap) {
    const r = it.next();
    if (r.done) {
      return { ops, done: true, comparisons: a.comparisons, writes: a.writes, reads: a.reads };
    }
    const type = r.value & 7;
    if (type !== EV.MARK && type !== EV.MARKRANGE) ops++;
  }
  return { ops, done: false, comparisons: a.comparisons, writes: a.writes, reads: a.reads };
}
