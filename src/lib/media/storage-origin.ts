/**
 * Where a Firebase Storage download URL points: Google, or the local Storage
 * emulator under `npm run dev:emu`.
 *
 * The emulator serves the same `/v0/b/<bucket>/o/<path>?alt=media` shape on
 * its own origin, so every parser that reads the object path after `/o/` keeps
 * working; only the code that builds a URL or checks its host asks here.
 *
 * `NEXT_PUBLIC_FIREBASE_EMULATORS` is the one switch, set for both the server
 * and the browser by `scripts/lib/emulators.js` (which also points the Admin
 * SDK at the emulator through `FIREBASE_STORAGE_EMULATOR_HOST`). The port is
 * `firebase.json`'s. Never on in a production build, the same guard as the
 * browser SDK's emulator hook-up in `src/lib/firebase.ts`.
 */

export const FIREBASE_STORAGE_HOST = 'firebasestorage.googleapis.com';
export const STORAGE_EMULATOR_ORIGIN = 'http://127.0.0.1:9199';

export function storageEmulatorOn(): boolean {
  return process.env.NEXT_PUBLIC_FIREBASE_EMULATORS === '1' && process.env.NODE_ENV !== 'production';
}

/** `https://firebasestorage.googleapis.com`, or the emulator's origin under `dev:emu`. */
export function storageDownloadOrigin(): string {
  return storageEmulatorOn() ? STORAGE_EMULATOR_ORIGIN : `https://${FIREBASE_STORAGE_HOST}`;
}

/** The tokenless (or tokened) download URL of one object. */
export function firebaseDownloadUrl(bucketName: string, path: string, token?: string): string {
  const base = `${storageDownloadOrigin()}/v0/b/${bucketName}/o/${encodeURIComponent(path)}?alt=media`;
  return token ? `${base}&token=${token}` : base;
}

/** Whether a parsed URL is a download URL of the Storage this process uses. */
export function isStorageDownloadOrigin(url: URL): boolean {
  if (url.protocol === 'https:' && url.hostname === FIREBASE_STORAGE_HOST && url.port === '') return true;
  return storageEmulatorOn() && url.origin === STORAGE_EMULATOR_ORIGIN;
}

/** The same test on a raw string, for the callers that match by substring. */
export function mentionsStorageDownloadHost(url: string): boolean {
  return url.includes(FIREBASE_STORAGE_HOST) || (storageEmulatorOn() && url.includes(STORAGE_EMULATOR_ORIGIN));
}
