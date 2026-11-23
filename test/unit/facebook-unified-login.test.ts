/**
 * Facebook's Unified Login split (`facebook-login-variant.ts`): who gets which
 * flow, the Facebook Login for Business dialog it sends, and a callback that
 * keeps the system-user token's Pages as never-expiring with no second leg.
 */
type Doc = Record<string, unknown> & { id: string }
const docs: Doc[] = []
const added: Array<Record<string, unknown>> = []
const userDocs: Record<string, Record<string, unknown>> = {}
let failReads = false
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'users') {
        return {
          doc: (id: string) => ({
            set: async (d: Record<string, unknown>) => void (userDocs[id] = { ...userDocs[id], ...d }),
            get: async () => ({ get: (f: string) => userDocs[id]?.[f] }),
          }),
        }
      }
      if (name === 'workspaces') return { doc: () => ({ update: jest.fn() }) }
      const filters: Record<string, unknown> = {}
      const query = {
        where: (field: string, _op: string, value: unknown) => {
          filters[field] = value
          return query
        },
        limit: () => query,
        get: async () => {
          if (failReads) throw new Error('firestore down')
          const hits = docs.filter((d) => Object.entries(filters).every(([k, v]) => d[k] === v))
          return { empty: hits.length === 0, docs: hits.map((d) => ({ id: d.id, data: () => d })) }
        },
      }
      return {
        ...query,
        doc: (id: string) => ({
          update: jest.fn(),
          get: async () => {
            if (failReads) throw new Error('firestore down')
            const d = docs.find((x) => x.id === id)
            return { id, exists: !!d, data: () => d }
          },
        }),
        add: async (doc: Record<string, unknown>) => {
          added.push(doc)
          return { id: 'new' }
        },
      }
    },
  }),
}))

let flagValue: boolean | undefined = false
let flagThrows = false
const evaluateFlags = jest.fn(async () => {
  if (flagThrows) throw new Error('flags 500')
  return { getFlag: (key: string) => (key === 'facebook-unified-login' ? flagValue : undefined) }
})
jest.mock('@/lib/posthog-server-client', () => ({ getPostHogServerClient: () => ({ evaluateFlags }) }))

const captureFailed = jest.fn()
const captureConnected = jest.fn()
const captureStarted = jest.fn()
jest.mock('@/lib/social-connect-analytics', () => ({
  captureSocialConnected: (...a: unknown[]) => captureConnected(...a),
  captureSocialConnectFailed: (...a: unknown[]) => captureFailed(...a),
  captureSocialConnectStarted: (...a: unknown[]) => captureStarted(...a),
  redirectWithConnectFailure: jest.fn(async (args: { redirectUrl: string; reason: string }) => {
    captureFailed(args)
    return Response.redirect(args.redirectUrl)
  }),
  reportSocialCallbackError: jest.fn(),
}))
let principal: Record<string, unknown> = { userId: 'u1', workspaceId: 'ws1', surface: 'web' }
jest.mock('@/lib/socials/connect-auth', () => ({
  resolveConnectPrincipal: async () => ({ ok: true, principal }),
  connectAuthFailureResponse: jest.fn(),
}))
jest.mock('@/lib/socials/connect-limit-precheck', () => ({ refuseConnectAtAccountLimit: async () => null }))
jest.mock('@/lib/workspace-access', () => ({ workspaceBillingOwner: async (_ws: string, actor: string) => actor }))
jest.mock('@/lib/workspace-naming', () => ({ nameWorkspaceAfterAccount: jest.fn() }))
jest.mock('@/lib/quota-helpers', () => ({
  checkSocialAccountLimit: jest.fn(async () => undefined),
  isSocialAccountLimitReached: () => false,
}))
jest.mock('@/lib/socials/provision-over-allowance', () => ({
  includedSlotsLeft: jest.fn(async () => 0),
  resolveSelectionBilling: jest.fn(),
}))
jest.mock('@/lib/socials/reauth-target', () => ({ resolveReauthTargetDoc: async () => null }))
jest.mock('@/lib/storage-admin', () => ({ storeSocialProfileImage: async () => 'https://img' }))

import { NextRequest } from 'next/server'
import { GET as connect } from '@/app/api/socials/facebook/connect/route'
import { GET as callback } from '@/app/api/socials/facebook/callback/route'
import { signConnectState, verifyConnectState } from '@/lib/socials/oauth-state'
import { FACEBOOK_UNIFIED_CONFIG_ID, facebookLoginVariant } from '@/lib/socials/facebook-login-variant'

const TESTER = 'TestUid020000000000000000000'
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
let pages: unknown[] = []
const fetched: string[] = []
const fetchMock = jest.fn(async (input: string | URL) => {
  const url = new URL(String(input))
  fetched.push(url.pathname + (url.searchParams.get('grant_type') ? `?grant_type=${url.searchParams.get('grant_type')}` : ''))
  if (url.pathname.endsWith('/oauth/access_token')) {
    return url.searchParams.get('grant_type') === 'fb_exchange_token'
      ? json({ access_token: 'long', expires_in: 5184000 })
      : json({ access_token: 'short', expires_in: 3600 })
  }
  if (url.pathname.endsWith('/me/accounts')) return json({ data: pages })
  if (url.pathname.endsWith('/me')) return json({ id: 'fbuser' })
  throw new Error(`unexpected fetch ${url.href}`)
})

let warn: jest.SpyInstance
beforeEach(() => {
  docs.length = 0
  added.length = 0
  fetched.length = 0
  for (const k of Object.keys(userDocs)) delete userDocs[k]
  failReads = false
  flagValue = false
  flagThrows = false
  evaluateFlags.mockClear()
  captureFailed.mockReset()
  captureConnected.mockReset()
  captureStarted.mockReset()
  pages = []
  principal = { userId: 'u1', workspaceId: 'ws1', surface: 'web' }
  process.env.APP_URL = 'https://antwork.io'
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  process.env.FACEBOOK_CLIENT_ID = 'fb-client'
  process.env.FACEBOOK_CLIENT_SECRET = 'fb-secret'
  global.fetch = fetchMock as unknown as typeof fetch
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
  jest.spyOn(console, 'log').mockImplementation(() => {})
  jest.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => warn.mockRestore())

const decide = (userId: string | null, extra: Partial<Parameters<typeof facebookLoginVariant>[1]> = {}) =>
  facebookLoginVariant(userId, { workspaceId: 'ws1', ...extra })

describe('facebookLoginVariant', () => {
  it('splits a new connect by the flag', async () => {
    flagValue = true
    expect(await decide('u1')).toEqual({ variant: 'unified', source: 'flag' })
    flagValue = false
    expect(await decide('u1')).toEqual({ variant: 'facebook', source: 'flag' })
  })

  it('falls back to Facebook Login when the flag cannot be read', async () => {
    flagThrows = true
    expect(await decide('u1')).toEqual({ variant: 'facebook', source: 'fallback' })
    flagThrows = false
    flagValue = undefined
    expect(await decide('u1')).toEqual({ variant: 'facebook', source: 'fallback' })
  })

  it('never splits a client link, and always sends a tester to Unified', async () => {
    flagValue = true
    expect(await decide('u1', { clientLinkId: 'L1' })).toEqual({ variant: 'facebook', source: 'client_link' })
    expect(await decide('client:L1')).toEqual({ variant: 'facebook', source: 'client_link' })
    flagValue = false
    expect(await decide(TESTER)).toEqual({ variant: 'unified', source: 'tester' })
  })

  it("keeps a reconnect on its Page's flow", async () => {
    flagValue = true
    docs.push({ id: 'a1', workspaceId: 'ws1', platform: 'facebook', loginType: 'unified_login' })
    docs.push({ id: 'a2', workspaceId: 'ws1', platform: 'facebook' })
    expect(await decide('u1', { isReconnect: true, reauthAccountId: 'a1' })).toEqual({ variant: 'unified', source: 'reconnect' })
    expect(await decide('u1', { isReconnect: true, reauthAccountId: 'a2' })).toEqual({ variant: 'facebook', source: 'reconnect' })
    expect(await decide('u1', { isReconnect: true })).toEqual({ variant: 'facebook', source: 'reconnect' })
    expect(evaluateFlags).not.toHaveBeenCalled()
  })

  it("keeps a workspace that already has Facebook on its Pages' flow", async () => {
    flagValue = true
    docs.push({ id: 'a1', workspaceId: 'ws1', platform: 'facebook' })
    expect(await decide('u1')).toEqual({ variant: 'facebook', source: 'existing_account' })
    docs[0].loginType = 'unified_login'
    expect(await decide('u1')).toEqual({ variant: 'unified', source: 'existing_account' })
  })

  it('fails closed to Facebook Login when the account read fails', async () => {
    flagValue = true
    failReads = true
    expect(await decide('u1')).toEqual({ variant: 'facebook', source: 'fallback' })
  })
})

const location = (res: Response) => new URL(res.headers.get('location') as string)
const stateOf = (url: URL) => verifyConnectState<Record<string, unknown>>(url.searchParams.get('state')) as Record<string, unknown>

describe('Facebook connect: the Unified arm', () => {
  it('sends the Facebook Login for Business dialog with the configuration, not scopes', async () => {
    flagValue = true
    const url = location(await connect(new NextRequest('https://antwork.io/api/socials/facebook/connect')))
    expect(url.searchParams.get('config_id')).toBe(FACEBOOK_UNIFIED_CONFIG_ID)
    expect(url.searchParams.get('scope')).toBeNull()
    expect(url.searchParams.get('override_default_response_type')).toBeNull()
    expect(url.searchParams.get('response_type')).toBe('code')
    expect(url.searchParams.get('redirect_uri')).toBe('https://antwork.io/api/socials/facebook/callback')
    expect(stateOf(url)).toMatchObject({ loginType: 'unified', loginVariantSource: 'flag', businessAccess: false })
    expect(captureStarted).toHaveBeenCalledWith(
      expect.objectContaining({ platform: 'facebook', loginType: 'unified', loginVariantSource: 'flag', businessAccess: false })
    )
  })

  it('ignores the business-access escalation, which Unified already is', async () => {
    flagValue = true
    userDocs.u1 = { facebookNoPagesAt: new Date() }
    const url = location(
      await connect(new NextRequest('https://antwork.io/api/socials/facebook/connect?businessAccess=true'))
    )
    expect(url.searchParams.get('config_id')).toBe(FACEBOOK_UNIFIED_CONFIG_ID)
    expect(stateOf(url)).toMatchObject({ businessAccess: false })
  })

  it('leaves the Facebook Login arm on scopes', async () => {
    const url = location(await connect(new NextRequest('https://antwork.io/api/socials/facebook/connect')))
    expect(url.searchParams.get('config_id')).toBeNull()
    expect(url.searchParams.get('scope')).toContain('pages_manage_posts')
    expect(stateOf(url)).toMatchObject({ loginType: 'facebook', loginVariantSource: 'flag' })
  })
})

const back = (claims: Record<string, unknown>) => {
  const state = signConnectState({ workspaceId: 'ws1', userId: 'u1', onboarding: false, reauthAccountId: null, businessAccess: false, ...claims })
  return callback(new NextRequest(`https://antwork.io/api/socials/facebook/callback?code=c&state=${state}`))
}

describe('Facebook callback: the Unified arm', () => {
  it('saves the Pages as never-expiring, with no long-lived exchange and no app-scoped id', async () => {
    pages = [{ id: 'p1', name: 'My Page', access_token: 'pt' }]
    const before = Date.now()
    const res = await back({ loginType: 'unified' })
    expect(res.headers.get('location')).toBe('https://antwork.io/workspace/ws1/connections?success=facebook_connected')
    expect(fetched).not.toContain('/v21.0/oauth/access_token?grant_type=fb_exchange_token')
    expect(fetched).not.toContain('/v21.0/me')
    expect(added).toEqual([
      expect.objectContaining({ platform: 'facebook', accountId: 'p1', loginType: 'unified_login', appScopedUserId: null }),
    ])
    const expiresAt = (added[0].expiresAt as { toMillis: () => number }).toMillis()
    expect(expiresAt - before).toBeGreaterThan(300 * 24 * 60 * 60 * 1000)
    expect(captureConnected).toHaveBeenCalledWith(expect.objectContaining({ platform: 'facebook', loginType: 'unified' }))
  })

  it('ends on no_facebook_pages with no second leg when Unified finds none', async () => {
    const res = await back({ loginType: 'unified' })
    expect(res.headers.get('location')).toBe('https://antwork.io/workspace/ws1/connections?error=no_facebook_pages')
    expect(captureStarted).not.toHaveBeenCalled()
    expect(captureFailed).toHaveBeenCalledWith(expect.objectContaining({ reason: 'no_facebook_pages', loginType: 'unified' }))
    expect(userDocs.u1?.facebookNoPagesAt).toBeUndefined()
  })

  it('marks Pages from Facebook Login as such, and a state from before the split too', async () => {
    pages = [{ id: 'p1', name: 'My Page', access_token: 'pt' }]
    await back({})
    expect(added).toEqual([expect.objectContaining({ loginType: 'facebook_login', appScopedUserId: 'fbuser' })])
    expect(fetched).toContain('/v21.0/oauth/access_token?grant_type=fb_exchange_token')
    expect(captureConnected).toHaveBeenCalledWith(expect.objectContaining({ loginType: 'facebook' }))
  })
})

// #3255: every failure says which dialog it came back from, so the split
// needs no join from failure back to start.
describe('Facebook callback: login_type on every failure', () => {
  const signed = (claims: Record<string, unknown>) =>
    signConnectState({ workspaceId: 'ws1', userId: 'u1', onboarding: false, reauthAccountId: null, businessAccess: false, ...claims })

  it('carries the arm on a decline in either dialog', async () => {
    for (const loginType of ['unified', 'facebook'] as const) {
      captureFailed.mockReset()
      const res = await callback(
        new NextRequest(
          `https://antwork.io/api/socials/facebook/callback?error=access_denied&error_reason=user_denied&state=${signed({ loginType })}`
        )
      )
      expect(res.headers.get('location')).toContain('/workspace/ws1/connections?error=connect_cancelled')
      expect(captureFailed).toHaveBeenCalledWith(expect.objectContaining({ reason: 'user_denied', loginType }))
    }
  })

  it('reads a state from before the split, and an invalid scope, as Facebook Login', async () => {
    await callback(
      new NextRequest(`https://antwork.io/api/socials/facebook/callback?error_code=100&error_message=x&state=${signed({})}`)
    )
    expect(captureFailed).toHaveBeenCalledWith(expect.objectContaining({ reason: 'facebook_invalid_scope', loginType: 'facebook' }))
  })

  it('carries the arm on the catch-all', async () => {
    fetchMock.mockImplementationOnce(async () => {
      throw new Error('network down')
    })
    await back({ loginType: 'unified' })
    expect(captureFailed).toHaveBeenCalledWith(expect.objectContaining({ reason: 'connection_failed', loginType: 'unified' }))
  })
})
