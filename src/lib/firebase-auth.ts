// The Firebase app and Auth, without Firestore or Storage.
//
// Every page renders inside `AuthProvider`, so whatever this module imports is
// in the first JavaScript of every page, the marketing pages included. Firestore
// and Storage are ~170 KB gzipped, a quarter of what a marketing page loaded,
// and an anonymous visitor never reads either (#3332). They live in
// `./firebase`, which builds on this app; code every visitor loads (the auth
// providers) reaches them only when it needs them, with
// `import('@/lib/firebase')`. `first-load-weight.test.ts` holds that line.
import { initializeApp } from "firebase/app";
import {
  browserLocalPersistence,
  connectAuthEmulator,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  GoogleAuthProvider,
  inMemoryPersistence,
  initializeAuth,
} from "firebase/auth";
import { getConfig } from "./config";
import { startsPopupHelper } from "./popup-sign-in-routes";

// Get environment-specific Firebase configuration with error handling
let app;
let authInstance;

try {
  const config = getConfig();
  const firebaseConfig = config.firebase;

  // Validate Firebase config before initializing
  const requiredFields = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId'];
  const missingFields = requiredFields.filter(field => !firebaseConfig[field as keyof typeof firebaseConfig]);

  if (missingFields.length > 0) {
    throw new Error(
      `Missing required Firebase configuration fields: ${missingFields.join(', ')}. ` +
      `Please check that Firebase configuration is properly set in src/lib/config.ts.`
    );
  }

  app = initializeApp(firebaseConfig);
  // Auth state is persisted to localStorage, NOT IndexedDB, on purpose.
  //
  // `@firebase/auth` 1.13.4 (firebase 12.17.1, pulled in by the 2026-08-17
  // dependency batch) added an `isHiding` guard to its IndexedDB persistence:
  // when the document goes hidden it closes the database and makes `_openDb`
  // throw `Database is closing/hidden` until the tab is visible again.
  //
  // `signInWithPopup` hides the opener tab by definition — the popup takes
  // focus, so `visibilityState` is `hidden` at exactly the moment Firebase
  // writes the signed-in user. All three of its internal retries run while the
  // guard is still set, so the write never lands and sign-in rejects.
  //
  // localStorage has no open/close lifecycle, so the failing code path is never
  // reached. Do NOT put `indexedDBLocalPersistence` back at the head of this
  // list: Firebase picks a persistence by an availability probe at init, while
  // the tab is still visible, and would select it again and fail later mid-write.
  //
  // `browserPopupRedirectResolver` is required for `signInWithPopup`, and
  // `initializeAuth` installs none by default. It is given here only on the
  // pages with a Google sign-in button (`startsPopupHelper`); everywhere else
  // `signInWithGoogle` passes it with the call. Given at init on a phone or in
  // Safari, Firebase loads its popup helper straight away (Google's gapi
  // script and the auth domain's iframe, ~130 KB) so a later popup opens
  // without waiting. Every marketing page did that after hydration for a
  // button it does not have, and on Android the iframe can share the page's
  // main thread (#3746).
  //
  // This module is evaluated on the server too, where the browser persistences
  // are not real class definitions and `initializeAuth` throws
  // "INTERNAL ASSERTION FAILED: Expected a class definition", taking every
  // route that imports this file down with it. The server has no auth state to
  // persist and never opens a popup, so it keeps the plain `getAuth`.
  authInstance =
    typeof window === "undefined"
      ? getAuth(app)
      : initializeAuth(app, {
          persistence: [
            browserLocalPersistence,
            browserSessionPersistence,
            inMemoryPersistence,
          ],
          ...(startsPopupHelper(window.location.pathname)
            ? { popupRedirectResolver: browserPopupRedirectResolver }
            : {}),
        });

  // `npm run dev:emu` only: Auth on the local emulator (Firestore's is in
  // ./firebase). See scripts/lib/emulators.js; ports match firebase.json. The
  // flag is inlined at compile time and only the dev launcher sets it, and the
  // NODE_ENV check keeps a production build from ever honouring a stray copy.
  if (
    process.env.NEXT_PUBLIC_FIREBASE_EMULATORS === "1" &&
    process.env.NODE_ENV !== "production"
  ) {
    connectAuthEmulator(authInstance, "http://127.0.0.1:9099", { disableWarnings: true });
  }
} catch (error) {
  // Log the error for debugging
  console.error('Firebase initialization error:', error);

  // Re-throw with a more helpful message
  const errorMessage = error instanceof Error ? error.message : String(error);
  throw new Error(
    `Failed to initialize Firebase: ${errorMessage}. ` +
    `Please check that Firebase configuration is properly set in src/lib/config.ts.`
  );
}

export const firebaseApp = app!;

// Initialize Firebase Authentication and get a reference to the service
export const auth = authInstance!;
export const googleProvider = new GoogleAuthProvider();
// Force account selection prompt every time
googleProvider.setCustomParameters({
  prompt: 'select_account'
});
