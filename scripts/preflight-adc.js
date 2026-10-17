#!/usr/bin/env node

/**
 * Refuse to start a local server on Application Default Credentials that
 * Google will no longer refresh.
 *
 * Locally, the Admin SDK (`src/lib/firebase-admin.ts`) and the agent's
 * Firestore client both authenticate with whatever
 * `gcloud auth application-default login` left behind. polynode.co's Google
 * Cloud session control makes that login expire after a set time, and from
 * then on every token refresh is refused with `invalid_rapt`. Nothing about
 * that is loud: each Firestore read spends 7-8s trying to refresh before it
 * fails, so a page that makes several reads sits for half a minute and looks
 * like Firestore hanging. Measured 2026-10-17: every read, gRPC and REST alike,
 * failed after 7.3-8.4s with `reauth related error (invalid_rapt)`.
 *
 * `gcloud` can tell in about two seconds, so ask it before starting, and say
 * the one command that fixes it. Skipped under `dev:emu`: the emulators need
 * no credentials.
 */

const { execFile } = require('child_process');
const { emulatorsRequested } = require('./lib/emulators');

if (emulatorsRequested()) {
  process.exit(0);
}

execFile(
  'gcloud',
  ['auth', 'application-default', 'print-access-token'],
  { timeout: 20_000 },
  (error, _stdout, stderr) => {
    if (!error) process.exit(0);

    // No gcloud on this machine: not ours to judge. The server may still be
    // configured some other way, so let it start.
    if (error.code === 'ENOENT') process.exit(0);
    // gcloud itself stalled (offline, a prompt). Not evidence of bad
    // credentials, and a stuck preflight is worse than none.
    if (error.killed) process.exit(0);

    const detail = String(stderr || error.message)
      .split('\n')
      .find((line) => line.trim()) || 'unknown error';

    console.error(
      [
        '',
        '  Your Application Default Credentials no longer refresh, so every',
        '  Firestore read from this server would wait ~8s and then fail.',
        '',
        `    ${detail.trim().slice(0, 200)}`,
        '',
        '  Sign in again, then retry:',
        '',
        '      gcloud auth application-default login',
        '',
        '  Or run against the local emulators, which need no credentials:',
        '',
        '      npm run dev:emu',
        '',
      ].join('\n')
    );
    process.exit(1);
  }
);
