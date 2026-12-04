/**
 * Test doubles: a recording 2D context, a fake canvas and a fake AudioContext.
 * They accept every call the renderer and the sound module make.
 */

/** Small deterministic PRNG. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Recording 2D context. `ctx.calls` is a list of
 * `{ op, args, fill, stroke, alpha, font }` (`fill` is the current fillStyle,
 * so a gradient shows up as an object), `ctx.state` holds the current settings
 * and `save()` / `restore()` really keep them.
 */
export function mockContext({ roundRect = false, filter = false } = {}) {
  const calls = [];
  const state = {
    // a real context knows its canvas; the renderer keeps scratch canvases per canvas
    canvas: null,
    fillStyle: '#000',
    strokeStyle: '#000',
    globalAlpha: 1,
    lineWidth: 1,
    lineCap: 'butt',
    globalCompositeOperation: 'source-over',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
  };
  if (filter) state.filter = 'none';
  const gradient = {
    addColorStop(offset, color) {
      calls.push({ op: 'addColorStop', args: [offset, color] });
    },
  };
  const record =
    (op) =>
    (...args) => {
      calls.push({
        op,
        args,
        fill: state.fillStyle,
        stroke: state.strokeStyle,
        alpha: state.globalAlpha,
        font: state.font,
        lw: state.lineWidth,
      });
    };
  const stack = [];
  const makeGradient = (op) => (...args) => {
    calls.push({ op, args });
    return gradient;
  };
  const target = {
    calls,
    state,
    // save/restore really keep the settings, like a canvas does
    save() {
      stack.push({ ...state });
    },
    restore() {
      const saved = stack.pop();
      if (saved) Object.assign(state, saved);
    },
    setTransform: record('setTransform'),
    translate: record('translate'),
    clearRect: record('clearRect'),
    beginPath() {},
    closePath() {},
    moveTo: record('moveTo'),
    lineTo: record('lineTo'),
    arc: record('arc'),
    fill: record('fill'),
    stroke: record('stroke'),
    fillRect: record('fillRect'),
    fillText: record('fillText'),
    drawImage: record('drawImage'),
    createRadialGradient: makeGradient('createRadialGradient'),
    createLinearGradient: makeGradient('createLinearGradient'),
  };
  if (roundRect) target.roundRect = record('roundRect');
  const OPTIONAL = new Set(['roundRect']);
  return new Proxy(target, {
    get(t, key) {
      if (key in state) return state[key];
      if (key in t) return t[key];
      // optional methods must stay undefined so feature detection works
      if (OPTIONAL.has(key)) return undefined;
      return () => {};
    },
    set(t, key, value) {
      state[key] = value;
      return true;
    },
    has(t, key) {
      return key in state || key in t;
    },
  });
}

/** A canvas-like object whose `getContext` returns a recording context. */
export function mockCanvas(options) {
  const ctx = mockContext(options);
  const canvas = { width: 300, height: 150, ctx, getContext: () => ctx };
  ctx.canvas = canvas;
  return canvas;
}

/** AudioContext-like object that records the nodes it hands out. */
export function mockAudioContext({ state = 'running', panner = true, compressor = true } = {}) {
  const nodes = [];
  const param = () => ({
    value: 1,
    events: [],
    setValueAtTime(value, time) {
      this.events.push(['set', value, time]);
    },
    exponentialRampToValueAtTime(value, time) {
      this.events.push(['exp', value, time]);
    },
    linearRampToValueAtTime(value, time) {
      this.events.push(['lin', value, time]);
    },
  });
  const ctx = {
    state,
    currentTime: 0,
    destination: { kind: 'destination' },
    nodes,
    createGain: () => make('gain'),
    createOscillator: () => make('osc'),
    createBiquadFilter: () => make('filter'),
  };
  const make = (kind) => {
    const node = {
      kind,
      gain: param(),
      frequency: param(),
      pan: param(),
      Q: param(),
      type: 'sine',
      onended: null,
      outputs: [],
      started: false,
      stopped: false,
      startAt: 0,
      stopAt: 0,
      disconnected: false,
      connect(target) {
        node.outputs.push(target);
      },
      disconnect() {
        node.disconnected = true;
      },
      start(at = 0) {
        node.started = true;
        node.startAt = at;
      },
      stop(at = 0) {
        node.stopped = true;
        node.stopAt = at;
      },
    };
    nodes.push(node);
    return node;
  };
  Object.assign(ctx, {
    createMediaStreamDestination: () => ({ kind: 'stream', stream: { id: 'audio-stream' } }),
    createBufferSource: () => {
      const node = make('source');
      node.buffer = null;
      node.playbackRate = param();
      return node;
    },
    // decodes whatever it is given: a buffer of zeros, or the error when `fail` is set
    decodeAudioData: (bytes, onOk, onFail) => {
      const buffer = mockAudioBuffer(bytes && bytes.byteLength ? bytes.byteLength / 4000 : 0.5);
      const promise = ctx.decodeFail ? Promise.reject(new Error('cannot decode')) : Promise.resolve(buffer);
      if (onOk) promise.then(onOk, onFail);
      return promise;
    },
  });
  if (compressor) ctx.createDynamicsCompressor = () => make('comp');
  if (panner) ctx.createStereoPanner = () => make('pan');
  return ctx;
}

/**
 * An AudioBuffer-like object. `fill` is a function (channel, index) → sample;
 * by default the first half of a one-second buffer is a full-scale sine.
 */
export function mockAudioBuffer(duration = 1, { channels = 1, sampleRate = 8000, fill = null } = {}) {
  const length = Math.max(1, Math.round(duration * sampleRate));
  const data = [];
  for (let c = 0; c < channels; c++) {
    const arr = new Float32Array(length);
    for (let i = 0; i < length; i++) {
      arr[i] = fill ? fill(c, i, length) : i < length / 2 ? Math.sin((i / length) * 4 * Math.PI) : 0;
    }
    data.push(arr);
  }
  return {
    duration: length / sampleRate,
    numberOfChannels: channels,
    length,
    sampleRate,
    getChannelData: (c) => data[c],
  };
}

/** In-memory `localStorage` stand-in. */
export function mockStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}
