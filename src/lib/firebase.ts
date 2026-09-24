// Import the functions you need from the SDKs you need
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
import { connectFirestoreEmulator, getFirestore } from "firebase/firestore";
import { getStorage } from "firebase/storage";
import { getConfig } from "./config";

// Get environment-specific Firebase configuration with error handling
let app;
let authInstance;
let dbInstance;
let storageInstance;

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
  // `browserPopupRedirectResolver` is required — `initializeAuth` does not
  // install a default resolver, and `signInWithPopup` fails without one.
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
          popupRedirectResolver: browserPopupRedirectResolver,
        });
  dbInstance = getFirestore(app);
  storageInstance = getStorage(app);

  // `npm run dev:emu` only: Firestore and Auth on the local emulators (see
  // scripts/lib/emulators.js). Ports match firebase.json. The flag is inlined
  // at compile time and only the dev launcher sets it, and the NODE_ENV check
  // keeps a production build from ever honouring a stray copy. Storage is not
  // emulated — media stays in the dev bucket.
  if (
    process.env.NEXT_PUBLIC_FIREBASE_EMULATORS === "1" &&
    process.env.NODE_ENV !== "production"
  ) {
    connectFirestoreEmulator(dbInstance, "127.0.0.1", 8637);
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

// Initialize Firebase Authentication and get a reference to the service
export const auth = authInstance;
export const googleProvider = new GoogleAuthProvider();
// Force account selection prompt every time
googleProvider.setCustomParameters({
  prompt: 'select_account'
});

// Initialize Cloud Firestore and get a reference to the service
export const db = dbInstance;

// Initialize Firebase Storage and get a reference to the service
export const storage = storageInstance;

export default app; 