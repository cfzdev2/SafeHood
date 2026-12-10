'use strict';

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {resolveJava} = require('./dev_java.cjs');
const {resolveCli} = require('./start_dev_firebase.cjs');

async function main() {
  const root = path.join(__dirname, '..');
  const java = resolveJava();
  const cli = resolveCli(root, java.env);
  console.log(`[SafeHood] Java ${java.major}: ${java.home || java.command}`);
  // Storage uses os.tmpdir()/firebase/storage/blobs and deletes that folder
  // on shutdown. Two emulator instances can share it even on different ports.
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'sh-motion-test-'));
  const env = {...java.env};
  for (const key of Object.keys(env)) {
    if (['TEMP', 'TMP', 'TMPDIR'].includes(key.toUpperCase())) delete env[key];
  }
  Object.assign(env, {TEMP: temp, TMP: temp, TMPDIR: temp});

  try {
    const child = spawn(process.execPath, [
      cli, 'emulators:exec', '--only', 'firestore,storage',
      '--config', path.join(root, 'firebase.rules-test.json'),
      '--project', 'demo-safehood-virtual-motion',
      'node --test test/virtual_camera_motion_integration.test.js',
    ], {
      cwd: path.join(root, 'functions'), env, stdio: 'inherit',
    });
    return await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code) => resolve(code ?? 1));
    });
  } finally {
    await fs.rm(temp, {recursive: true, force: true, maxRetries: 5, retryDelay: 100});
  }
}

main().then((code) => { process.exitCode = code; }).catch((error) => {
  console.error(`[SafeHood] ${error.message}`);
  process.exitCode = 1;
});
