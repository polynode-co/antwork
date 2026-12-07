#!/usr/bin/env node

/**
 * The Firebase emulators for local dev: Firestore and Auth, opt-in.
 *
 * `npm run dev:emu` exports USE_FIREBASE_EMULATORS=1 and then runs the same
 * stack as `dev:full`; every process that talks to Firebase asks this module
 * what to add to its environment. Everything else keeps pointing at the dev
 * project, which is the point of a flag rather than a second stack.
 *
 * Only env vars, because every SDK in the stack already reads them:
 *
 *   FIRESTORE_EMULATOR_HOST       firebase-admin (Next) and google-cloud-firestore
 *                                 (agent) route every read and write here.
 *   FIREBASE_AUTH_EMULATOR_HOST   firebase-admin in both, so `verifyIdToken`
 *                                 accepts the emulator's unsigned tokens.
 *   NEXT_PUBLIC_FIREBASE_EMULATORS the browser SDK (`src/lib/firebase.ts`). Inlined
 *                                 at compile time, so it has to be in the env
 *                                 `next dev` is spawned with.
 *
 * NOT emulated: Storage (the bucket is the demo project's, which does not exist,
 * so media uploads fail here), Cloud Tasks (a scheduled publish is queued in the dev project and calls
 * APP_URL back, which lands here through the tunnel), and composite indexes —
 * the Firestore emulator does not enforce them, so a query missing one passes
 * here and fails on dev. Rules ARE enforced: `firebase.json` points at
 * `firestore.rules`.
 */

const FIRESTORE_PORT = 8637; // firebase.json, shared with `npm run test:rules`
const AUTH_PORT = 9099; // firebase.json
const HOST = '127.0.0.1';

/**
 * The project the emulators run as. It has to equal the browser SDK's
 * `projectId`, or the client and the Admin SDK read two different emulated
 * databases and every document written by one is missing from the other: on the
 * emulators that is `EMULATOR_PROJECT_ID` in `src/lib/config.ts`, whatever
 * `.env` says (test/unit/firebase-web-config.test.ts holds the two together).
 * A `demo-` project is one Firebase never resolves to a real one.
 */
const PROJECT = 'demo-antwork';

function emulatorsRequested() {
  return process.env.USE_FIREBASE_EMULATORS === '1';
}

/** Env to merge into a child process. Empty when the emulators are off. */
function emulatorEnv() {
  if (!emulatorsRequested()) return {};
  return {
    FIRESTORE_EMULATOR_HOST: `${HOST}:${FIRESTORE_PORT}`,
    FIREBASE_AUTH_EMULATOR_HOST: `${HOST}:${AUTH_PORT}`,
    NEXT_PUBLIC_FIREBASE_EMULATORS: '1',
    GOOGLE_CLOUD_PROJECT: PROJECT,
  };
}

module.exports = { emulatorsRequested, emulatorEnv, PROJECT, HOST, FIRESTORE_PORT, AUTH_PORT };
