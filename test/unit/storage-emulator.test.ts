/**
 * Storage on the local emulator under `npm run dev:emu`.
 *
 * The emulators used to cover Firestore and Auth only, so media went to the
 * dev project's real bucket: a fresh clone without Google credentials could not
 * upload, and anyone holding them wrote to that bucket from an emulator
 * session. These pin the three pieces that keep media local: the emulator is
 * started and the SDKs are pointed at it, the URLs the app builds name it, and
 * nothing mints a signature (which would name the real bucket).
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const ROOT = join(__dirname, '..', '..');

// eslint-disable-next-line @typescript-eslint/no-require-imports
const emulators = require('../../scripts/lib/emulators');

function withEnv(vars: Record<string, string | undefined>, fn: () => void) {
  const saved: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(vars)) {
    saved[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    fn();
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

describe('dev:emu starts and wires the Storage emulator', () => {
  it('starts storage with firestore and auth', () => {
    const script = readFileSync(join(ROOT, 'scripts', 'start-emulators.js'), 'utf8');
    expect(script).toContain("'firestore,auth,storage'");
  });

  it('points both Admin SDKs at the port firebase.json gives it', () => {
    const firebaseJson = JSON.parse(readFileSync(join(ROOT, 'firebase.json'), 'utf8'));
    const port = firebaseJson.emulators.storage.port;
    expect(emulators.STORAGE_PORT).toBe(port);
    withEnv({ USE_FIREBASE_EMULATORS: '1' }, () => {
      const env = emulators.emulatorEnv();
      expect(env.FIREBASE_STORAGE_EMULATOR_HOST).toBe(`127.0.0.1:${port}`);
      expect(env.STORAGE_EMULATOR_HOST).toBe(`http://127.0.0.1:${port}`);
    });
  });

  it('adds nothing when the emulators are off', () => {
    withEnv({ USE_FIREBASE_EMULATORS: undefined }, () => {
      expect(emulators.emulatorEnv()).toEqual({});
    });
  });

  it('uses the same port for the download URLs and the browser SDK', () => {
    const firebaseJson = JSON.parse(readFileSync(join(ROOT, 'firebase.json'), 'utf8'));
    const port = firebaseJson.emulators.storage.port;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { STORAGE_EMULATOR_ORIGIN } = require('@/lib/media/storage-origin');
    expect(STORAGE_EMULATOR_ORIGIN).toBe(`http://127.0.0.1:${port}`);
    const browser = readFileSync(join(ROOT, 'src', 'lib', 'firebase.ts'), 'utf8');
    expect(browser).toContain(`connectStorageEmulator(storageInstance, "127.0.0.1", ${port})`);
  });
});

describe('storage-origin', () => {
  const load = () => {
    jest.resetModules();
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@/lib/media/storage-origin') as typeof import('@/lib/media/storage-origin');
  };

  it('builds Google download URLs normally', () => {
    withEnv({ NEXT_PUBLIC_FIREBASE_EMULATORS: undefined }, () => {
      const m = load();
      expect(m.firebaseDownloadUrl('b', 'workspaces/w/media/a b.png')).toBe(
        'https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fw%2Fmedia%2Fa%20b.png?alt=media'
      );
      expect(m.isStorageDownloadOrigin(new URL('http://127.0.0.1:9199/v0/b/b/o/x'))).toBe(false);
    });
  });

  it('builds emulator URLs under dev:emu, with the token when there is one', () => {
    withEnv({ NEXT_PUBLIC_FIREBASE_EMULATORS: '1' }, () => {
      const m = load();
      expect(m.firebaseDownloadUrl('b', 'workspaces/w/media/x.png', 't')).toBe(
        'http://127.0.0.1:9199/v0/b/b/o/workspaces%2Fw%2Fmedia%2Fx.png?alt=media&token=t'
      );
      expect(m.isStorageDownloadOrigin(new URL('http://127.0.0.1:9199/v0/b/b/o/x'))).toBe(true);
      expect(m.isStorageDownloadOrigin(new URL('https://firebasestorage.googleapis.com/v0/b/b/o/x'))).toBe(true);
      expect(m.isStorageDownloadOrigin(new URL('http://127.0.0.1:9198/v0/b/b/o/x'))).toBe(false);
    });
  });

  it('reads the object path from a parsed URL, never a substring', () => {
    withEnv({ NEXT_PUBLIC_FIREBASE_EMULATORS: '1' }, () => {
      const m = load();
      expect(
        m.storageObjectPathFromDownloadUrl('http://127.0.0.1:9199/v0/b/b/o/workspaces%2Fw%2Fx.png?alt=media')
      ).toBe('workspaces/w/x.png');
      expect(
        m.storageObjectPathFromDownloadUrl('https://firebasestorage.googleapis.com/v0/b/b/o/a%2Fb.png?alt=media&token=t')
      ).toBe('a/b.png');
      expect(m.storageObjectPathFromDownloadUrl('https://evil.test/firebasestorage.googleapis.com/v0/b/b/o/a')).toBeNull();
      expect(m.isStorageDownloadUrl('https://evil.test/?u=firebasestorage.googleapis.com')).toBe(false);
      expect(m.storageObjectPathFromDownloadUrl('not a url')).toBeNull();
      expect(m.storageObjectPathFromDownloadUrl('https://firebasestorage.googleapis.com/v0/b/b/o/%E0%A4%A')).toBeNull();
    });
  });

  it('is never on in a production build', () => {
    withEnv({ NEXT_PUBLIC_FIREBASE_EMULATORS: '1', NODE_ENV: 'production' }, () => {
      expect(load().storageEmulatorOn()).toBe(false);
    });
  });
});
