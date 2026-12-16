'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const {localRtspInput} = require('../bridge/camera_monitoring_inputs');
const {bridgeConfigPath, writeBridgeConfig} = require('../bridge/bridge_config');

const root = path.join(__dirname, '..');
const configPath = bridgeConfigPath(path.join(root, 'bridge'), 'local');

function readConfig(target = configPath) {
  let config;
  try {
    config = JSON.parse(fs.readFileSync(target, 'utf8'));
  } catch {
    throw new Error(`Nie udało się odczytać ${path.basename(target)}.`);
  }
  const {projectId, region, bridgeId, bridgeSecret} = config ?? {};
  if (![projectId, region, bridgeId, bridgeSecret]
      .every((value) => typeof value === 'string' && value.trim())) {
    throw new Error(`Brakuje pełnych danych parowania w ${path.basename(target)}.`);
  }
  return config;
}

function saveRtsp(cameraId, target = configPath) {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(cameraId ?? '')) {
    throw new Error('Podaj identyfikator kamery z logu Bridge’a.');
  }
  const value = fs.readFileSync(0, 'utf8').trim();
  const url = URL.canParse(value) ? new URL(value) : null;
  const input = url && localRtspInput({connectionType: 'onvif', ipAddress: url.hostname}, value);
  if (!input) throw new Error('Podaj pełny adres RTSP kamery w sieci lokalnej.');

  writeBridgeConfig(target, () => {
    const current = readConfig(target);
    current.cameraRtspUrls = {...current.cameraRtspUrls, [cameraId]: input};
    return current;
  });
  console.log(`[SafeHood] Zapisano lokalny RTSP kamery ${cameraId}. Uruchom ponownie Bridge.`);
}

async function main() {
  if (!fs.existsSync(configPath)) {
    console.log('[SafeHood] Bridge nie jest sparowany. Sparuj go w aplikacji i uruchom zadanie „SafeHood - Bridge”.');
    return;
  }

  const [action, cameraId, ...extra] = process.argv.slice(2);
  if (action !== undefined) {
    if (action !== '--set-rtsp' || extra.length || !cameraId) {
      throw new Error('Użycie: node tools/start_dev_bridge.cjs [--set-rtsp ID_KAMERY]. Adres RTSP podaj na stdin.');
    }
    saveRtsp(cameraId);
    return;
  }

  const {projectId, region, bridgeId, bridgeSecret} = readConfig();
  const firebase = JSON.parse(fs.readFileSync(path.join(root, 'firebase.json'), 'utf8'));
  const port = firebase.emulators?.functions?.port ?? 5001;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Nieprawidłowy port emulatora Functions w firebase.json.');
  }
  const baseUrl = [
    `http://127.0.0.1:${port}`, encodeURIComponent(projectId), encodeURIComponent(region),
  ].join('/');
  console.log('[SafeHood] Czekam na lokalne Firebase i sprawdzam parowanie Bridge.');
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const response = await fetch(`${baseUrl}/getBridgeConfiguration`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-safehood-bridge-id': bridgeId,
        authorization: `Bearer ${bridgeSecret}`,
      },
      body: '{}',
      signal: AbortSignal.timeout(3000),
      redirect: 'error',
    }).catch(() => null);
    const result = response?.ok ? await response.json().catch(() => null) : null;
    if (response && !response.ok) await response.body?.cancel().catch(() => {});

    if (response?.status === 401 || response?.status === 403) {
      throw new Error('Emulator odrzucił parowanie Bridge. Sprawdź, czy Firebase wczytał Twoje dane. Jeśli dane są poprawne, sparuj Bridge ponownie.');
    }
    if (result?.ok === true && result.bridgeId === bridgeId) {
      process.env.SAFEHOOD_BRIDGE_MODE = 'local';
      process.env.SAFEHOOD_FUNCTIONS_BASE_URL = baseUrl;
      console.log('[SafeHood] Firebase gotowy. Uruchamiam Bridge.');
      require('../bridge/supervisor.js');
      return;
    }
    await delay(1000);
  }
  throw new Error(`Bridge nie połączył się z lokalnym Firebase. Sprawdź zadanie „SafeHood - Firebase” i projekt ${projectId}.`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`[SafeHood] ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = {readConfig, saveRtsp};
