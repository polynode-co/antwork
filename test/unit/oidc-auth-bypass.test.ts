/**
 * The local-development bypass in `verifyGoogleOidcRequest` must never be
 * reachable from a deployed container.
 *
 * This is not hypothetical. `antwork.io` maps wholesale to this Cloud Run
 * service in the shared load balancer's url map (one `default_service` per
 * host, no path rules), so `POST https://antwork.io/api/internal/...` reaches
 * the twelve routes that mint Cloud Tasks and call `commitPost` from anywhere
 * on the internet. This function is the only thing in front of them, and it
 * used to hand out a valid caller identity to any bearer token whenever
 * NODE_ENV was not exactly 'production'.
 *
 * The guard is now two signals that must agree. These tests pin the one that
 * cannot be lost in a Dockerfile edit: K_SERVICE, which Cloud Run injects and
 * this repo never sets.
 */

const mockGet = jest.fn()
jest.mock('next/headers', () => ({
  headers: async () => ({ get: mockGet }),
}))

import { verifyGoogleOidcRequest } from '@/lib/oidc-auth'

// NODE_ENV is typed readonly, and the whole point of these tests is to prove
// what happens when it is not what we expect.
const setNodeEnv = (value: string) => {
  ;(process.env as Record<string, string | undefined>).NODE_ENV = value
}

describe('verifyGoogleOidcRequest local-dev bypass', () => {
  const originalEnv = { ...process.env }

  beforeEach(() => {
    mockGet.mockReset()
    mockGet.mockReturnValue('Bearer local-dev')
    delete process.env.K_SERVICE
    delete process.env.OIDC_ALLOWED_SA_EMAILS
  })

  afterEach(() => {
    process.env = { ...originalEnv }
  })

  it('honours the sentinel on a developer machine', () => {
    // jest.setup.js sets NODE_ENV='test', and no K_SERVICE exists off Cloud Run.
    setNodeEnv('development')

    return expect(verifyGoogleOidcRequest()).resolves.toBe('local-dev')
  })

  it('refuses the sentinel inside Cloud Run even when NODE_ENV regresses', async () => {
    // The whole point: one lost `ENV NODE_ENV production` must not open the
    // internal routes. K_SERVICE is set by the platform, so it still says no.
    process.env.K_SERVICE = 'antwork-app-run-prd-01'
    setNodeEnv('development')

    // Falls through to the allowlist path, which fails closed when unset.
    await expect(verifyGoogleOidcRequest()).resolves.toBeNull()
  })

  it('still refuses a request carrying no bearer token at all', async () => {
    mockGet.mockReturnValue(null)

    await expect(verifyGoogleOidcRequest()).resolves.toBeNull()
  })
})
