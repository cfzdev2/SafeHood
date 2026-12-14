'use strict';

const {createRequire} = require('node:module');
const path = require('node:path');
const requireAdmin = createRequire(path.join(__dirname, '../functions/package.json'));
const {initializeApp, deleteApp} = requireAdmin('firebase-admin/app');
const {getAuth} = requireAdmin('firebase-admin/auth');
const {pilotEnvironment} = require('./pilot_bridge.cjs');

async function main([project, uid, setting, ...extra]) {
  if (!uid || !['on', 'off'].includes(setting) || extra.length) {
    throw new Error('Użycie: node tools/pilot_plus.cjs PROJECT_ID UID on|off');
  }
  pilotEnvironment(project, require('../android/app/google-services.json'));
  if (process.env.FIREBASE_AUTH_EMULATOR_HOST) throw new Error('Wyłącz emulator Auth dla projektu pilotażu.');
  const app = initializeApp({projectId: project});
  try {
    const auth = getAuth(app);
    const user = await auth.getUser(uid);
    const claims = {...user.customClaims};
    if (setting === 'on') claims.safehoodPlus = true;
    else delete claims.safehoodPlus;
    await auth.setCustomUserClaims(uid, claims);
    console.log('Zaktualizowano dostęp Plus. Zaloguj się ponownie w aplikacji pilotażowej.');
  } finally {
    await deleteApp(app);
  }
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
