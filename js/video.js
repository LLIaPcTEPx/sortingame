/**
 * Video export: records a canvas (plus, optionally, the sound stream) with
 * `MediaRecorder`. Everything happens in the browser, there is no watermark
 * and no upload.
 *
 * @module video
 */

export const VIDEO_WIDTH = 1080;
export const VIDEO_HEIGHT = 1920;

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
