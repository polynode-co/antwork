import { assertFails, assertSucceeds, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc } from 'firebase/firestore';
import { createTestEnv, asUser } from './setup';

/**
 * The concurrent-signup race, pinned at the rules layer.
 *
 * `onAuthStateChanged` fires several times during an OAuth signup and every open
 * tab runs the profile write too. They all read the document before any of them
 * writes, so they all believe it is absent and all send the create-only fields.
 * One wins; for the rest the identical payload is now an update carrying
 * `subscriptionStatus`, which the rules deny by design.
 *
 * That denial is correct and must stay. What must not come back is treating it
 * as fatal — auth-context re-reads and adopts the winner instead of throwing,
 * which is what used to bounce a freshly signed-up user back to /login.
 */
const UID = 'racing_user';

let env: RulesTestEnvironment;
beforeAll(async () => { env = await createTestEnv(); });
afterAll(async () => { if (env) await env.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); });

/** What the client sends when its read said the document was absent. */
const createPayload = () => ({
  uid: UID,
  displayName: 'Racing User',
  email: 'racing@example.com',
  photoURL: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  plan: 'free',
  subscriptionStatus: 'active',
  signupTrackedAt: new Date(),
});

describe('concurrent signup writes', () => {
  it('lets the first pass create the profile', async () => {
    const db = asUser(env, UID);
    await assertSucceeds(setDoc(doc(db, `users/${UID}`), createPayload(), { merge: true }));
  });

  it('denies a second pass that still carries the create-only fields', async () => {
    const db = asUser(env, UID);
    await assertSucceeds(setDoc(doc(db, `users/${UID}`), createPayload(), { merge: true }));
    await assertFails(setDoc(doc(db, `users/${UID}`), createPayload(), { merge: true }));
  });

  it('allows a later write once the create-only fields are dropped', async () => {
    const db = asUser(env, UID);
    await assertSucceeds(setDoc(doc(db, `users/${UID}`), createPayload(), { merge: true }));
    await assertSucceeds(
      setDoc(doc(db, `users/${UID}`), {
        uid: UID,
        displayName: 'Racing User',
        email: 'racing@example.com',
        photoURL: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      }, { merge: true })
    );
  });
});
