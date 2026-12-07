#!/usr/bin/env node

/**
 * Start the Firestore, Auth and Storage emulators for `npm run dev:emu`.
 *
 * Part of `dev:full` too, where it exits straight away: USE_FIREBASE_EMULATORS
 * is unset there, and one script list with a no-op beats two copies of it that
 * drift.
 *
 * State persists in `.emulator-data/` (gitignored) between runs, so the users
 * and workspaces you made yesterday are still there, and so are their media
 * files. `npm run dev:emu:reset`
 * wipes it, which is how you get to be a brand-new signup again.
 *
 * Signing in: magic links are not emailed — the emulator prints the link in
 * this process's output. "Continue with Google" opens the emulator's fake
 * account picker, where any email works.
 */

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./lib/dev-env');
const { superviseChild, spawnOutsideTree } = require('./lib/child-shutdown');
const { emulatorsRequested, PROJECT } = require('./lib/emulators');

if (!emulatorsRequested()) {
  console.log('Firebase emulators off (dev project in use). `npm run dev:emu` to use them.');
  process.exit(0);
}

try {
  execSync('java -version', { stdio: 'ignore' });
} catch {
  console.error(
    [
      '',
      '  The Firestore emulator needs a Java runtime (11+), and none is on PATH.',
      '',
      '      brew install openjdk@21',
      '',
    ].join('\n')
  );
  process.exit(1);
}

const dataDir = path.join(ROOT, '.emulator-data');
const args = [
  '-y',
  // Same pin as `test:rules`, so one download serves both.
  'firebase-tools@13.35.1',
  'emulators:start',
  '--only',
  'firestore,auth,storage',
  '--project',
  PROJECT,
  '--export-on-exit',
  dataDir,
];
// `--import` fails on a directory that is not an export, so only pass it once
// the first run has written one.
if (fs.existsSync(path.join(dataDir, 'firebase-export-metadata.json'))) {
  args.push('--import', dataDir);
}

console.log(`🧪 Firebase emulators for ${PROJECT} (state in .emulator-data/)`);
// Outside this process's tree, so that the one SIGINT the CLI gets is the one
// `superviseChild` forwards. The CLI exports on SIGINT and then stops its own
// Java child; when Ctrl+C or concurrently's tree-kill reached the Java process
// directly, it died mid-export and every run started from an empty database.
// The long grace is for that export, which the default 4s would cut off.
const child = spawnOutsideTree('npx', args, { cwd: ROOT });
superviseChild(child, { name: 'firebase emulators', graceMs: 20_000 });
