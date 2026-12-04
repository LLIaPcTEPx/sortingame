import test from 'node:test';
import assert from 'node:assert/strict';

import {
  VIDEO_WIDTH,
  VIDEO_HEIGHT,
  VIDEO_AREA,
  VIDEO_STATS,
  MIN_VIDEO_FRAMES,
  pickMimeType,
  shouldStopRecording,
  fitRate,
  videoRegions,
  VideoRecorder,
} from '../js/video.js';

const MP4 = 'video/mp4;codecs=avc1.640028,mp4a.40.2';
const MP4_BASELINE = 'video/mp4;codecs=avc1.42E01E,mp4a.40.2';
const WEBM_VP8 = 'video/webm;codecs=vp8,opus';
const WEBM_VP9 = 'video/webm;codecs=vp9,opus';

class FakeRecorder {
  static supported = new Set();
  static instances = [];

  static isTypeSupported(mime) {
    if (mime === 'boom') throw new Error('unsupported');
    return FakeRecorder.supported.has(mime);
  }

  constructor(stream, options) {
    this.stream = stream;
    this.options = options;
    this.mimeType = options.mimeType || 'video/webm';
    this.state = 'inactive';
    this.started = null;
    FakeRecorder.instances.push(this);
  }

  start(timeslice) {
    this.state = 'recording';
    this.started = timeslice;
  }

  stop() {
    this.state = 'inactive';
    this.ondataavailable({ data: new Blob([new Uint8Array(1200)]) });
    this.ondataavailable({ data: new Blob([]) });
    this.ondataavailable({ data: new Blob([new Uint8Array(3400)]) });
    this.onstop();
  }
}

function fakeCanvas() {
  const videoTrack = { kind: 'video', stopped: false, stop() { this.stopped = true; } };
  const stream = {
    tracks: [videoTrack],
    addTrack(track) {
      this.tracks.push(track);
    },
    getVideoTracks() {
      return this.tracks.filter((t) => t.kind === 'video');
    },
    getAudioTracks() {
      return this.tracks.filter((t) => t.kind === 'audio');
    },
  };
  return {
    captured: null,
    captureStream(fps) {
      this.captured = fps;
      return stream;
    },
    stream,
    videoTrack,
  };
}

const audioTrack = { kind: 'audio' };
const audioStream = { getAudioTracks: () => [audioTrack] };

function withRecorder(supported, fn) {
  const saved = { MediaRecorder: globalThis.MediaRecorder, HTMLCanvasElement: globalThis.HTMLCanvasElement };
  FakeRecorder.supported = new Set(supported);
  FakeRecorder.instances = [];
  globalThis.MediaRecorder = FakeRecorder;
  const Ctor = class {};
  Ctor.prototype.captureStream = function captureStream() {};
  globalThis.HTMLCanvasElement = Ctor;
  try {
    return fn();
  } finally {
    globalThis.MediaRecorder = saved.MediaRecorder;
    globalThis.HTMLCanvasElement = saved.HTMLCanvasElement;
  }
}

test('video frames are vertical 1080×1920', () => {
  assert.equal(VIDEO_WIDTH, 1080);
  assert.equal(VIDEO_HEIGHT, 1920);
  assert.ok(VIDEO_HEIGHT > VIDEO_WIDTH);
});

test('a recording stops when its time is up and a few frames are in the file', () => {
  const stop = (frames, elapsed, extra = {}) =>
    shouldStopRecording({ frames, elapsed, seconds: 5, allDone: false, untilDone: false, ...extra });
  assert.equal(MIN_VIDEO_FRAMES, 5);

  // a fast device: 60 frames per second, so the time alone decides
  assert.equal(stop(600, 5), true);
  assert.equal(stop(599, 4.99), false);
  assert.equal(stop(300, 2, { allDone: true }), false, 'a fixed length is kept even when the sort is done');

  // "until the sort is done": the sort is paced to fill the estimated length
  assert.equal(stop(360, 1.5, { untilDone: true, allDone: true }), true);
  assert.equal(stop(360, 0.5, { untilDone: true, allDone: true }), false, 'not before the first second');
  assert.equal(stop(300, 4.9, { untilDone: true, allDone: false }), false);
  assert.equal(stop(300, 7, { untilDone: true, allDone: false }), true, 'safety net: two seconds past the estimate');

  // a slow device: one frame in six seconds must not end the recording
  assert.equal(stop(1, 6), false);
  assert.equal(stop(4, 9), false);
  assert.equal(stop(5, 9), true);
  assert.equal(stop(1, 29.9), false);
  assert.equal(stop(2, 30), true, 'three times the length plus 15 s is the limit');
  assert.equal(stop(1, 19.9, { untilDone: true, allDone: true }), false);
  assert.equal(stop(2, 30, { untilDone: true, allDone: true }), true, 'even when the sort is already done');

  // a longer video gets a proportionally longer grace period
  assert.equal(shouldStopRecording({ frames: 2, elapsed: 60, seconds: 20 }), false);
  assert.equal(shouldStopRecording({ frames: 2, elapsed: 75, seconds: 20 }), true);
});

test('fitRate paces the remaining work into the time that is left', () => {
  assert.equal(fitRate(1000, 10), 100);
  assert.equal(fitRate(300, 3.7), 300 / 3.7);
  assert.equal(fitRate(1000, 0), 2000, 'never less than half a second');
  assert.equal(fitRate(1000, -5), 2000);
  assert.equal(fitRate(1000, 0.1, 1), 1000, 'the minimum can be a whole second');
  assert.equal(fitRate(0, 10), 1, 'nothing left: one operation per second');
  assert.equal(fitRate(10, 1e9), 1);
  assert.ok(Number.isFinite(fitRate(3_000_000, 5)));
});

test('pickMimeType prefers MP4, then WebM with an explicit codec', () => {
  const all = [MP4, MP4_BASELINE, WEBM_VP8, WEBM_VP9, 'video/webm'];
  assert.equal(pickMimeType({ isTypeSupported: (m) => all.includes(m) }), MP4);
  assert.equal(pickMimeType({ isTypeSupported: (m) => m === MP4_BASELINE || m === WEBM_VP9 }), MP4_BASELINE);
  assert.equal(pickMimeType({ isTypeSupported: (m) => m === WEBM_VP8 || m === WEBM_VP9 }), WEBM_VP8);
  assert.equal(pickMimeType({ isTypeSupported: (m) => m === WEBM_VP9 }), WEBM_VP9);
  assert.equal(pickMimeType({ isTypeSupported: (m) => m === 'video/webm' }), 'video/webm');
  // plain "video/mp4" is never chosen: Chromium without H.264 reports it as
  // supported and then records an empty file
  assert.equal(pickMimeType({ isTypeSupported: (m) => m === 'video/mp4' || m === 'video/webm' }), 'video/webm');
});

test('pickMimeType handles missing or throwing recorders', () => {
  assert.equal(pickMimeType(null), null);
  assert.equal(pickMimeType({}), null);
  assert.equal(pickMimeType({ isTypeSupported: () => false }), '', 'the browser default');
  assert.equal(pickMimeType({ isTypeSupported: (m) => m === 'boom' || m === WEBM_VP9 }), WEBM_VP9);
});

test('recording a canvas with sound gives a blob', async () => {
  await withRecorder([MP4], async () => {
    assert.equal(VideoRecorder.isSupported(), true);
    const canvas = fakeCanvas();
    const rec = new VideoRecorder(canvas, { audioStream, fps: 30 });
    assert.equal(canvas.captured, 30);
    assert.equal(rec.mime, MP4);
    assert.deepEqual(canvas.stream.tracks, [canvas.videoTrack, audioTrack]);
    const inner = FakeRecorder.instances[0];
    assert.equal(inner.options.mimeType, MP4);
    assert.equal(inner.options.videoBitsPerSecond, 8_000_000);

    assert.equal(rec.state, 'idle');
    rec.start();
    assert.equal(rec.state, 'recording');
    assert.equal(inner.started, 250);

    const { blob, mime, ext } = await rec.stop();
    assert.equal(rec.state, 'done');
    assert.equal(mime, MP4);
    assert.equal(ext, 'mp4');
    assert.equal(blob.type, MP4);
    assert.equal(blob.size, 4600, 'empty chunks are skipped');
    assert.equal(canvas.videoTrack.stopped, true, 'the canvas track is released');
  });
});

test('recording without sound, with a WebM fallback and custom settings', async () => {
  await withRecorder([WEBM_VP8], async () => {
    const canvas = fakeCanvas();
    const rec = new VideoRecorder(canvas, { videoBitsPerSecond: 2_000_000 });
    assert.equal(rec.mime, WEBM_VP8);
    assert.deepEqual(canvas.stream.tracks, [canvas.videoTrack]);
    const inner = FakeRecorder.instances[0];
    assert.equal(inner.options.videoBitsPerSecond, 2_000_000);
    assert.equal(inner.options.mimeType, WEBM_VP8);
    rec.start(1000);
    assert.equal(inner.started, 1000);
    const { ext, mime } = await rec.stop();
    assert.equal(ext, 'webm');
    assert.equal(mime, WEBM_VP8);
  });
});

test('the browser default is used when no candidate is supported', async () => {
  await withRecorder([], async () => {
    const rec = new VideoRecorder(fakeCanvas());
    assert.equal(rec.mime, '');
    const inner = FakeRecorder.instances[0];
    assert.equal('mimeType' in inner.options, false);
    rec.start();
    const { mime, ext } = await rec.stop();
    assert.equal(mime, 'video/webm', 'whatever the browser reports');
    assert.equal(ext, 'webm');
  });
});

test('stopping a recorder that is not running fails', async () => {
  await withRecorder([WEBM_VP8], async () => {
    const rec = new VideoRecorder(fakeCanvas());
    await assert.rejects(rec.stop(), /not running/);
    rec.start();
    await rec.stop();
    await assert.rejects(rec.stop(), /not running/);
  });
});

test('a recorder error is passed on', async () => {
  await withRecorder([WEBM_VP8], async () => {
    const rec = new VideoRecorder(fakeCanvas());
    rec.start();
    const inner = FakeRecorder.instances[0];
    const failure = new Error('disk full');
    inner.stop = function stop() {
      this.onerror({ error: failure });
    };
    await assert.rejects(rec.stop(), (err) => err === failure);
  });
});

test('isSupported is false without MediaRecorder or captureStream', () => {
  assert.equal(VideoRecorder.isSupported(), false);
  withRecorder([WEBM_VP8], () => {
    assert.equal(VideoRecorder.isSupported(), true);
    delete globalThis.HTMLCanvasElement.prototype.captureStream;
    assert.equal(VideoRecorder.isSupported(), false);
  });
});

test('the frame has room for one to nine racers, and no caption ever covers a sorting', () => {
  assert.deepEqual(VIDEO_STATS, ['comparisons', 'swaps', 'writes', 'reads', 'ops', 'rate', 'time', 'complexity']);
  const hit = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
  for (let count = 1; count <= 9; count++) {
    const regions = videoRegions(count);
    assert.equal(regions.length, count);
    for (const [k, r] of regions.entries()) {
      for (const [x, y, w, h] of [r.box, r.cap]) {
        assert.ok(Number.isInteger(x) && Number.isInteger(y) && Number.isInteger(w) && Number.isInteger(h), 'whole pixels');
        assert.ok(w > 100 && h > 60, `count ${count}: ${w}×${h}`);
        // inside the frame, below the header and above the footer
        assert.ok(x >= VIDEO_AREA.x && y >= VIDEO_AREA.y, `count ${count}: ${x},${y}`);
        assert.ok(x + w <= VIDEO_WIDTH - VIDEO_AREA.x, `count ${count}: right edge ${x + w}`);
        assert.ok(y + h <= VIDEO_AREA.y + VIDEO_AREA.h, `count ${count}: bottom edge ${y + h}`);
      }
      // the caption sits right under its own box and is as wide as the box
      assert.equal(r.cap[0], r.box[0]);
      assert.equal(r.cap[2], r.box[2]);
      assert.ok(r.cap[1] >= r.box[1] + r.box[3] && r.cap[1] <= r.box[1] + r.box[3] + 20, `count ${count}: caption of ${k}`);
      // and it is tall enough for its title and all rows of numbers
      const rows = Math.ceil(VIDEO_STATS.length / r.cols);
      assert.ok(r.cap[3] >= (r.title ? r.titleH : 0) + rows * (r.label + r.value), `count ${count}: caption height`);
      assert.ok(r.label > 0 && r.value > r.label);
      for (let j = k + 1; j < count; j++) {
        const o = regions[j];
        assert.ok(!hit(r.box, o.box), `count ${count}: boxes ${k} and ${j}`);
        assert.ok(!hit(r.cap, o.cap), `count ${count}: captions ${k} and ${j}`);
        assert.ok(!hit(r.box, o.cap) && !hit(o.box, r.cap), `count ${count}: box ${k} and caption ${j}`);
      }
    }
  }
  // one racer gets the whole width, two are stacked, a row that is not full is centred
  assert.deepEqual(videoRegions(1)[0].box, [40, 379, 1000, 1160]);
  assert.equal(videoRegions(1)[0].title, false);
  assert.equal(videoRegions(2)[0].box[2], 1000);
  assert.ok(videoRegions(2)[1].box[1] > videoRegions(2)[0].cap[1]);
  const three = videoRegions(3);
  assert.equal(three[0].box[2], 490);
  assert.equal(three[2].box[0], 295, 'the third racer is centred under the first two');
  assert.equal(videoRegions(4)[3].box[0], 550);
  const five = videoRegions(5);
  assert.equal(five[0].box[2], 320);
  assert.equal(five[3].box[0], 210, 'the last two of five are centred');
  const nine = videoRegions(9);
  assert.equal(nine[8].box[1] > nine[5].box[1] && nine[5].box[1] > nine[2].box[1], true, 'three rows of three');
  assert.equal(nine[8].box[0], 720);
  // junk counts
  for (const junk of [0, -3, NaN, undefined, null, 'x']) assert.equal(videoRegions(junk).length, 1, String(junk));
  assert.equal(videoRegions(2.7).length, 2);
  assert.equal(videoRegions('4').length, 4);
});
