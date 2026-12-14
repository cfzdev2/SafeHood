'use strict';

const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {randomUUID} = require('node:crypto');
const dgram = require('node:dgram');
const fs = require('node:fs/promises');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const {setTimeout: delay} = require('node:timers/promises');
const {resolveOnvifStreamUri} = require('../bridge/onvif_stream_resolver');

const ffmpeg = process.env.SAFEHOOD_FFMPEG || 'ffmpeg';
const mediamtx = process.env.SAFEHOOD_MEDIAMTX || 'mediamtx';
const streamName = 'fake-stream';
const probeUser = 'safehood-probe';

async function availablePort(host) {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, host, resolve);
  });
  const {port} = server.address();
  await new Promise((resolve, reject) => server.close((error) =>
    error ? reject(error) : resolve()));
  return port;
}

// Logs vary by release and are sometimes disabled. Probe the actual RTSP
// listener, then wait for an SDP response for the published stream.
function rtspReady(target, method) {
  const {hostname, port} = new URL(target);
  return new Promise((resolve) => {
    const socket = net.createConnection({host: hostname, port: Number(port)});
    let response = '';
    function finish(ready) {
      socket.destroy();
      resolve(ready);
    }
    socket.setTimeout(800, () => finish(false));
    socket.once('error', () => finish(false));
    socket.once('close', () => finish(false));
    socket.once('connect', () => {
      socket.write(`${method} ${target} RTSP/1.0\r\nCSeq: 1\r\nAccept: application/sdp\r\n\r\n`);
    });
    socket.on('data', (data) => {
      response += data.toString('utf8');
      if (response.length > 8192) return finish(false);
      const end = response.indexOf('\r\n\r\n');
      if (end === -1) return;
      const headers = response.slice(0, end);
      finish(/^RTSP\/1\.0 200\b/.test(headers) &&
        (method === 'OPTIONS' || /^Content-Type:\s*application\/sdp\b/im.test(headers)));
    });
  });
}

function readDiscovery(host, port) {
  const id = `urn:uuid:${randomUUID()}`;
  const message = `<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"
 xmlns:a="http://schemas.xmlsoap.org/ws/2004/08/addressing"
 xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery">
 <s:Header><a:MessageID>${id}</a:MessageID>
 <a:Action>http://schemas.xmlsoap.org/ws/2005/04/discovery/Probe</a:Action>
 <a:To>urn:schemas-xmlsoap-org:ws:2005:04:discovery</a:To></s:Header>
 <s:Body><d:Probe/></s:Body></s:Envelope>`;
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket('udp4');
    const timer = setTimeout(() => finish(new Error('Brak odpowiedzi WS-Discovery.')), 2500);
    let finished = false;
    function finish(error, endpoint) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      socket.close();
      if (error) reject(error);
      else resolve(endpoint);
    }
    socket.once('error', finish);
    socket.on('message', (data, peer) => {
      if (peer.address !== host || peer.port !== port) return;
      const xml = data.toString('utf8');
      if (!xml.includes(`<w:RelatesTo>${id}</w:RelatesTo>`)) return;
      const endpoint = xml.match(/<d:XAddrs>([^<]+)<\/d:XAddrs>/)?.[1];
      if (endpoint) finish(null, endpoint);
    });
    socket.send(message, port, host, (error) => {
      if (error) finish(error);
    });
  });
}

async function listRtspReaders(port, password, signal) {
  const response = await fetch(`http://127.0.0.1:${port}/v3/rtspsessions/list`, {
    headers: {authorization: 'Basic ' + Buffer.from(`${probeUser}:${password}`).toString('base64')},
    signal: AbortSignal.any([signal, AbortSignal.timeout(900)]),
  });
  if (!response.ok) throw new Error(`API MediaMTX: HTTP ${response.status}`);
  const {items} = await response.json();
  if (items == null) return [];
  const sessions = items.filter((item) => item.path === streamName);
  if (sessions.some((item) => !Number.isSafeInteger(item.rtpPacketsSent))) {
    throw new Error('Ta wersja MediaMTX nie udostępnia licznika pakietów RTP.');
  }
  return sessions.filter((item) => item.state === 'read'
      && typeof item.id === 'string' && typeof item.remoteAddr === 'string');
}

async function reportRtspReaders(list, host, signal) {
  const seen = new Map();
  while (!signal.aborted) {
    let readers;
    try {
      readers = await list();
    } catch (error) {
      if (signal.aborted) return;
      console.warn(`[RTSP] Nie można odczytać statystyk: ${error.message}`);
      await delay(2000);
      continue;
    }
    const active = new Set();
    for (const {id, remoteAddr, rtpPacketsSent} of readers) {
      const peer = /^([0-9.]+):[0-9]+$/.exec(remoteAddr)?.[1];
      // Ignore the Bridge and local probes in the actual phone test.
      if (!peer || net.isIP(peer) !== 4 || (host !== '127.0.0.1' && peer === host)) continue;
      const previous = seen.get(id);
      active.add(id);
      if (!previous) {
        console.log(`[RTSP] ${peer}: sesja wideo otwarta, RTP=${rtpPacketsSent}`);
        seen.set(id, {peer, packets: rtpPacketsSent, nextReport: Date.now() + 2000});
      } else {
        previous.packets = rtpPacketsSent;
        if (Date.now() >= previous.nextReport) {
          console.log(`[RTSP] ${peer}: po 2 s wysłano RTP=${rtpPacketsSent}`);
          previous.nextReport = Infinity;
        }
      }
    }
    for (const [id, info] of seen) {
      if (active.has(id)) continue;
      console.log(`[RTSP] ${info.peer}: sesja zamknięta, ostatni odczyt RTP=${info.packets}`);
      seen.delete(id);
    }
    await delay(500);
  }
}

async function main(args) {
  const diagnose = args.at(-1) === '--diagnose';
  if (diagnose) args = args.slice(0, -1);
  const check = args.length === 1 && args[0] === '--check';
  // Test driver supplies synthetic footage and uses only ephemeral loopback ports.
  const fixtureClip = args.length === 2 && args[0] === '--fixture' && process.send
    ? path.resolve(args[1]) : null;
  const controlled = args.length === 1 && args[0] === '--fixture-motion' && !!process.send;
  const localMotion = args.length === 1 && args[0] === '--motion';
  const lanMotion = args.length === 3 && args[0] === '--lan' && args[2] === '--motion';
  const motion = controlled || localMotion || lanMotion;
  if (diagnose && !motion) throw new Error('Tryb --diagnose wymaga --motion.');
  const host = args[0] === '--lan' && (args.length === 2 || lanMotion) ? args[1] : '127.0.0.1';
  if (!check && !fixtureClip && !controlled && !localMotion && args.length !== 0 &&
      (host === '127.0.0.1' || net.isIP(host) !== 4 ||
      !Object.values(os.networkInterfaces()).flat().some((entry) =>
        entry?.address === host && !entry.internal &&
        /^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(host)))) {
    throw new Error('Użycie: node tools/start_virtual_camera.cjs [--check | --motion [--diagnose] | --lan ADRES_IP_KOMPUTERA [--motion [--diagnose]]]');
  }
  const isolated = check || controlled || fixtureClip !== null;
  const httpPort = isolated ? await availablePort(host) : 8899;
  let rtspPort = isolated ? await availablePort(host) : 8554;
  while (rtspPort === httpPort) rtspPort = await availablePort(host);
  let probePort;
  if (diagnose) {
    do { probePort = await availablePort('127.0.0.1'); }
    while (probePort === httpPort || probePort === rtspPort);
  }
  const probePassword = diagnose ? randomUUID() : null;
  const target = `rtsp://${host}:${rtspPort}/${streamName}`;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'safehood-camera-'));
  const config = path.join(dir, 'mediamtx.yml');
  const running = new Set();
  const controller = new AbortController();
  let frameTimer;
  let motionInput;
  let stopReason;
  const stop = (error) => {
    if (controller.signal.aborted) return;
    stopReason = error;
    controller.abort(error);
    clearInterval(frameTimer);
    if (motionInput) {
      motionInput.close();
      process.stdin.destroy();
    }
    for (const {child} of running) {
      child.stdin?.destroy();
      child.kill();
    }
  };
  const interrupt = () => stop();
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', interrupt);

  function start(label, command, argv, {ipc = false, service = true, env, pipeInput = false} = {}) {
    controller.signal.throwIfAborted();
    const child = spawn(command, argv, {
      env,
      windowsHide: true,
      stdio: [pipeInput ? 'pipe' : 'ignore', 'pipe', 'pipe', ...(ipc ? ['ipc'] : [])],
    });
    const details = {child, stdout: '', stderr: ''};
    running.add(details);
    child.stdout.on('data', (data) => {
      details.stdout = (details.stdout + data).slice(-16000);
    });
    child.stderr.on('data', (data) => {
      details.stderr = (details.stderr + data).slice(-16000);
    });
    details.closed = new Promise((resolve) => {
      child.once('error', (error) => {
        if (service) stop(new Error(`${label}: ${error.message}`));
      });
      child.once('close', (code) => {
        running.delete(details);
        if (service && !controller.signal.aborted) {
          stop(new Error(`${label} zakończył pracę (${code}): ${details.stderr || details.stdout}`));
        }
        resolve(code);
      });
    });
    return details;
  }

  async function until(description, read, {timeout = 7000, diagnostic} = {}) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      controller.signal.throwIfAborted();
      const value = await read();
      if (value) return value;
      await delay(100, undefined, {signal: controller.signal});
    }
    const details = diagnostic?.();
    throw new Error(`Brak gotowości: ${description}.${details ? `\n${details}` : ''}`);
  }

  async function decodeFrames(uri, count, filter) {
    const reader = start('FFmpeg (odbiór)', ffmpeg, [
      '-hide_banner', '-nostdin', '-loglevel', 'error', '-rtsp_transport', 'tcp',
      '-analyzeduration', '1000000', '-threads', '1', '-i', uri, '-an',
      '-filter_threads', '1', '-vf', filter, '-frames:v', String(count),
      '-c:v', 'rawvideo', '-threads:v', '1', '-f', 'framemd5', '-',
    ], {service: false});
    const timer = setTimeout(() => reader.child.kill(), 10000);
    try {
      assert.equal(await reader.closed, 0, reader.stderr || 'Nie udało się odczytać obrazu.');
    } finally {
      clearTimeout(timer);
    }
    const frames = reader.stdout.split('\n').filter((line) => /^\d+,/.test(line));
    assert.equal(frames.length, count, 'Nie odebrano wszystkich klatek.');
    return frames;
  }

  function fixture(file) {
    const details = start(file, process.execPath, [path.join(__dirname, file)], {
      ipc: true,
      env: {
        ...process.env,
        SAFEHOOD_FAKE_CAMERA_PORT: String(httpPort),
        SAFEHOOD_FAKE_CAMERA_BIND: host,
        SAFEHOOD_FAKE_RTSP_PORT: String(rtspPort),
        SAFEHOOD_FAKE_DISCOVERY_PORT: isolated ? '0' : '3702',
      },
    });
    details.child.on('message', (message) => { if (message.ready) details.ready = message; });
    return details;
  }

  try {
    await fs.writeFile(config, JSON.stringify({
      rtspAddress: `${host}:${rtspPort}`,
      rtspTransports: ['tcp'],
      rtmp: false, hls: false, webrtc: false, srt: false,
      ...(diagnose ? {api: true, apiAddress: `127.0.0.1:${probePort}`} : {}),
      authInternalUsers: [
        {user: 'any', ips: [host], permissions: [{action: 'publish', path: streamName}]},
        {user: 'any', permissions: [{action: 'read', path: streamName}]},
        ...(diagnose ? [{user: probeUser, pass: probePassword, ips: ['127.0.0.1'],
          permissions: [{action: 'api'}]}] : []),
      ],
      paths: {[streamName]: {source: 'publisher'}},
    }));
    // Keep an installed MediaMTX instance's environment from replacing the
    // isolated fixture's ports, authentication or enabled protocols.
    const env = Object.fromEntries(Object.entries(process.env)
      .filter(([name]) => !/^MTX_/i.test(name)));
    const server = start('MediaMTX', mediamtx, [config], {env});
    await until(`MediaMTX nie odpowiada na ${host}:${rtspPort}`,
      () => rtspReady(target, 'OPTIONS'), {
        timeout: 15000, diagnostic: () => (server.stderr || server.stdout).trim(),
      });
    const width = 320;
    const height = 180;
    const fps = 10;
    const inputArgs = motion
      ? ['-f', 'rawvideo', '-pixel_format', 'gray', '-video_size', `${width}x${height}`,
        '-framerate', String(fps), '-i', 'pipe:0']
      : ['-re', '-stream_loop', '-1', '-i', fixtureClip ?? path.join(__dirname, 'fake_clip.mp4')];
    const publisher = start('FFmpeg (nadawanie)', ffmpeg, [
      '-hide_banner', '-nostdin', '-loglevel', 'error', ...inputArgs, '-map', '0:v:0',
      // For the tiny H.264 motion fixture, zerolatency with two x264 threads
      // produces two IDR slices. MediaMTX groups them into one STAP-A packet,
      // which Media3 1.10.1 tags as non-key even when it contains IDR slices
      // (https://github.com/androidx/media/issues/3434).
      // One thread keeps a single IDR slice, whose keyframe flag Media3 retains.
      '-vf', 'fps=10', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-threads:v', motion ? '1' : '2',
      '-preset', 'ultrafast', '-tune', 'zerolatency', '-g', '10', '-bf', '0',
      '-f', 'rtsp', '-rtsp_transport', 'tcp', target,
    ], {pipeInput: motion});
    let subjectVisible = false;
    if (motion) {
      const empty = Buffer.alloc(width * height, 95);
      const subject = Buffer.from(empty);
      for (let y = 45; y < 135; y++) subject.fill(240, y * width + 95, y * width + 225);
      const {stdin} = publisher.child;
      // FFmpeg can close its input before the child reports the actual error.
      stdin.on('error', () => clearInterval(frameTimer));
      frameTimer = setInterval(() => {
        if (stdin.writable && !stdin.writableNeedDrain) stdin.write(subjectVisible ? subject : empty);
      }, 1000 / fps);
    }
    await until('strumień testowy nie jest dostępny przez RTSP',
      () => rtspReady(target, 'DESCRIBE'), {
        timeout: 15000,
        diagnostic: () => (publisher.stderr || server.stderr || server.stdout).trim(),
      });
    const list = () => listRtspReaders(probePort, probePassword, controller.signal);
    if (diagnose) {
      await decodeFrames(target, 1, 'scale=32:18');
      console.log('[RTSP] Komputer odebrał i zdekodował klatkę kamery testowej.');
      await until('API diagnostyczne MediaMTX', async () => {
        try { await list(); return true; } catch { return false; }
      });
    }
    const camera = fixture('fake_camera_http.js');
    await until('ONVIF HTTP', () => camera.ready);
    const discovery = fixture('fake_camera_onvif_discovery.js');
    const {port: discoveryPort} = await until('WS-Discovery', () => discovery.ready);
    const endpointUrl = `http://${host}:${httpPort}/onvif/device_service`;
    process.send?.({endpoint: endpointUrl});
    console.log(`Kamera gotowa: ${endpointUrl}`);

    if (check) {
      const endpoint = await readDiscovery(host, discoveryPort);
      assert.equal(endpoint, `http://${host}:${httpPort}/onvif/device_service`);
      const uri = await resolveOnvifStreamUri({onvifServiceUrl: endpoint}, {
        timeoutMs: 2000, signal: controller.signal,
      });
      assert.equal(uri, target);
      const frames = await decodeFrames(uri, 8, 'fps=5,scale=32:18');
      const distinct = new Set(frames.map((frame) => frame.split(',').at(-1).trim())).size;
      assert.ok(distinct >= 2, 'Strumień zwraca statyczny obraz.');
      console.log(`OK: WS-Discovery → ONVIF → RTSP → ${frames.length} klatek (${distinct} różnych).`);
    } else {
      console.log(host === '127.0.0.1'
        ? 'Tylko na tym komputerze. Aby użyć telefonu, uruchom z --lan i lokalnym IP komputera.'
        : 'W SafeHood na telefonie połączonym z tą samą siecią wybierz „Dodaj kamerę”.');
      if (diagnose) console.log('[RTSP] Otwórz podgląd w SafeHood. Czekam na sesję wideo.');
      if (controlled) {
        process.on('message', (message) => { if (message === 'motion') subjectVisible = true; });
      } else if (motion) {
        console.log('Gdy monitoring kamery będzie aktywny, naciśnij Enter, żeby wywołać ruch.');
        motionInput = readline.createInterface({input: process.stdin, terminal: false});
        motionInput.once('line', () => {
          subjectVisible = true;
          motionInput.close();
          console.log('Ruch wywołany. Zostaw kamerę uruchomioną do zapisania nagrania.');
        });
      }
      const tasks = [...running].map((item) => item.closed);
      if (diagnose) tasks.push(reportRtspReaders(list, host, controller.signal));
      await Promise.all(tasks);
    }
  } catch (error) {
    if (stopReason || !controller.signal.aborted) throw stopReason ?? error;
  } finally {
    const closed = Promise.all([...running].map((item) => item.closed));
    stop();
    await closed;
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', interrupt);
    await fs.rm(dir, {recursive: true, force: true});
  }
  if (stopReason) throw stopReason;
}

main(process.argv.slice(2)).catch((error) => {
  console.error(`[SafeHood] ${error.message}`);
  process.exitCode = 1;
});
