import { applicationDefault, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { GoogleAuth } from 'google-auth-library';
import { getConfig } from './config';
import { storageEmulatorOn } from './media/storage-origin';

/**
 * Initialize Firebase Admin SDK
 * Safe to call multiple times - returns the existing app if already initialized
 */
export function initializeAdmin() {
  const existing = getApps();
  if (existing.length > 0) {
    return existing[0]!;
  }

  const config = getConfig();

  // Application Default Credentials everywhere: the service account on Cloud
  // Run, whatever `gcloud auth application-default login` left behind locally.
  // This used to branch on NODE_ENV into two identical initializeApp calls.
  const app: App = initializeApp({
    credential: applicationDefault(),
    projectId: config.projectId,
    storageBucket: config.firebase.storageBucket,
  });

  // Tolerate undefined fields on writes — e.g. social-account callbacks that
  // construct documents from third-party OAuth responses where optional
  // fields like profileImageUrl or appScopedUserId may be missing. With the
  // default `ignoreUndefinedProperties: false`, the entire write would be
  // rejected. Must be set
  // before any Firestore operation runs on this app — settings() is locked
  // after the first read or write.
  getFirestore(app).settings({ ignoreUndefinedProperties: true });

  return app;
}

/**
 * Get Admin Firestore instance
 */
export function getAdminDb() {
  initializeAdmin();
  return getFirestore();
}

/**
 * Get Admin Auth instance
 */
export function getAdminAuth() {
  initializeAdmin();
  return getAuth();
}

/**
 * Get Admin Storage instance
 */
export function getAdminStorage() {
  initializeAdmin();
  return getStorage();
}

/**
 * Verify a Firebase ID token, and refuse one whose email is not verified.
 *
 * Every sign-in our UI offers (Google, magic link) is verified by
 * construction. An unverified token can only come from an email+password
 * account made through Firebase's public REST API, for an address nobody
 * proved.
 * Routing every server check through `assertVerifiedEmail` closes that.
 */
export async function verifyIdToken(token: string, checkRevoked = false) {
  initializeAdmin();
  return assertVerifiedEmail(await getAuth().verifyIdToken(token, checkRevoked));
}

export function assertVerifiedEmail<T extends { email_verified?: boolean }>(decoded: T): T {
  if (decoded.email_verified !== true) {
    throw new Error('EMAIL_NOT_VERIFIED');
  }
  return decoded;
}

/**
 * The service-account identity `getSignedUrl` would sign as, or null.
 *
 * V4 signing needs a service account, one way or the other: a private key from
 * a key file, or — with no key, which is the Cloud Run case — the IAM
 * `signBlob` API, which still has to know WHICH service account it is signing
 * as. Both paths come down to the credential exposing a `client_email`. A plain
 * user credential from `gcloud auth application-default login` has none, so it
 * can never sign.
 *
 * Cached only on success. A `null` is retried, because it is cheap to re-read a
 * local credential file and because the fix for a null is to change the
 * credentials — which should take effect without a restart.
 */
let signingIdentity: Promise<string | null> | null = null;

function getSigningIdentity(): Promise<string | null> {
  if (signingIdentity) return signingIdentity;

  const pending = new GoogleAuth({
    scopes: ['https://www.googleapis.com/auth/cloud-platform'],
  })
    .getCredentials()
    .then((credentials) => credentials?.client_email ?? null)
    // error-reporting: log-only — a failed credential lookup means "cannot
    // sign", which the caller already handles: the upload route answers a clear
    // 500 and the read route falls back to an unsigned URL. Unreachable on ADC,
    // which resolves to an empty object rather than throwing; a metadata-server
    // blip on Cloud Run is what would land here.
    .catch(() => null);

  signingIdentity = pending;
  pending.then((email) => {
    if (!email) signingIdentity = null;
  });

  return pending;
}

/**
 * Whether this process can mint signed storage URLs.
 *
 * ASKS, rather than guessing. The previous version inferred it from the
 * environment and got both cases wrong:
 *
 *   - `NODE_ENV === 'production'` returned true unconditionally, so a genuine
 *     misconfiguration in a deployed environment surfaced as an opaque GCS
 *     error instead of the clear message this gates.
 *   - locally it required `GOOGLE_APPLICATION_CREDENTIALS`, which is set only
 *     by the service-account key file route. Org policy
 *     (`iam.disableServiceAccountKeyCreation`) forbids minting those keys, and
 *     the supported alternative — ADC with `--impersonate-service-account` —
 *     sets no such variable. So the one setup a developer is allowed to use was
 *     also the one this reported as unavailable.
 */
export async function canSignUrls(): Promise<boolean> {
  // The Storage emulator (`npm run dev:emu`) has no signed URLs: a signature
  // would name the real bucket. Uploads go through the proxy route instead.
  if (storageEmulatorOn()) return false;
  return (await getSigningIdentity()) !== null;
}

// Export convenience instances
export const adminAuth = getAdminAuth();
export const adminDb = getAdminDb();


