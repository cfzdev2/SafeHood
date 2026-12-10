'use strict';

const path = require('node:path');
const {spawn} = require('node:child_process');
const {resolveJava} = require('./dev_java.cjs');
const {resolveCli} = require('./start_dev_firebase.cjs');

async function main() {
  const root = path.join(__dirname, '..');
  const java = resolveJava();
  const cli = resolveCli(root, java.env);
  console.log(`[SafeHood] Java ${java.major}: ${java.home || java.command}`);
  const child = spawn(process.execPath, [
    cli, 'emulators:exec', '--only', 'firestore,storage',
    '--config', path.join(root, 'firebase.rules-test.json'),
    '--project', 'demo-safehood-virtual-motion',
    'node --test test/virtual_camera_motion_integration.test.js',
  ], {
    cwd: path.join(root, 'functions'), env: java.env, stdio: 'inherit',
  });
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code) => resolve(code ?? 1));
  });
}

main().then((code) => { process.exitCode = code; }).catch((error) => {
  console.error(`[SafeHood] ${error.message}`);
  process.exitCode = 1;
});
