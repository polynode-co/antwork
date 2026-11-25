// The Firestore calls the auth provider makes, in one module it loads on first
// use with `import('@/lib/profile-store')`.
//
// Every page renders inside `AuthProvider`, so the Firestore SDK stays out of
// every page's first load (#3332, `first-load-weight.test.ts`). This module is
// the one chunk a signing-in visitor fetches for it.
//
// `db` and the SDK functions are imported statically HERE, and every call that
// takes `db` is made inside this file. #3340 instead loaded `firebase/firestore`
// and `@/lib/firebase` as two separate dynamic imports and merged them
// (`{ ...sdk, db }`) in the provider. In prd that `db` was sometimes not a
// Firestore by the time `doc(db, 'users', uid)` ran, and stayed wrong until a
// full reload: the profile read threw "Expected first argument to doc() to be a
// CollectionReference, a DocumentReference or FirebaseFirestore" and the
// provider signed the visitor out in the UI (#3370). Same family as the
// undefined import binding in #3311 (src/lib/stale-deploy.ts). A normal static
// binding is what every other Firestore caller uses, and what this one used
// before #3340.
import {
  disableNetwork,
  doc,
  enableNetwork,
  getDoc,
  setDoc,
  type DocumentData,
  type DocumentReference,
  type DocumentSnapshot,
  type SetOptions,
} from 'firebase/firestore';
import { db } from './firebase';

export function userRef(uid: string): DocumentReference<DocumentData> {
  return doc(db, 'users', uid);
}

export function readUser(uid: string): Promise<DocumentSnapshot<DocumentData>> {
  return getDoc(userRef(uid));
}

export function readRef(ref: DocumentReference<DocumentData>): Promise<DocumentSnapshot<DocumentData>> {
  return getDoc(ref);
}

export function writeRef(
  ref: DocumentReference<DocumentData>,
  data: DocumentData,
  options: SetOptions,
): Promise<void> {
  return setDoc(ref, data, options);
}

/**
 * Give Firestore a fresh channel. A Firestore instance that has declared itself
 * offline waits out its own reconnect backoff; cycling the network makes it
 * try again now.
 */
export async function cycleNetwork(): Promise<void> {
  await disableNetwork(db);
  await enableNetwork(db);
}
