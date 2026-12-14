'use strict';

const maximumPreviewBytes = 128 * 1024;

// One bounded JPEG and small motion samples from the same camera connection.
class CameraFrameCache {
  constructor({now = Date.now, maximumBytes = 512 * 1024} = {}) {
    this.now = now;
    this.maximumBytes = maximumBytes;
    this.frames = new Map();
    this.previews = new Map();
    this.listeners = new Map();
    this.jpegListeners = new Map();
  }

  snapshot(cameraId, jpeg) {
    if (!Buffer.isBuffer(jpeg) || jpeg.length < 4 || jpeg.length > this.maximumBytes ||
        jpeg[0] !== 255 || jpeg[1] !== 216 || jpeg.at(-2) !== 255 || jpeg.at(-1) !== 217) return;
    this.frames.set(cameraId, {jpeg: Buffer.from(jpeg), capturedAtMillis: this.now()});
    for (const receive of this.jpegListeners.get(cameraId) || []) receive(jpeg);
  }

  subscribeJpeg(cameraId, receive) {
    const listeners = this.jpegListeners.get(cameraId) || new Set();
    listeners.add(receive);
    this.jpegListeners.set(cameraId, listeners);
    return () => {
      listeners.delete(receive);
      if (!listeners.size && this.jpegListeners.get(cameraId) === listeners) {
        this.jpegListeners.delete(cameraId);
      }
    };
  }

  read(cameraId, atMillis = this.now()) {
    const frame = this.frames.get(cameraId);
    return frame && Math.abs(frame.capturedAtMillis - atMillis) <= 3000 &&
      this.now() - frame.capturedAtMillis <= 3000 ? frame : null;
  }

  preview(cameraId, jpeg) {
    if (Buffer.isBuffer(jpeg) && jpeg.length >= 4 && jpeg.length <= maximumPreviewBytes) {
      this.previews.set(cameraId, {jpeg: Buffer.from(jpeg), capturedAtMillis: this.now()});
    }
  }

  readPreview(cameraId) {
    const frame = this.previews.get(cameraId);
    return frame && this.now() - frame.capturedAtMillis <= 3000 ? frame : null;
  }

  sample(cameraId, frame, jpeg) {
    for (const listener of this.listeners.get(cameraId) || []) listener.onFrame(frame, jpeg);
  }

  lost(cameraId) {
    this.frames.delete(cameraId);
    this.previews.delete(cameraId);
    for (const listener of this.listeners.get(cameraId) || []) listener.onExit();
  }

  motionSource(cameraId, input, callbacks, ensure) {
    let closed = false;
    return {
      start: () => {
        if (closed) return;
        const listeners = this.listeners.get(cameraId) || new Set();
        listeners.add(callbacks);
        this.listeners.set(cameraId, listeners);
        Promise.resolve().then(() => ensure(input)).catch(() => {
          if (!closed) callbacks.onExit();
        });
      },
      stop: async () => {
        closed = true;
        this.listeners.get(cameraId)?.delete(callbacks);
        if (!this.listeners.get(cameraId)?.size) this.listeners.delete(cameraId);
      },
    };
  }
}

// The identical 2 fps FFmpeg filters emit one sample and one photo per frame,
// but OS pipes can be read in either order. Never attach a neighbouring photo.
class MotionFramePairs {
  constructor(onFrame) {
    this.onFrame = onFrame;
    this.samples = new Map();
    this.photos = new Map();
    this.sampleIndex = 0;
    this.photoIndex = 0;
  }

  sample(frame) {
    const index = this.sampleIndex++;
    this.samples.set(index, frame);
    this.drain();
  }

  photo(jpeg) {
    this.photos.set(this.photoIndex++, jpeg);
    if (this.photos.size > 4) this.photos.delete(this.photos.keys().next().value);
    this.drain();
  }

  drain() {
    for (const [index, frame] of this.samples) {
      if (index >= this.photoIndex && this.samples.size <= 4) break;
      this.samples.delete(index);
      const jpeg = this.photos.get(index);
      this.photos.delete(index);
      this.onFrame(frame, jpeg);
    }
  }
}

class JpegFrameParser {
  constructor(onFrame, maximumBytes = maximumPreviewBytes, onSkipped = () => {}) {
    this.onSkipped = onSkipped;
    this.onFrame = onFrame;
    this.maximumBytes = maximumBytes;
    this.pending = Buffer.alloc(0);
  }

  add(bytes) {
    this.pending = Buffer.concat([this.pending, bytes]);
    for (;;) {
      const start = this.pending.indexOf(Buffer.from([255, 216]));
      if (start < 0) {
        this.pending = this.pending.subarray(-1);
        return;
      }
      if (start) this.pending = this.pending.subarray(start);
      const end = this.pending.indexOf(Buffer.from([255, 217]), 2);
      if (end < 0) break;
      if (end + 2 <= this.maximumBytes) this.onFrame(Buffer.from(this.pending.subarray(0, end + 2)));
      else this.onSkipped();
      this.pending = this.pending.subarray(end + 2);
    }
    if (this.pending.length > this.maximumBytes) {
      this.onSkipped();
      this.pending = Buffer.alloc(0);
    }
  }
}

module.exports = {CameraFrameCache, JpegFrameParser, MotionFramePairs};
