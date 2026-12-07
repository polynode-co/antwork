/**
 * Whether this process can mint signed storage URLs.
 *
 * THE BUG: `/api/media/upload-url` answered 500 — "Storage signing is not
 * configured on this server" — on every local upload, and would have kept doing
 * so even after the credentials were fixed.
 *
 * `canSignUrls` inferred the answer from the environment instead of asking, and
 * got both cases wrong:
 *
 *   NODE_ENV === 'production'  -> true, unconditionally. A real misconfiguration
 *                                 in a deployed environment skipped this clear
 *                                 message and failed opaquely inside GCS.
 *   otherwise                  -> required GOOGLE_APPLICATION_CREDENTIALS, which
 *                                 only the key-file route sets. Org policy
 *                                 forbids minting those keys, and the supported
 *                                 alternative — ADC impersonation — sets no such
 *                                 variable. The one permitted local setup was
 *                                 the one it reported as unavailable.
 *
 * Both paths to a v4 signature — a private key, or the IAM signBlob API used on
 * Cloud Run where there is no key — need to know WHICH service account is
 * signing. So the real question is whether the credential exposes a
 * `client_email`, which is what these assert.
 */
const mockGetCredentials = jest.fn()

jest.mock('google-auth-library', () => ({
  GoogleAuth: jest.fn().mockImplementation(() => ({
    getCredentials: mockGetCredentials,
  })),
}))

jest.mock('firebase-admin/app', () => ({
  getApps: () => [{}],
  applicationDefault: jest.fn(),
  initializeApp: jest.fn(),
}))
jest.mock('firebase-admin/firestore', () => ({
  getFirestore: jest.fn(() => ({ settings: jest.fn() })),
}))
jest.mock('firebase-admin/auth', () => ({ getAuth: jest.fn() }))
jest.mock('firebase-admin/storage', () => ({ getStorage: jest.fn() }))

jest.mock('@/lib/config', () => ({
  getConfig: () => ({ projectId: 'p', firebase: { storageBucket: 'b' } }),
}))

describe('canSignUrls', () => {
  beforeEach(() => {
    jest.resetModules()
    mockGetCredentials.mockReset()
  })

  const load = async () => {
    const mod = await import('@/lib/firebase-admin')
    return mod
  }

  it('is false for a plain user credential, whatever NODE_ENV says', async () => {
    // Verified against real ADC: `gcloud auth application-default login` yields
    // exactly this — no client_email, so nothing can sign.
    mockGetCredentials.mockResolvedValue({ universe_domain: 'googleapis.com' })
    const { canSignUrls } = await load()
    await expect(canSignUrls()).resolves.toBe(false)
  })

  it('is true for a service-account identity, key or no key', async () => {
    // Cloud Run has no private key and signs through IAM signBlob; a key file
    // signs locally. Both expose client_email.
    mockGetCredentials.mockResolvedValue({
      client_email: 'app@example-project.iam.gserviceaccount.com',
    })
    const { canSignUrls } = await load()
    await expect(canSignUrls()).resolves.toBe(true)
  })

  it('does not take the request down when the lookup fails', async () => {
    // A metadata-server blip on Cloud Run must degrade to "cannot sign", not
    // throw out of the route.
    mockGetCredentials.mockRejectedValue(new Error('metadata server unreachable'))
    const { canSignUrls } = await load()
    await expect(canSignUrls()).resolves.toBe(false)
  })

  it('caches a positive answer', async () => {
    mockGetCredentials.mockResolvedValue({ client_email: 'sa@p.iam.gserviceaccount.com' })
    const { canSignUrls } = await load()
    await canSignUrls()
    await canSignUrls()
    // On Cloud Run this is a metadata-server round trip; once per process.
    expect(mockGetCredentials).toHaveBeenCalledTimes(1)
  })

  it('retries a negative answer, so fixing credentials needs no restart', async () => {
    mockGetCredentials.mockResolvedValueOnce({})
    mockGetCredentials.mockResolvedValueOnce({ client_email: 'sa@p.iam.gserviceaccount.com' })
    const { canSignUrls } = await load()

    await expect(canSignUrls()).resolves.toBe(false)
    await expect(canSignUrls()).resolves.toBe(true)
  })

  it('is false on the Storage emulator, even for a service account', async () => {
    // A signature names the real bucket; under `dev:emu` uploads take the
    // proxy route into the emulator instead.
    mockGetCredentials.mockResolvedValue({ client_email: 'sa@p.iam.gserviceaccount.com' })
    const saved = process.env.NEXT_PUBLIC_FIREBASE_EMULATORS
    process.env.NEXT_PUBLIC_FIREBASE_EMULATORS = '1'
    try {
      const { canSignUrls } = await load()
      await expect(canSignUrls()).resolves.toBe(false)
    } finally {
      if (saved === undefined) delete process.env.NEXT_PUBLIC_FIREBASE_EMULATORS
      else process.env.NEXT_PUBLIC_FIREBASE_EMULATORS = saved
    }
  })
})
