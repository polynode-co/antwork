/**
 * A plain Facebook connect that finds no Pages goes straight on to business
 * access, instead of failing with `no_facebook_pages_retry_business`.
 *
 * People got that error on the plain grant, while asking with business access connects. The
 * personal-Page users the plain grant finds see no change.
 */
const added: Array<Record<string, unknown>> = []
const userDocs: Record<string, Record<string, unknown>> = {}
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
      const query = { where: () => query, limit: () => query, get: async () => ({ empty: true, docs: [] }) }
      return {
        ...query,
        doc: () => ({ update: jest.fn() }),
        add: async (doc: Record<string, unknown>) => {
          added.push(doc)
          return { id: 'new' }
        },
      }
    },
  }),
}))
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
import { CONNECT_ORIGIN_COOKIE } from '@/lib/socials/connect-origin'
import { FACEBOOK_AUTO_CONTINUE } from '@/lib/socials/facebook-page-recovery'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
let pages: unknown[] = []
const fetchMock = jest.fn(async (input: string | URL) => {
  const url = new URL(String(input))
  if (url.pathname.endsWith('/oauth/access_token')) {
    return url.searchParams.get('grant_type') === 'fb_exchange_token'
      ? json({ access_token: 'long', expires_in: 5184000 })
      : json({ access_token: 'short', expires_in: 3600 })
  }
  if (url.pathname.endsWith('/me/accounts')) return json({ data: pages })
  if (url.pathname.endsWith('/me')) return json({ id: 'fbuser' })
  throw new Error(`unexpected fetch ${url.href}`)
})

beforeEach(() => {
  added.length = 0
  for (const k of Object.keys(userDocs)) delete userDocs[k]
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
})

type Claims = Record<string, unknown>
const back = (claims: Claims, cookie?: string) => {
  const state = signConnectState({ workspaceId: 'ws1', userId: 'u1', onboarding: false, reauthAccountId: null, ...claims })
  return callback(
    new NextRequest(`https://antwork.io/api/socials/facebook/callback?code=c&state=${state}`, {
      headers: cookie ? { cookie } : {},
    })
  )
}
const dialog = (res: Response) => new URL(res.headers.get('location') as string)
const stateOf = (url: URL) => verifyConnectState<Claims>(url.searchParams.get('state')) as Claims

describe('Facebook: no Pages on the plain grant continues into business access', () => {
  it('redirects to the dialog with business_management, and is not a failure', async () => {
    const res = await back({ businessAccess: false, surface: 'web', flowId: 'flow-1', clientLinkId: 'Link1', onboarding: true, reauthAccountId: 'acc9' })
    const url = dialog(res)
    expect(url.origin + url.pathname).toBe('https://www.facebook.com/v22.0/dialog/oauth')
    expect(url.searchParams.get('scope')!.split(',')).toContain('business_management')
    expect(url.searchParams.get('redirect_uri')).toBe('https://antwork.io/api/socials/facebook/callback')
    // A reconnect keeps `rerequest`; nothing ever forces a password prompt here.
    expect(url.searchParams.get('auth_type')).toBe('rerequest')
    expect(stateOf(url)).toMatchObject({
      workspaceId: 'ws1',
      userId: 'u1',
      clientLinkId: 'Link1',
      onboarding: true,
      reauthAccountId: 'acc9',
      businessAccess: true,
      autoContinued: true,
      flowId: 'flow-1',
    })
    expect(captureFailed).not.toHaveBeenCalled()
    expect(captureStarted).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        platform: 'facebook',
        businessAccess: true,
        recovery: FACEBOOK_AUTO_CONTINUE,
        flowId: 'flow-1',
        isReconnect: true,
        surface: 'web',
      })
    )
    // Still remembered, for the user who abandons the second leg.
    expect(userDocs.u1?.facebookNoPagesAt).toBeDefined()
    expect(added).toHaveLength(0)
  })

  it('asks for no auth_type on a fresh connect', async () => {
    const url = dialog(await back({ businessAccess: false }))
    expect(url.searchParams.get('auth_type')).toBeNull()
  })

  it('keeps a chat-started connect pointed back at the chat', async () => {
    const res = await back({ businessAccess: false }, `${CONNECT_ORIGIN_COOKIE}=mcp`)
    expect(res.headers.get('set-cookie')).toContain(`${CONNECT_ORIGIN_COOKIE}=mcp`)
    // A state minted before `surface` existed falls back to the cookie.
    expect(captureStarted).toHaveBeenCalledWith(expect.objectContaining({ surface: 'mcp' }))
  })

  it('ends on no_facebook_pages once business access also finds none', async () => {
    const res = await back({ businessAccess: true, autoContinued: true })
    expect(res.headers.get('location')).toBe('https://antwork.io/workspace/ws1/connections?error=no_facebook_pages')
    expect(captureFailed).toHaveBeenCalledWith(expect.objectContaining({ reason: 'no_facebook_pages' }))
    expect(captureStarted).not.toHaveBeenCalled()
  })

  it('continues only once per flow', async () => {
    // Even a second leg that somehow lacked business access does not loop.
    const res = await back({ businessAccess: false, autoContinued: true })
    expect(res.headers.get('location')).toContain('/connections?error=')
    expect(captureStarted).not.toHaveBeenCalled()
  })

  it('a full round: plain finds none, the business leg it mints ends on the panel', async () => {
    const first = dialog(await back({ businessAccess: false }))
    const second = await callback(
      new NextRequest(`https://antwork.io/api/socials/facebook/callback?code=c2&state=${first.searchParams.get('state')}`)
    )
    expect(second.headers.get('location')).toBe('https://antwork.io/workspace/ws1/connections?error=no_facebook_pages')
  })

  it('connects the Pages it finds, unchanged', async () => {
    pages = [{ id: 'p1', name: 'My Page', access_token: 'pt' }]
    const res = await back({ businessAccess: false })
    expect(res.headers.get('location')).toBe('https://antwork.io/workspace/ws1/connections?success=facebook_connected')
    expect(added).toEqual([expect.objectContaining({ platform: 'facebook', accountId: 'p1' })])
    expect(captureConnected).toHaveBeenCalled()
    expect(captureStarted).not.toHaveBeenCalled()
    expect(captureFailed).not.toHaveBeenCalled()
  })
})

describe('Facebook connect: the first leg signs what the second needs', () => {
  it('signs surface and a flow id, and stamps the flow id on the started event', async () => {
    principal = { userId: 'u1', workspaceId: 'ws1', surface: 'client_link', clientLinkId: 'Link1' }
    const res = await connect(new NextRequest('https://antwork.io/api/socials/facebook/connect'))
    const url = dialog(res)
    expect(url.searchParams.get('scope')).not.toContain('business_management')
    const claims = stateOf(url)
    expect(claims).toMatchObject({ businessAccess: false, surface: 'client_link', clientLinkId: 'Link1' })
    expect(typeof claims.flowId).toBe('string')
    expect(captureStarted).toHaveBeenCalledWith(expect.objectContaining({ flowId: claims.flowId, businessAccess: false }))
  })
})
