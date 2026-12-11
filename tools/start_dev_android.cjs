'use strict';

const {execFileSync, spawnSync} = require('node:child_process');
const {existsSync, readFileSync} = require('node:fs');
const {createConnection} = require('node:net');
const path = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');

const root = path.resolve(__dirname, '..');

function adbPath() {
  const exe = process.platform === 'win32' ? 'adb.exe' : 'adb';
  for (const sdk of [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT,
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk')]) {
    const candidate = sdk && path.join(sdk, 'platform-tools', exe);
    if (candidate && existsSync(candidate)) return candidate;
  }
  return exe;
}

function selectDevice(output, requested) {
  const candidates = output.split(/\r?\n/).flatMap((line) => {
    const match = /^([a-zA-Z0-9._:-]+)\s+device(?:\s|$)/.exec(line);
    return match ? [match[1]] : [];
  });
  const usb = candidates.filter((id) => !id.startsWith('emulator-') && !id.includes(':') &&
    !id.endsWith('._adb-tls-connect._tcp'));
  if (requested && !candidates.includes(requested)) {
    throw new Error(`ADB nie widzi gotowego urządzenia ${requested}.`);
  }
  if (requested) return requested;
  if (usb.length === 1) return usb[0];
  if (candidates.length === 1) return candidates[0];
  if (candidates.length > 1) {
    throw new Error(`Wybierz urządzenie: node tools/start_dev_android.cjs ID. Dostępne: ${candidates.join(', ')}.`);
  }
  throw new Error('ADB nie widzi gotowego urządzenia. Podłącz telefon przez USB i zaakceptuj debugowanie.');
}

function portAvailable(port) {
  return new Promise((resolve) => {
    const socket = createConnection({host: '127.0.0.1', port});
    const finish = (ok) => { socket.destroy(); resolve(ok); };
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
    socket.setTimeout(800, () => finish(false));
  });
}

async function main() {
  const options = process.argv.slice(2);
  const reverseOnly = options.includes('--reverse-only');
  const requested = options.filter((option) => option !== '--reverse-only');
  if (requested.length > 1 || requested.some((option) => option.startsWith('--'))) {
    throw new Error('Użycie: node tools/start_dev_android.cjs [ID] [--reverse-only]');
  }
  const adb = adbPath();
  const runAdb = (...args) => execFileSync(adb, args, {
    cwd: root, encoding: 'utf8', windowsHide: true, timeout: 15000,
  });
  const device = selectDevice(runAdb('devices'), requested[0]);
  const config = JSON.parse(readFileSync(path.join(root, 'firebase.json'), 'utf8'));
  const services = ['auth', 'firestore', 'functions', 'storage'];
  const ports = services.map((name) => {
    const port = config.emulators?.[name]?.port;
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(`Brak poprawnego portu emulatora ${name} w firebase.json.`);
    }
    return port;
  });
  console.log('[SafeHood] Sprawdzam połączenie z lokalnym Firebase.');
  const deadline = Date.now() + 20000;
  for (;;) {
    const reachable = await Promise.all(ports.map(portAvailable));
    const missing = services.filter((_, index) => !reachable[index]);
    if (missing.length === 0) break;
    if (Date.now() >= deadline) {
      throw new Error(`Lokalne Firebase nie odpowiada: ${missing.join(', ')}. Uruchom zadanie SafeHood - Firebase i spróbuj ponownie.`);
    }
    await delay(800);
  }

  // These are the emulator ports used by lib/main.dart on the device.
  const devicePorts = [9099, 8080, 5001, 9199];
  for (const [index, port] of ports.entries()) {
    try {
      runAdb('-s', device, 'reverse', `tcp:${devicePorts[index]}`, `tcp:${port}`);
    } catch {
      throw new Error(`Nie udało się przekierować portu ${port} na ${device}. Sprawdź połączenie ADB i spróbuj ponownie.`);
    }
  }
  console.log(`[SafeHood] ADB ${device}: przekierowano Firebase (${ports.join(', ')}).`);
  if (reverseOnly) return;
  const args = ['run', '-d', device, '--dart-define=USE_FIREBASE_EMULATORS=true',
    '--dart-define=FIREBASE_EMULATOR_HOST=127.0.0.1'];
  // On Windows Flutter on PATH is a batch file. SDK serials are validated above.
  const child = process.platform === 'win32' ?
    spawnSync(`flutter ${args.join(' ')}`, {cwd: root, stdio: 'inherit', shell: true}) :
    spawnSync('flutter', args, {cwd: root, stdio: 'inherit'});
  if (child.error) throw child.error;
  process.exitCode = child.status ?? 1;
}

if (require.main === module) main().catch((error) => {
  console.error(`[SafeHood] ${error.message}`);
  process.exitCode = 1;
});

module.exports = {selectDevice};
