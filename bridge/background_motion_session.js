'use strict';

const {FfmpegFrameSource} = require('./ai/ffmpeg_frame_source');
const {resolveOnvifStreamUri} = require('./onvif_stream_resolver');

const width = 64;
const height = 36;
const count = width * height;

// Same luminance comparison and episode rules as the phone preview.
class MotionDetector {
  constructor() {
    this.deltas = new Uint16Array(511);
    this.regions = new Uint16Array(4);
    this.edges = new Uint16Array(4);
    this.reset();
  }

  reset() {
    this.baseline = null;
    this.changedFrames = 0;
    this.quietFrames = 0;
    this.inMotion = false;
  }

  add(frame) {
    if (frame.length !== count) return false;
    let low = 255;
    let high = 0;
    for (const value of frame) {
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
    if ((high < 6 || low > 249) && high - low <= 3) {
      this.reset();
      return false;
    }
    if (this.baseline == null) {
      this.baseline = frame;
      return false;
    }
    this.deltas.fill(0);
    let brightened = 0;
    let darkened = 0;
    for (let i = 0; i < count; i++) {
      const delta = frame[i] - this.baseline[i];
      this.deltas[delta + 255]++;
      if (delta >= 24) brightened++;
      if (delta <= -24) darkened++;
    }
    let bin = 0;
    let seen = this.deltas[0];
    while (seen < count / 2) seen += this.deltas[++bin];
    let upper = bin;
    if (seen === count / 2) {
      do { upper++; } while (this.deltas[upper] === 0);
    }
    const exposure = Math.trunc((bin + upper - 510) / 2);
    this.regions.fill(0);
    this.edges.fill(0);
    let changed = 0;
    for (let i = 0; i < count; i++) {
      if (Math.abs(frame[i] - this.baseline[i] - exposure) < 24) continue;
      changed++;
      const x = i % width;
      const region = (i >= count / 2 ? 2 : 0) + (x >= width / 2 ? 1 : 0);
      this.regions[region]++;
      if (x < 4 || x >= width - 4) this.edges[region]++;
    }
    const rawChanges = brightened + darkened;
    const oneDirection = rawChanges > 0 &&
      (brightened * 10 >= rawChanges * 9 || darkened * 10 >= rawChanges * 9);
    const widespread = oneDirection &&
      this.regions.every((region) => region * 100 >= (count / 4) * 35) &&
      this.edges.every((edge) => edge >= height / 2);
    const sceneCut = rawChanges * 100 >= count * 80 &&
      brightened * 100 >= count * 15 && darkened * 100 >= count * 15;
    if (changed * 100 >= count * 80 || sceneCut || widespread) {
      this.reset();
      this.baseline = frame;
      return false;
    }
    const moving = changed * 100 >= count * 7;
    if (this.inMotion) {
      this.baseline = frame;
      this.quietFrames = moving ? 0 : this.quietFrames + 1;
      if (this.quietFrames >= 3) {
        this.quietFrames = 0;
        this.inMotion = false;
      }
      return false;
    }
    if (!moving) {
      this.baseline = frame;
      this.changedFrames = 0;
      return false;
    }
    if (++this.changedFrames < 2) return false;
    this.baseline = frame;
    this.changedFrames = 0;
    this.inMotion = true;
    return true;
  }
}

class BackgroundMotionSession {
  constructor({camera, onDetection, onStatusChanged, onReason = () => {}, onInputIdle = async () => {}, now = Date.now,
    shouldDetectMotion = () => true,
    resolve = resolveOnvifStreamUri, createSource = (args) => new FfmpegFrameSource(args),
    idleMillis = 12000, retryMillis = [2000, 4000, 8000, 15000, 30000]}) {
    this.camera = camera;
    this.onDetection = onDetection;
    this.onStatusChanged = onStatusChanged;
    this.now = now;
    this.onReason = onReason;
    this.onInputIdle = onInputIdle;
    this.shouldDetectMotion = shouldDetectMotion;
    this.resolve = resolve;
    this.createSource = createSource;
    this.idleMillis = idleMillis;
    this.retryMillis = retryMillis;
    this.motion = new MotionDetector();
    this.running = false;
    this.session = null;
    this.finishWait = null;
    this.abort = null;
    this.lastEvent = null;
    this.pendingEvent = false;
    this.status = null;
    this.retryIndex = 0;
  }

  _status(status) {
    if (this.status === status) return;
    this.status = status;
    this.onStatusChanged(this.camera, status);
  }

  start() {
    if (this.session) return;
    this.running = true;
    this.abort = new AbortController();
    this.session = this._run();
  }

  async _run() {
    this._status('connecting');
    while (this.running) {
      let reason = 'stream_unavailable';
      try {
        const input = await this.resolve(this.camera, {
          timeoutMs: 3500,
          signal: this.abort.signal,
        });
        if (!this.running) break;
        await this._watch(input);
      } catch (error) {
        if (this.running) {
          const auth = /401|403|auth|credential|password/i.test(String(error.message));
          if (error?.code === 'rtsp_not_configured') {
            reason = error.code;
          } else {
            reason = auth ? 'camera_auth_required' : 'camera_unreachable';
          }
          console.warn(`[BRIDGE MOTION][${this.camera.id}] brak obrazu z kamery.`);
        }
      }
      if (!this.running) break;
      this.onReason(reason);
      this._status('reconnecting');
      const delay = this.retryMillis[this.retryIndex];
      this.retryIndex = Math.min(this.retryIndex + 1, this.retryMillis.length - 1);
      await new Promise((resolve) => {
        const timer = setTimeout(() => this.finishWait(), delay);
        this.finishWait = () => {
          clearTimeout(timer);
          this.finishWait = null;
          resolve();
        };
      });
    }
  }

  async _watch(input) {
    this.motion.reset();
    let source;
    let idle;
    let timedOut = false;
    try {
      await new Promise((resolve, reject) => {
        const finish = () => {
          if (this.finishWait !== finish) return;
          clearTimeout(idle);
          this.finishWait = null;
          resolve();
        };
        this.finishWait = finish;
        const resetIdle = () => {
          clearTimeout(idle);
          idle = setTimeout(() => { timedOut = true; finish(); }, this.idleMillis);
        };
        source = this.createSource({
          input, width, height, pixelFormat: 'gray', framesPerSecond: 2,
          onFrame: (frame, jpeg) => {
            if (!this.running || this.finishWait !== finish) return;
            resetIdle();
            this.retryIndex = 0;
            this.onReason('receiving_frames');
            this._status('online');
            this._sample(frame, jpeg);
          },
          onExit: finish,
        });
        resetIdle();
        try {
          source.start();
        } catch (error) {
          clearTimeout(idle);
          this.finishWait = null;
          reject(error);
        }
      });
    } finally {
      clearTimeout(idle);
      await source?.stop();
      if (timedOut && this.running) await this.onInputIdle();
    }
  }

  _sample(frame, jpeg) {
    if (!this.shouldDetectMotion()) {
      this.motion.reset();
      return;
    }
    if (!this.motion.add(frame)) return;
    const now = this.now();
    if (this.pendingEvent || (this.lastEvent != null && now - this.lastEvent < 30000)) {
      return;
    }
    this.pendingEvent = true;
    Promise.resolve().then(() => {
      if (!this.running || !this.shouldDetectMotion()) return;
      this.lastEvent = now;
      return this.onDetection(this.camera, {
        type: 'motion', source: 'bridge-motion', motionSample: frame, motionJpeg: jpeg,
        occurredAt: new Date(now).toISOString(),
      }, this.abort.signal);
    }).catch(() => {
      if (this.running) console.warn(`[BRIDGE MOTION][${this.camera.id}] błąd zapisu.`);
    }).finally(() => {
      this.pendingEvent = false;
    });
  }

  async stop() {
    this.running = false;
    this.abort?.abort();
    this.finishWait?.();
    await this.session;
    this.session = null;
    this._status('offline');
  }
}

module.exports = {BackgroundMotionSession, MotionDetector};
