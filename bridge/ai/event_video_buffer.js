'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {randomUUID} = require('node:crypto');
const {privateEndpoint} = require('../camera_endpoint_recovery');
const {feedMjpeg} = require('../mjpeg_input');
const {JpegFrameParser, MotionFramePairs} = require('../camera_frame_cache');

const MAX_SEGMENT_DURATION_SECONDS = 6;
const SEGMENT_OVERLAP_TOLERANCE_SECONDS = 0.15;
const SEGMENT_GAP_TOLERANCE_SECONDS = 0.5;

function ffmpegFailure(message, error) {
  // Child-process errors can contain spawn arguments, including a camera URL.
  const code = error?.code;
  return new Error(typeof code === 'string' && /^[A-Z][A-Z0-9_]{0,20}$/.test(code)
    ? `${message} (${code}).` : `${message}.`);
}

function buildBufferArguments({input, realtimeInput = true, emitFrames = false}) {
  if (typeof input !== 'string' || !input.trim() || /[\r\n\0]/.test(input)) {
    throw new TypeError('Nieprawidłowe źródło nagrania.');
  }
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y'];
  if (/^rtsps?:\/\//i.test(input)) args.push('-rtsp_transport', 'tcp');
  else if (input.startsWith('http://')) {
    args.push('-protocol_whitelist', 'pipe', '-f', 'mpjpeg', '-use_wallclock_as_timestamps', '1');
    input = 'pipe:0';
  } else if (realtimeInput) args.push('-re');
  const result = [...args, '-i', input, '-map', '0:v:0', '-an',
    '-vf', "fps=10,scale=w='min(1280,iw)':h='min(720,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
    '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency',
    '-pix_fmt', 'yuv420p', '-b:v', '1200k', '-maxrate', '1500k', '-bufsize', '3000k',
    '-threads', '1', '-g', '20', '-keyint_min', '20', '-sc_threshold', '0',
    '-force_key_frames', 'expr:gte(t,n_forced*2)',
    '-progress', 'pipe:1', '-nostats', '-f', 'segment', '-segment_time', '2',
    '-segment_time_delta', '0.05', '-segment_format', 'mp4', '-reset_timestamps', '1',
    '-segment_list', 'index.csv', '-segment_list_type', 'csv',
    '-segment_list_size', '12', '-segment_list_flags', '+live',
    '-segment_wrap', '16', 'segment_%02d.mp4'];
  if (emitFrames) result.push(
    '-map', '0:v:0', '-an', '-vf', "fps=2,scale=w='min(640,iw)':h='min(640,ih)':force_original_aspect_ratio=decrease",
    '-c:v', 'mjpeg', '-q:v', '7', '-threads', '1', '-f', 'image2pipe', 'pipe:3',
    '-map', '0:v:0', '-an', '-vf', 'fps=2,scale=64:36',
    '-pix_fmt', 'gray', '-threads', '1', '-f', 'rawvideo', 'pipe:4',
    '-map', '0:v:0', '-an', '-vf', "fps=2,scale=w='min(960,iw)':h=-2",
    '-c:v', 'mjpeg', '-q:v', '3', '-threads', '1', '-f', 'image2pipe', 'pipe:5',
  );
  return result;
}

function parseSegmentIndexRows(text, recoverTimeline) {
  const result = [];
  let timelineDiscontinuity = false;
  let resetMarker = null;
  const priorRows = [];
  for (const line of text.trim().split(/\r?\n/)) {
    if (!line) continue;
    const match = /^(segment_(\d{2})\.mp4),(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)$/.exec(line);
    if (!match || Number(match[2]) >= 16) throw new Error('Uszkodzony indeks bufora nagrania.');
    const start = Number(match[3]);
    const end = Number(match[4]);
    if (end <= start || end - start > MAX_SEGMENT_DURATION_SECONDS) {
      throw new Error('Nieprawidłowe czasy segmentów nagrania.');
    }
    if (result.length) {
      const difference = start - result.at(-1).end;
      const overlaps = difference < -SEGMENT_OVERLAP_TOLERANCE_SECONDS;
      const hasGap = difference > SEGMENT_GAP_TOLERANCE_SECONDS;
      if (overlaps || (recoverTimeline && hasGap)) {
        if (!recoverTimeline) {
          throw new Error('Nieprawidłowe czasy segmentów nagrania.');
        }
        // A backward reset starts a new timeline. A forward gap can still
        // leave valid footage on either side within the same timeline.
        if (overlaps) {
          resetMarker = `${result.at(-1).end}:${start}`;
          priorRows.length = 0;
        } else {
          priorRows.push(...result);
        }
        result.length = 0;
        timelineDiscontinuity = true;
      }
    }
    result.push({filename: match[1], start, end});
  }
  if (result.length + priorRows.length > 12) throw new Error('Indeks bufora przekroczył limit.');
  return {rows: result, priorRows, resetMarker, timelineDiscontinuity};
}

function parseSegmentIndex(text) {
  return parseSegmentIndexRows(text, false).rows;
}

function parseLiveSegmentIndex(text) {
  return parseSegmentIndexRows(text, true);
}

class EventVideoBuffer {
  constructor({input, directory, workDirectory, prebufferSeconds = 5,
    postbufferSeconds = 10, onCapture = () => {}, onError = () => {},
    onCancelled = () => {}, now = Date.now, ffmpegPath = process.env.FFMPEG_PATH || 'ffmpeg',
    spawnProcess = spawn, realtimeInput = true, emitFrames = false,
    onSample = () => {}, onSnapshot = () => {}, onPreview = () => {}, onSourceExit = () => {}}) {
    if (!directory || !workDirectory || !Number.isFinite(prebufferSeconds) ||
        prebufferSeconds < 0 || prebufferSeconds > 5 || !Number.isFinite(postbufferSeconds) ||
        postbufferSeconds < 1 || postbufferSeconds > 10) throw new TypeError('Nieprawidłowe opcje bufora.');
    buildBufferArguments({input, realtimeInput});
    Object.assign(this, {input, directory, workDirectory, prebufferSeconds,
      postbufferSeconds, onCapture, onError, onCancelled, now, ffmpegPath, spawnProcess, realtimeInput,
      emitFrames, onSample, onSnapshot, onPreview, onSourceExit});
    this.running = false;
    this.originMillis = null;
    this.latestMediaSeconds = 0;
    this._lastSegmentAt = 0;
    this._capture = null;
    this._io = Promise.resolve();
    this._timer = null;
    this._child = null;
    this._stopping = false;
    this._exit = null;
    this._terminationErrorReported = false;
    this._resetMarker = null;
  }

  async start() {
    const httpInput = this.input.startsWith('http://');
    const uri = httpInput ? privateEndpoint(this.input) : null;
    if (httpInput && !uri) throw new Error('Nieprawidłowy adres MJPEG.');
    const stdin = uri ? 'pipe' : 'ignore';
    await fs.mkdir(this.directory, {recursive: true, mode: 0o700});
    await fs.mkdir(this.workDirectory, {recursive: true, mode: 0o700});
    this.running = true;
    this._lastSegmentAt = this.now();
    this._terminationErrorReported = false;
    const child = this.spawnProcess(this.ffmpegPath,
      buildBufferArguments(this), {cwd: this.directory,
        stdio: this.emitFrames ? [stdin, 'pipe', 'pipe', 'pipe', 'pipe', 'pipe'] :
          [stdin, 'pipe', 'pipe'], windowsHide: true});
    this._child = child;

    const reportTermination = (message, error) => {
      if (this._terminationErrorReported || this._stopping) return;
      this._terminationErrorReported = true;
      this._notify(this.onError, ffmpegFailure(message, error));
    };
    // Broken Windows stdio pipes may emit their own errors after spawn fails.
    // Wait for the process error when there is no pid, and close a live broken
    // producer so the monitor can reconnect without taking down the Bridge.
    const stdio = new Set([child.stdout, child.stderr, ...(child.stdio ?? [])]);
    for (const pipe of stdio) {
      pipe?.on('error', (error) => {
        if (!child.pid || this._stopping || this._terminationErrorReported) return;
        reportTermination('Utracono połączenie z FFmpeg bufora', error);
        child.kill('SIGTERM');
      });
    }
    if (uri) feedMjpeg(uri, child);
    // Drain FFmpeg diagnostics without logging the camera URL or credentials.
    child.stdout?.on('data', () => {});
    child.stderr?.on('data', () => {});
    if (this.emitFrames) {
      const parser = new JpegFrameParser((jpeg) => this._notify(this.onPreview, jpeg));
      const pairs = new MotionFramePairs((frame, jpeg) => this._notify(this.onSample, frame, jpeg));
      const photo = new JpegFrameParser((jpeg) => {
        this._notify(this.onSnapshot, jpeg);
        pairs.photo(jpeg);
      }, 512 * 1024, () => pairs.photo(null));
      child.stdio?.[5]?.on('data', (bytes) => photo.add(bytes));
      child.stdio?.[3]?.on('data', (bytes) => parser.add(bytes));
      let pending = Buffer.alloc(0);
      child.stdio?.[4]?.on('data', (bytes) => {
        pending = Buffer.concat([pending, bytes]);
        while (pending.length >= 64 * 36) {
          const frame = Buffer.from(pending.subarray(0, 64 * 36));
          pending = pending.subarray(64 * 36);
          pairs.sample(frame);
        }
      });
    }
    this._exit = new Promise((resolve) => {
      child.once('error', (error) => {
        this.running = false;
        reportTermination('Nie udało się uruchomić FFmpeg nagrania', error);
        // Node still emits 'close' after spawn failure and stdio cleanup.
      });
      child.once('close', (code) => {
        this.running = false;
        this._notify(this.onSourceExit);
        if (this._timer) clearInterval(this._timer);
        this._timer = null;
        if (!this._stopping) {
          this._io = this._io.then(() => this._poll(true)).catch((error) => this._cancel(error));
          if (code !== 0) reportTermination('Strumień bufora nagrania zakończył pracę');
        }
        resolve();
      });
    });
    this._timer = setInterval(() => {
      this._io = this._io.then(() => this._poll()).catch((error) => this._cancel(error));
    }, 250);
    this._timer.unref?.();
  }

  capture({externalEventId, occurredAtMillis}) {
    if (!this.running || this._stopping) return 'unavailable';
    if (this._capture) return 'coalesced';
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(externalEventId) || !Number.isSafeInteger(occurredAtMillis) ||
        Math.abs(this.now() - occurredAtMillis) > 5000) return 'late';
    const capture = {externalEventId, occurredAtMillis, createdAtMillis: this.now(),
      directory: path.join(this.workDirectory, randomUUID()), parts: [], copied: new Set(),
      originMillis: this.originMillis, mediaAtRequest: this.latestMediaSeconds};
    this._capture = capture;
    this._io = this._io.then(async () => {
      await fs.mkdir(capture.directory, {recursive: true, mode: 0o700});
      capture.ready = true;
      await this._poll();
    }).catch((error) => this._cancel(error));
    return 'queued';
  }

  async _poll(force = false) {
    if (this._stopping) return;
    let rows, resetMarker, timelineDiscontinuity;
    try {
      const parsed = parseLiveSegmentIndex(
        await fs.readFile(path.join(this.directory, 'index.csv'), 'utf8'));
      rows = [...parsed.priorRows, ...parsed.rows];
      ({resetMarker, timelineDiscontinuity} = parsed);
    } catch (error) {
      if (error.code !== 'ENOENT') {
        // FFmpeg can briefly expose an incomplete CSV while closing a segment.
        if (force) await this._finishCapture();
        else this._stopStalledBuffer();
        return;
      }
      rows = [];
    }
    // A previous poll may finish reading the index before the queued mkdir.
    if (this._capture && !this._capture.ready) return;
    if (rows.length) {
      const latest = rows.at(-1).end;
      const previousOrigin = this.originMillis;
      const clockJump = previousOrigin !== null && (
        latest < this.latestMediaSeconds - SEGMENT_OVERLAP_TOLERANCE_SECONDS ||
        (resetMarker && resetMarker !== this._resetMarker) ||
        (timelineDiscontinuity &&
          previousOrigin + latest * 1000 > this.now() + MAX_SEGMENT_DURATION_SECONDS * 1000));
      if (clockJump) {
        // Only use parts already copied from the old timeline before rebasing.
        await this._finishCapture();
        this.originMillis = null;
        this.latestMediaSeconds = 0;
        rows = rows.slice(rows.findLastIndex((row, i) => i === 0 ||
          row.start - rows[i - 1].end > SEGMENT_GAP_TOLERANCE_SECONDS));
      }
      this._resetMarker = resetMarker || this._resetMarker;
      if (this.originMillis === null || latest > this.latestMediaSeconds) {
        const observedAt = this.now();
        // Keep the mapping close to live video. RTSP media time and the PC
        // clock can drift apart after the first segment of a long session.
        this.originMillis = observedAt - latest * 1000;
        this._lastSegmentAt = observedAt;
      }
      this.latestMediaSeconds = latest;
    }
    const capture = this._capture;
    if (capture && this.originMillis !== null) {
      // Each recording keeps its original estimate while later segments arrive.
      capture.originMillis ??= this.originMillis;
      const trigger = (capture.occurredAtMillis - capture.originMillis) / 1000;
      const start = Math.max(0, trigger - this.prebufferSeconds);
      const end = trigger + this.postbufferSeconds;
      for (const row of rows) {
        if (row.end <= start || row.start >= end || capture.copied.has(row.start)) continue;
        const info = await fs.lstat(path.join(this.directory, row.filename));
        if (!info.isFile() || info.size < 100 || info.size > 1024 * 1024) {
          throw new Error('Nieprawidłowy segment bufora nagrania.');
        }
        const filename = `part_${capture.parts.length}.mp4`;
        await fs.copyFile(path.join(this.directory, row.filename), path.join(capture.directory, filename));
        capture.parts.push({...row, filename});
        capture.copied.add(row.start);
      }
      capture.parts.sort((a, b) => a.start - b.start);
      if (force || (this.latestMediaSeconds > capture.mediaAtRequest &&
          this.latestMediaSeconds >= end - 0.05) ||
          this.now() - capture.createdAtMillis > (this.postbufferSeconds + 20) * 1000) {
        await this._finishCapture();
      }
    } else if (capture && (force ||
        this.now() - capture.createdAtMillis > (this.postbufferSeconds + 20) * 1000)) {
      await this._cancel(new Error('Bufor kamery nie dostarczył nagrania.'));
    }
    this._stopStalledBuffer();
  }

  async _finishCapture() {
    const capture = this._capture;
    if (!capture) return;
    if (capture.originMillis === null) {
      await this._cancel(new Error('Bufor kamery nie dostarczył nagrania.'));
      return;
    }

    const trigger = (capture.occurredAtMillis - capture.originMillis) / 1000;
    const runs = [];
    for (const part of capture.parts) {
      const run = runs.at(-1);
      const gap = run ? part.start - run.at(-1).end : Infinity;
      if (gap > SEGMENT_OVERLAP_TOLERANCE_SECONDS ||
          gap < -SEGMENT_OVERLAP_TOLERANCE_SECONDS) runs.push([part]);
      else run.push(part);
    }
    const parts = runs.find((run) => run.some((part) =>
      part.start <= trigger && part.end > trigger));
    const first = parts?.[0];
    const start = first ? Math.max(trigger - this.prebufferSeconds, first.start) : 0;
    const end = parts ? Math.min(trigger + this.postbufferSeconds, parts.at(-1).end) : 0;
    if (!first || end - start < 1) {
      const ranges = runs.map((run) =>
        `${run[0].start.toFixed(2)}–${run.at(-1).end.toFixed(2)}`).join(', ') || 'brak';
      await this._cancel(new Error('Brak ciągłego obrazu wokół wykrycia. ' +
        `Wykrycie: ${trigger.toFixed(2)} s; fragmenty: ${ranges}; ` +
        `koniec bufora: ${this.latestMediaSeconds.toFixed(2)} s.`));
      return;
    }

    this._capture = null;
    const ready = {externalEventId: capture.externalEventId,
      occurredAtMillis: capture.occurredAtMillis, directory: capture.directory,
      parts, trimStartSeconds: start - first.start,
      durationSeconds: end - start,
      prebufferMillis: Math.min(5000, Math.max(0, Math.round((trigger - start) * 1000)))};
    try {
      Promise.resolve(this.onCapture(ready)).catch((error) => this._notify(this.onError, error));
    } catch (error) { this._notify(this.onError, error); }
  }

  _stopStalledBuffer() {
    if (this.running && this.now() - this._lastSegmentAt > 45000) {
      if (!this._terminationErrorReported) {
        this._terminationErrorReported = true;
        this._notify(this.onError, new Error('Bufor nagrania nie otrzymuje obrazu.'));
      }
      this._child?.kill('SIGTERM');
    }
  }

  async _cancel(error) {
    const capture = this._capture;
    this._capture = null;
    if (capture) {
      try {
        await fs.rm(capture.directory, {recursive: true, force: true});
      } finally {
        this._notify(this.onCancelled, capture);
      }
    }
    if (error) this._notify(this.onError, error);
  }

  async stop() {
    this._stopping = true;
    this.running = false;
    if (this._timer) clearInterval(this._timer);
    this._timer = null;
    if (this._child) {
      this._child.kill('SIGTERM');
      const kill = setTimeout(() => this._child?.kill('SIGKILL'), 2000);
      await this._exit;
      clearTimeout(kill);
    }
    await this._io;
    await this._cancel(null);
    await fs.rm(this.directory, {recursive: true, force: true});
  }

  _notify(callback, ...args) {
    try { callback(...args); } catch (_) {}
  }
}

function encodeEventClip({capture, ffmpegPath = process.env.FFMPEG_PATH || 'ffmpeg',
  signal, spawnProcess = spawn}) {
  return (async () => {
    if (signal?.aborted) throw new Error('Anulowano tworzenie nagrania.');
    const list = capture.parts.map((part) => {
      if (!/^part_\d+\.mp4$/.test(part.filename)) throw new Error('Nieprawidłowa część nagrania.');
      return `file '${part.filename}'\n`;
    }).join('');
    await fs.writeFile(path.join(capture.directory, 'parts.ffconcat'), list, {mode: 0o600});
    const filename = path.join(capture.directory, 'clip.mp4');
    await new Promise((resolve, reject) => {
      const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
        '-f', 'concat', '-safe', '1', '-i', 'parts.ffconcat',
        '-ss', capture.trimStartSeconds.toFixed(3), '-t', capture.durationSeconds.toFixed(3),
        '-map', '0:v:0', '-an', '-c:v', 'libx264', '-preset', 'veryfast',
        '-crf', '25', '-maxrate', '1500k', '-bufsize', '3000k', '-threads', '1',
        '-pix_fmt', 'yuv420p', '-movflags', '+faststart', 'clip.mp4'];
      const child = spawnProcess(ffmpegPath, args, {cwd: capture.directory,
        stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true});
      child.stderr?.on('data', () => {});
      let settled = false;
      const finish = (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        if (error) reject(error); else resolve();
      };
      const abort = () => {
        child.kill('SIGKILL');
        finish(new Error('Anulowano tworzenie nagrania.'));
      };
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        finish(new Error('Przekroczono czas tworzenia nagrania.'));
      }, 30000);
      signal?.addEventListener('abort', abort, {once: true});
      if (signal?.aborted) abort();
      child.stderr?.on('error', (error) => {
        if (!child.pid || settled) return;
        child.kill('SIGTERM');
        finish(ffmpegFailure('Utracono połączenie z FFmpeg podczas kodowania', error));
      });
      child.once('error', (error) =>
        finish(ffmpegFailure('Nie udało się uruchomić FFmpeg nagrania', error)));
      child.once('close', (code) => finish(code === 0 ? null : new Error('Nie udało się utworzyć MP4.')));
    });
    const info = await fs.stat(filename);
    if (info.size < 100 || info.size > 6 * 1024 * 1024) throw new Error('Nagranie przekroczyło limit rozmiaru.');
    return filename;
  })();
}

module.exports = {EventVideoBuffer, buildBufferArguments, parseSegmentIndex,
  parseLiveSegmentIndex, encodeEventClip};
