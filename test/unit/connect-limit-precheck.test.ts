/**
 * The account-limit pre-check every `/api/socials/<platform>/connect` route
 * runs before it sends the user to the provider (`connect-limit-precheck.ts`).
 * Until 2026-11-07 a user at their limit went through the provider's whole
 * login and was refused only on the way back, by the callback.
 */
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => ({}) }))

const checkLimit = jest.fn<Promise<void>, unknown[]>(async () => undefined)
jest.mock('@/lib/quota-helpers', () => ({
  checkSocialAccountLimit: (...a: unknown[]) => checkLimit(...a),
  isAccountPaymentRequired: (e: unknown) =>
    (e as { isAccountPaymentRequired?: boolean } | null)?.isAccountPaymentRequired === true,
  isSocialAccountLimitReached: (e: unknown) =>
    (e as { isSocialAccountLimitReached?: boolean } | null)?.isSocialAccountLimitReached === true,
}))

const captureFailed = jest.fn()
const captureStarted = jest.fn()
jest.mock('@/lib/social-connect-analytics', () => ({
  captureSocialConnectFailed: (...a: unknown[]) => captureFailed(...a),
  captureSocialConnectStarted: (...a: unknown[]) => captureStarted(...a),
}))

let principal: { userId: string; workspaceId: string; surface: 'web' | 'mcp' | 'client_link'; clientLinkId?: string } = {
  userId: 'member1',
  workspaceId: 'ws1',
  surface: 'web',
}
jest.mock('@/lib/socials/connect-auth', () => ({
  resolveConnectPrincipal: async () => ({ ok: true, principal }),
  connectAuthFailureResponse: jest.fn(),
}))
jest.mock('@/lib/workspace-access', () => ({ workspaceBillingOwner: async () => 'owner1' }))
jest.mock('@/lib/socials/facebook-no-pages', () => ({ recentlyFoundNoFacebookPages: async () => false }))
jest.mock('@/lib/socials/instagram-login-variant', () => ({
  INSTAGRAM_UNIFIED_HANDOFF_PARAM: 'igLogin',
  instagramLoginVariant: async () => ({ variant: 'instagram' }),
  signUnifiedHandoff: () => 'handoff',
  readUnifiedHandoff: () => null,
  wantsUnifiedOptIn: () => false,
  wantsInstagramLogin: () => false,
}))

import { NextRequest } from 'next/server'
import { GET as facebookConnect } from '@/app/api/socials/facebook/connect/route'
import { GET as instagramConnect } from '@/app/api/socials/instagram/connect/route'
import { GET as blueskyConnect } from '@/app/api/socials/bluesky/connect/route'
import { refuseConnectAtAccountLimit } from '@/lib/socials/connect-limit-precheck'

const limitError = (code: string) =>
  Object.assign(new Error('Your Pro trial includes 5 social accounts.'), {
    isSocialAccountLimitReached: true,
    code,
    used: 5,
    limit: 5,
  })
const paymentRequired = () => Object.assign(new Error('needs payment'), { isAccountPaymentRequired: true })

const request = (platform: string, query = '') =>
  new NextRequest(`https://antwork.io/api/socials/${platform}/connect?workspaceId=ws1${query}`)

beforeEach(() => {
  jest.clearAllMocks()
  checkLimit.mockImplementation(async () => undefined)
  principal = { userId: 'member1', workspaceId: 'ws1', surface: 'web' }
  process.env.APP_URL = 'https://antwork.io'
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  process.env.FACEBOOK_CLIENT_ID = 'meta-app'
  process.env.INSTAGRAM_CLIENT_ID = 'ig-app'
})

describe('a new connect with no room left', () => {
  it.each([
    ['facebook', facebookConnect],
    ['instagram', instagramConnect],
    ['bluesky', blueskyConnect],
  ] as const)('%s is refused before the provider, as the callback would refuse it', async (platform, route) => {
    checkLimit.mockRejectedValue(limitError('plan_account_limit'))
    const response = await route(request(platform))

    expect(response.headers.get('location')).toBe(
      'https://antwork.io/workspace/ws1/connections?error=plan_account_limit'
    )
    // Asked of the billing owner, for one account, with the member as actor.
    expect(checkLimit).toHaveBeenCalledWith('owner1', 1, platform, 'member1', { preflight: true })
    expect(captureFailed).toHaveBeenCalledWith({
      userId: 'owner1',
      workspaceId: 'ws1',
      platform,
      reason: 'account_limit_reached',
      refusedBeforeOauth: true,
      // Instagram and Facebook: the request's device, as their starts carry (`connect-device.ts`).
      device: platform === 'bluesky' ? undefined : { os: 'other', deviceType: 'desktop', inAppBrowser: 'none', client: null },
    })
    // It never reached a provider, so it is not a started attempt.
    expect(captureStarted).not.toHaveBeenCalled()
  })

  it("carries the refusal's own code: a member past the owner's free accounts", async () => {
    checkLimit.mockRejectedValue(limitError('owner_must_approve'))
    const response = await facebookConnect(request('facebook'))
    expect(response.headers.get('location')).toContain('?error=owner_must_approve')
  })

  it('keeps a chat connect on its chat origin', async () => {
    principal = { ...principal, surface: 'mcp' }
    checkLimit.mockRejectedValue(limitError('plan_account_limit'))
    const response = await facebookConnect(request('facebook'))
    expect(response.headers.get('set-cookie')).toContain('antwork_connect_origin=mcp')
  })
})

describe('let through to the provider', () => {
  it('a reconnect, which adds no account, is never checked', async () => {
    checkLimit.mockRejectedValue(limitError('plan_account_limit'))
    const response = await facebookConnect(request('facebook', '&reauthenticate=true&accountId=acc1'))
    expect(checkLimit).not.toHaveBeenCalled()
    expect(response.headers.get('location')).toContain('facebook.com')
    expect(captureStarted).toHaveBeenCalled()
  })

  it('a paid extra account, so the callback opens its checkout', async () => {
    checkLimit.mockRejectedValue(paymentRequired())
    const response = await instagramConnect(request('instagram'))
    expect(response.headers.get('location')).toContain('instagram.com')
    expect(captureFailed).not.toHaveBeenCalled()
  })

  it('room left: a credentials form opens as before', async () => {
    const response = await blueskyConnect(request('bluesky'))
    expect(response.headers.get('location')).toContain('/connect/bluesky/sign-in')
    expect(captureFailed).not.toHaveBeenCalled()
  })

  it('fails open when the check itself breaks: the callback still enforces it', async () => {
    checkLimit.mockRejectedValue(new Error('firestore unavailable'))
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    const response = await facebookConnect(request('facebook'))
    expect(response.headers.get('location')).toContain('facebook.com')
    expect(captureFailed).not.toHaveBeenCalled()
    warn.mockRestore()
  })
})

describe('refuseConnectAtAccountLimit', () => {
  it('asks for a client link as the link, billed to the owner', async () => {
    principal = { userId: 'owner1', workspaceId: 'ws1', surface: 'client_link', clientLinkId: 'link12345678' }
    await refuseConnectAtAccountLimit({ principal, platform: 'x', searchParams: new URLSearchParams() })
    expect(checkLimit).toHaveBeenCalledWith('owner1', 1, 'x', expect.stringMatching(/^client:/), { preflight: true })
  })
})

describe('the connect routes', () => {
  // Every connect route asks, and none keeps the old onboarding-only count
  // against a hardcoded 5.
  const fs = jest.requireActual<typeof import('fs')>('fs')
  const path = jest.requireActual<typeof import('path')>('path')
  const root = path.join(__dirname, '../../src/app/api/socials')
  const routes = [
    'facebook', 'instagram', 'instagram/unified', 'linkedin', 'x', 'threads', 'tiktok', 'youtube',
    'pinterest', 'bluesky', 'mastodon', 'discord', 'telegram', 'slack', 'google_business',
  ]
  it.each(routes)('%s runs the pre-check', (dir) => {
    const source = fs.readFileSync(path.join(root, dir, 'connect/route.ts'), 'utf8')
    expect(source).toContain('refuseConnectAtAccountLimit(')
    expect(source).not.toMatch(/size >= 5/)
  })
  it('covers every connect route there is', () => {
    const found = fs
      .readdirSync(root, { recursive: true })
      .map(String)
      .filter((f: string) => f.endsWith(`${path.sep}connect${path.sep}route.ts`) && !f.startsWith('['))
      .map((f: string) => f.slice(0, -`${path.sep}connect${path.sep}route.ts`.length))
    expect(found.sort()).toEqual([...routes].sort())
  })
})
