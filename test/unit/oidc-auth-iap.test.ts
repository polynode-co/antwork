/**
 * Behind IAP, the caller's own bearer token never reaches the app: IAP strips
 * Authorization and forwards `x-goog-iap-jwt-assertion` instead. These pin the
 * fallback that reads it: verified against IAP's keys and this service's IAP
 * audience, held to the same service-account allowlist, and inert wherever
 * IAP_JWT_AUDIENCE is unset (prd).
 */

const mockGet = jest.fn()
jest.mock('next/headers', () => ({
  headers: async () => ({ get: mockGet }),
}))

const mockVerify = jest.fn()
const mockKeys = jest.fn()
jest.mock('google-auth-library', () => ({
  OAuth2Client: jest.fn().mockImplementation(() => ({
    verifyIdToken: jest.fn(),
    // Wrapped: oidc-auth builds its client at import, before these consts exist.
    getIapPublicKeysAsync: (...args: unknown[]) => mockKeys(...args),
    verifySignedJwtWithCertsAsync: (...args: unknown[]) => mockVerify(...args),
  })),
}))

import { verifyGoogleOidcRequest } from '@/lib/oidc-auth'

const AUDIENCE = '/projects/1/locations/europe-west1/services/antwork-app-run-dev-01'
const SCHEDULER = 'scheduler@example-project.iam.gserviceaccount.com'

const withHeaders = (h: Record<string, string>) =>
  mockGet.mockImplementation((name: string) => h[name] ?? null)

describe('verifyGoogleOidcRequest behind IAP', () => {
  const originalEnv = { ...process.env }

  beforeEach(() => {
    mockGet.mockReset()
    mockVerify.mockReset()
    mockKeys.mockReset().mockResolvedValue({ pubkeys: { k: 'pem' } })
    process.env.K_SERVICE = 'antwork-app-run-dev-01'
    process.env.IAP_JWT_AUDIENCE = AUDIENCE
    process.env.OIDC_ALLOWED_SA_EMAILS = SCHEDULER
  })

  afterAll(() => {
    process.env = originalEnv
  })

  it('accepts an allowlisted service account from the IAP assertion', async () => {
    withHeaders({ 'x-goog-iap-jwt-assertion': 'jwt' })
    mockVerify.mockResolvedValue({ getPayload: () => ({ email: SCHEDULER }) })

    await expect(verifyGoogleOidcRequest()).resolves.toBe(SCHEDULER)
    expect(mockVerify).toHaveBeenCalledWith('jwt', { k: 'pem' }, AUDIENCE, ['https://cloud.google.com/iap'])
  })

  it('refuses a person IAP let in', async () => {
    withHeaders({ 'x-goog-iap-jwt-assertion': 'jwt' })
    mockVerify.mockResolvedValue({ getPayload: () => ({ email: 'someone@polynode.co' }) })

    await expect(verifyGoogleOidcRequest()).resolves.toBeNull()
  })

  it('refuses an assertion that fails verification', async () => {
    withHeaders({ 'x-goog-iap-jwt-assertion': 'forged' })
    mockVerify.mockRejectedValue(new Error('bad signature'))

    await expect(verifyGoogleOidcRequest()).resolves.toBeNull()
  })

  it('ignores the header where IAP is not configured', async () => {
    delete process.env.IAP_JWT_AUDIENCE
    withHeaders({ 'x-goog-iap-jwt-assertion': 'jwt' })

    await expect(verifyGoogleOidcRequest()).resolves.toBeNull()
    expect(mockVerify).not.toHaveBeenCalled()
  })
})
