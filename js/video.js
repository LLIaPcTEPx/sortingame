/**
 * Video export: records a canvas (plus, optionally, the sound stream) with
 * `MediaRecorder`. Everything happens in the browser, there is no watermark
 * and no upload.
 *
 * @module video
 */

export const VIDEO_WIDTH = 1080;
export const VIDEO_HEIGHT = 1920;

/** The numbers under a racer in the video: the ones on the page plus the pace and the complexity. */
export const VIDEO_STATS = ['comparisons', 'swaps', 'writes', 'reads', 'ops', 'rate', 'time', 'complexity'];

/** The part of the frame racers may use: below the header, above the footer. */
export const VIDEO_AREA = Object.freeze({ x: 40, y: 300, w: 1000, h: 1480 });

/**
 * How the caption under a racer is laid out. `statCols` columns of numbers,
 * a title line or not, and the gaps around the box of the animation.
 */
const CAPTIONS = {
  single: { statCols: 4, title: false, titleSize: 0, titleH: 0, label: 24, value: 34, rowPad: 14, boxGap: 18, rowGap: 0, aspect: 1.16 },
  pair: { statCols: 4, title: true, titleSize: 30, titleH: 40, label: 20, value: 26, rowPad: 12, boxGap: 14, rowGap: 34, aspect: 0.6 },
  quad: { statCols: 4, title: true, titleSize: 26, titleH: 36, label: 17, value: 22, rowPad: 10, boxGap: 14, rowGap: 38, aspect: 1.15 },
  crowd: { statCols: 3, title: true, titleSize: 24, titleH: 32, label: 14, value: 18, rowPad: 8, boxGap: 12, rowGap: 16, aspect: 1.2 },
};

/**
 * Where every racer goes in the 1080×1920 frame — one, two, three or up to
 * nine of them.
 *
 * A racer gets a box for the animation and a strip under it for its caption,
 * so that no text is ever drawn over the sorting itself. The header (title,
 * subtitle) and the footer (progress bar, brand) keep clear of the boxes too.
 * A row that is not full (3 or 5 racers in two columns, 7 or 8 in three) is
 * centred.
 *
 * @param {number} count how many racers are recorded
 * @returns {{box: number[], cap: number[], cols: number, title: boolean, titleSize: number, titleH: number, label: number, value: number, rowPad: number}[]}
 */
export function videoRegions(count) {
  const n = Math.max(1, Math.floor(Number(count)) || 1);
  const cols = n <= 2 ? 1 : n <= 4 ? 2 : 3;
  const rows = Math.ceil(n / cols);
  const spec = n === 1 ? CAPTIONS.single : n === 2 ? CAPTIONS.pair : cols === 2 ? CAPTIONS.quad : CAPTIONS.crowd;
  const capH = spec.titleH + Math.ceil(VIDEO_STATS.length / spec.statCols) * (spec.label + spec.value + spec.rowPad);
  const gapX = cols === 1 ? 0 : 20;
  const boxW = Math.floor((VIDEO_AREA.w - gapX * (cols - 1)) / cols);
  const free = VIDEO_AREA.h - rows * (spec.boxGap + capH) - (rows - 1) * spec.rowGap;
  const boxH = Math.floor(Math.min(free / rows, boxW * spec.aspect));
  const used = rows * (boxH + spec.boxGap + capH) + (rows - 1) * spec.rowGap;
  const top = VIDEO_AREA.y + Math.floor((VIDEO_AREA.h - used) / 2);
  const regions = [];
  for (let k = 0; k < n; k++) {
    const row = Math.floor(k / cols);
    const inRow = row === rows - 1 ? n - cols * (rows - 1) : cols;
    const pos = k - cols * row;
    const rowW = inRow * boxW + (inRow - 1) * gapX;
    const x = VIDEO_AREA.x + Math.floor((VIDEO_AREA.w - rowW) / 2) + pos * (boxW + gapX);
    const y = top + row * (boxH + spec.boxGap + capH + spec.rowGap);
    regions.push({
      box: [x, y, boxW, boxH],
      cap: [x, y + boxH + spec.boxGap, boxW, capH],
      cols: spec.statCols,
      title: spec.title,
      titleSize: spec.titleSize,
      titleH: spec.titleH,
      label: spec.label,
      value: spec.value,
      rowPad: spec.rowPad,
    });
  }
  return regions;
}

// Only formats with an explicit codec: browsers that report plain "video/mp4"
// as supported but cannot encode H.264 (Chromium without proprietary codecs)
// happily start such a recorder and then produce an empty file.
const MIME_CANDIDATES = [
  'video/mp4;codecs=avc1.640028,mp4a.40.2',
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/webm;codecs=vp8,opus',
  'video/webm;codecs=vp9,opus',
  'video/webm',
];

/** Best supported container/codec, `''` for the browser default, `null` when unsupported. */
export function pickMimeType(recorder = globalThis.MediaRecorder) {
  if (!recorder || typeof recorder.isTypeSupported !== 'function') return null;
  for (const mime of MIME_CANDIDATES) {
    try {
      if (recorder.isTypeSupported(mime)) return mime;
    } catch {
      /* keep looking */
    }
  }
  return '';
}

/** Frames that have to reach the file before a recording may stop. */
export const MIN_VIDEO_FRAMES = 5;

/**
 * Operations per second that make `remaining` operations take `secondsLeft`
 * seconds — the pace of an automatic recording. Never less than one second's
 * worth of time is used, so a sort that is already late does not explode.
 *
 * @param {number} remaining   operations the slowest racer still has to do
 * @param {number} secondsLeft seconds left for them
 * @param {number} [minSeconds]
 */
export function fitRate(remaining, secondsLeft, minSeconds = 0.5) {
  return Math.max(1, remaining / Math.max(minSeconds, secondsLeft));
}

/**
 * Whether a recording may stop now.
 *
 * A slow device may draw only a handful of frames in the requested time, and a
 * recording that is stopped after one frame comes out empty. So keep going
 * until a few frames are in the file — but never much longer than asked.
 *
 * @param {object} state
 * @param {number} state.frames     frames drawn so far
 * @param {number} state.elapsed    seconds since the recording started
 * @param {number} state.seconds    length of the video in seconds
 * @param {boolean} [state.allDone] whether every sort has finished
 * @param {boolean} [state.untilDone] "until the sort is done" instead of a fixed length
 */
export function shouldStopRecording({ frames, elapsed, seconds, allDone = false, untilDone = false }) {
  const enough = frames >= MIN_VIDEO_FRAMES || elapsed >= seconds * 3 + 15;
  if (!enough) return false;
  if (!untilDone) return elapsed >= seconds;
  // the sort is paced to fill the estimated length; two extra seconds are a safety net
  return (allDone && elapsed > 1) || elapsed >= seconds + 2;
}

export class VideoRecorder {
  static isSupported() {
    return (
      typeof MediaRecorder !== 'undefined' &&
      typeof HTMLCanvasElement !== 'undefined' &&
      typeof HTMLCanvasElement.prototype.captureStream === 'function'
    );
  }

  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} [opts]
   * @param {MediaStream} [opts.audioStream]
   * @param {number} [opts.fps]
   * @param {number} [opts.videoBitsPerSecond]
   */
  constructor(canvas, opts = {}) {
    const { audioStream = null, fps = 60, videoBitsPerSecond = 8_000_000 } = opts;
    const stream = canvas.captureStream(fps);
    if (audioStream) {
      for (const track of audioStream.getAudioTracks()) stream.addTrack(track);
    }
    this.stream = stream;
    this.mime = pickMimeType();
    const options = { videoBitsPerSecond };
    if (this.mime) options.mimeType = this.mime;
    this.rec = new MediaRecorder(stream, options);
    this.chunks = [];
    this.rec.ondataavailable = (e) => {
      if (e.data && e.data.size) this.chunks.push(e.data);
    };
    this.state = 'idle';
  }

  start(timeslice = 250) {
    this.rec.start(timeslice);
    this.state = 'recording';
  }

  /** @returns {Promise<{blob: Blob, mime: string, ext: string}>} */
  stop() {
    return new Promise((resolve, reject) => {
      if (this.state !== 'recording') {
        reject(new Error('recorder is not running'));
        return;
      }
      this.rec.onstop = () => {
        const mime = this.rec.mimeType || this.mime || 'video/webm';
        this.state = 'done';
        resolve({
          blob: new Blob(this.chunks, { type: mime }),
          mime,
          ext: mime.includes('mp4') ? 'mp4' : 'webm',
        });
      };
      this.rec.onerror = (e) => reject(e.error || new Error('recording failed'));
      this.rec.stop();
      for (const track of this.stream.getVideoTracks()) track.stop();
    });
  }
}
