// Firestore and Storage on the app from ./firebase-auth, plus that module's
// Auth exports so existing imports keep one entry point.
//
// Importing this file statically puts the Firestore SDK in the importer's
// first JavaScript. Fine for the signed-in app; not for anything every page
// loads (the auth providers), which reach it with `import('@/lib/firebase')`
// (#3332, see ./firebase-auth).
import { connectFirestoreEmulator, getFirestore } from "firebase/firestore";
import { connectStorageEmulator, getStorage } from "firebase/storage";
import { auth, firebaseApp, googleProvider } from "./firebase-auth";

const dbInstance = getFirestore(firebaseApp);
const storageInstance = getStorage(firebaseApp);

// `npm run dev:emu` only: Firestore and Storage on the local emulators (Auth's
// is in ./firebase-auth). Ports match firebase.json.
if (
  process.env.NEXT_PUBLIC_FIREBASE_EMULATORS === "1" &&
  process.env.NODE_ENV !== "production"
) {
  connectFirestoreEmulator(dbInstance, "127.0.0.1", 8637);
  connectStorageEmulator(storageInstance, "127.0.0.1", 9199);
}

export { auth, googleProvider };

// Initialize Cloud Firestore and get a reference to the service
export const db = dbInstance;

// Initialize Firebase Storage and get a reference to the service
export const storage = storageInstance;

export default firebaseApp;
