import { assertFails, assertSucceeds, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { getMetadata, list, listAll, ref, uploadBytes, type FirebaseStorage } from 'firebase/storage';
import { createStorageTestEnv, HAS_STORAGE_EMULATOR, STORAGE_BUCKET } from './setup';

/**
 * Security-rules suite for storage.rules.
 *
 * Public prefixes grant `get` only: a stranger holding one file's URL can
 * fetch that file, but cannot list the folder it sits in and so cannot find
 * the rest of a workspace's media. `read` would grant both.
 */

const WS = 'ws_1';
const OWNER = 'user_owner';
const BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

const PUBLIC_FILES = [
  `workspaces/${WS}/media/draft.png`,
  `workspaces/${WS}/logo/logo.png`,
  'landing/hero.png',
  `social-profiles/${WS}/avatar.png`,
];
const SIGNED_IN_FILES = [`posts/${OWNER}/old.png`, `users/${OWNER}/profile/me.png`];

const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/'));

let env: RulesTestEnvironment;

const describeStorage: jest.Describe = HAS_STORAGE_EMULATOR ? describe : describe.skip;

const anon = (): FirebaseStorage => env.unauthenticatedContext().storage(STORAGE_BUCKET) as unknown as FirebaseStorage;
const user = (uid: string): FirebaseStorage =>
  env.authenticatedContext(uid, { email_verified: true }).storage(STORAGE_BUCKET) as unknown as FirebaseStorage;

describeStorage('storage.rules', () => {
  beforeAll(async () => {
    env = await createStorageTestEnv();
  });

  afterAll(async () => {
    if (env) await env.cleanup();
  });

  beforeEach(async () => {
    await env.clearStorage();
    // Seeded with rules off, so a rule change cannot hide behind a failed seed.
    await env.withSecurityRulesDisabled(async (ctx) => {
      const storage = ctx.storage(STORAGE_BUCKET) as unknown as FirebaseStorage;
      for (const path of [...PUBLIC_FILES, ...SIGNED_IN_FILES, `workspaces/${WS}/media/other.png`]) {
        await uploadBytes(ref(storage, path), BYTES, { contentType: 'image/png' });
      }
    });
  });

  describe('public prefixes', () => {
    it.each(PUBLIC_FILES)('anyone can fetch %s by its path', async (path) => {
      await assertSucceeds(getMetadata(ref(anon(), path)));
    });

    it.each(PUBLIC_FILES)('nobody signed out can list the folder of %s', async (path) => {
      await assertFails(listAll(ref(anon(), folderOf(path))));
      await assertFails(list(ref(anon(), folderOf(path)), { maxResults: 10 }));
    });

    it('a signed-in stranger cannot list a workspace media folder either', async () => {
      await assertFails(listAll(ref(user('user_stranger'), `workspaces/${WS}/media`)));
    });

    it('nobody can list the workspace root', async () => {
      await assertFails(listAll(ref(anon(), `workspaces/${WS}`)));
      await assertFails(listAll(ref(anon(), 'workspaces')));
    });
  });

  describe('user-scoped prefixes', () => {
    it.each(SIGNED_IN_FILES)('a signed-out caller cannot fetch %s or list its folder', async (path) => {
      await assertFails(getMetadata(ref(anon(), path)));
      await assertFails(listAll(ref(anon(), folderOf(path))));
    });

    it.each(SIGNED_IN_FILES)('the owner can still fetch %s', async (path) => {
      await assertSucceeds(getMetadata(ref(user(OWNER), path)));
    });

    it.each(SIGNED_IN_FILES)('another signed-in user cannot fetch %s or list its folder', async (path) => {
      await assertFails(getMetadata(ref(user('user_stranger'), path)));
      await assertFails(listAll(ref(user('user_stranger'), folderOf(path))));
    });

    it.each(SIGNED_IN_FILES)('even the owner cannot list the folder of %s', async (path) => {
      await assertFails(listAll(ref(user(OWNER), folderOf(path))));
    });

    it.each(SIGNED_IN_FILES)('an unverified sign-in with the owner uid cannot fetch %s', async (path) => {
      const unverified = env
        .authenticatedContext(OWNER, { email_verified: false })
        .storage(STORAGE_BUCKET) as unknown as FirebaseStorage;
      await assertFails(getMetadata(ref(unverified, path)));
    });
  });

  describe('writes', () => {
    it.each([...PUBLIC_FILES, ...SIGNED_IN_FILES])('no client can write %s', async (path) => {
      await assertFails(uploadBytes(ref(anon(), path), BYTES));
      await assertFails(uploadBytes(ref(user(OWNER), path), BYTES));
    });
  });
});
