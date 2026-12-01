import fs from 'fs';
import path from 'path';
import {
  initializeTestEnvironment,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import type { Firestore } from 'firebase/firestore';

/**
 * Shared harness for the Firestore security-rules suite.
 *
 * These tests exercise `firestore.rules` against the Firestore emulator. They
 * are the only tests in this repo that assert on client-side access control —
 * every server path uses the Admin SDK, which bypasses rules entirely, so
 * nothing else would catch a rule that silently opens or closes access.
 *
 * Run with `npm run test:rules` (it starts the emulator for you). They are
 * skipped in the default `npm test` run because they need that emulator; the
 * runner sets RUN_RULES_TESTS=true, which jest.config.js keys off.
 */

export const PROJECT_ID = 'antwork-rules-test';

/** Emulator port. Kept off 8080 so it cannot collide with a dev server. */
export const EMULATOR_PORT = 8637;

export async function createTestEnv(): Promise<RulesTestEnvironment> {
  const rulesPath = path.resolve(__dirname, '../../firestore.rules');
  return initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      host: '127.0.0.1',
      port: EMULATOR_PORT,
      rules: fs.readFileSync(rulesPath, 'utf8'),
    },
  });
}

/** Firestore handle for a signed-in user. */
export function asUser(env: RulesTestEnvironment, uid: string): Firestore {
  // Verified, like every sign-in the app produces; see isAuthenticated().
  return env.authenticatedContext(uid, { email_verified: true }).firestore() as unknown as Firestore;
}

/** A signed-in caller whose email is NOT verified (a REST-created password account). */
export function asUnverifiedUser(env: RulesTestEnvironment, uid: string): Firestore {
  return env.authenticatedContext(uid, { email_verified: false }).firestore() as unknown as Firestore;
}

/** Firestore handle for an anonymous caller. */
export function asAnon(env: RulesTestEnvironment): Firestore {
  return env.unauthenticatedContext().firestore() as unknown as Firestore;
}

/**
 * Seed documents with rules disabled.
 *
 * Fixtures must be written this way — writing them through the rules under
 * test would make the suite assert on its own setup, and a rule regression
 * could then hide itself by failing the seed rather than the assertion.
 */
export async function seed(
  env: RulesTestEnvironment,
  fn: (db: Firestore) => Promise<void>
): Promise<void> {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await fn(ctx.firestore() as unknown as Firestore);
  });
}

/** Storage emulator port (`firebase.json` → emulators.storage). */
export const STORAGE_EMULATOR_PORT = 9199;

/**
 * Whether the Storage emulator is up. `emulators:exec` sets this variable only
 * for the emulators it started, and a run that starts Firestore alone (an older
 * `--only firestore` invocation) must skip the Storage suite, not fail on it.
 * `npm run test:rules` starts both.
 */
export const HAS_STORAGE_EMULATOR = Boolean(process.env.FIREBASE_STORAGE_EMULATOR_HOST);

/** The bucket the Storage suite reads and writes in the emulator. */
export const STORAGE_BUCKET = `gs://${PROJECT_ID}.appspot.com`;

/** Same harness for `storage.rules`, against the Storage emulator. */
export async function createStorageTestEnv(): Promise<RulesTestEnvironment> {
  const rulesPath = path.resolve(__dirname, '../../storage.rules');
  return initializeTestEnvironment({
    projectId: PROJECT_ID,
    storage: {
      host: '127.0.0.1',
      port: STORAGE_EMULATOR_PORT,
      rules: fs.readFileSync(rulesPath, 'utf8'),
    },
  });
}
