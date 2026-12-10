/**
 * #179: a new Instagram connect no longer follows the workspace's existing
 * accounts onto Facebook's dialog, so the Instagram Login callback can meet an
 * account already connected here through Facebook (Unified Login). Its token
 * works only on graph.facebook.com and `loginType` picks the host, so a plain
 * connect keeps that doc's flow and token and refreshes only its profile. A
 * reconnect through Instagram Login, or a Unified doc whose token is gone or
 * failing, takes the Instagram Login token as before.
 */
type Doc = Record<string, unknown> & { id: string }
const docs: Doc[] = []
const updates: Array<[string, Record<string, unknown>]> = []
const added: Array<Record<string, unknown>> = []
/** `oauth_sessions` writes: the account kept for "Add @B" (#158). */
const sessions = new Map<string, Record<string, unknown>>()
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'workspaces') return { doc: () => ({ update: jest.fn(async () => undefined) }) }
      const filters: Record<string, unknown> = {}
      const query = {
        where: (field: string, _op: string, value: unknown) => {
          filters[field] = value
          return query
        },
        limit: () => query,
        get: async () => {
          const hits = docs.filter((d) => Object.entries(filters).every(([k, v]) => d[k] === v))
          for (const key of Object.keys(filters)) delete filters[key]
          return {
            empty: hits.length === 0,
            docs: hits.map((d) => ({ id: d.id, get: (f: string) => d[f], data: () => d })),
          }
        },
      }
      return {
        ...query,
        doc: (id: string) => ({
          update: async (d: Record<string, unknown>) => void updates.push([id, d]),
          set: async (d: Record<string, unknown>) => void sessions.set(id, d),
          get: async () => {
            const d = docs.find((x) => x.id === id)
            return { id, exists: !!d, data: () => d }
          },
        }),
        add: async (d: Record<string, unknown>) => {
          added.push(d)
          return { id: `new${added.length}` }
        },
      }
    },
  }),
}))
const captureFailed = jest.fn()
const captureConnected = jest.fn()
jest.mock('@/lib/social-connect-analytics', () => ({
  captureSocialConnected: (...a: unknown[]) => captureConnected(...a),
  captureSocialConnectFailed: (...a: unknown[]) => captureFailed(...a),
  redirectWithConnectFailure: jest.fn(async (args: { redirectUrl: string }) => {
    captureFailed(args)
    return Response.redirect(args.redirectUrl)
  }),
  reportSocialCallbackError: jest.fn(),
}))
jest.mock('@/lib/workspace-access', () => ({ workspaceBillingOwner: async (_ws: string, actor: string) => actor }))
jest.mock('@/lib/workspace-naming', () => ({ nameWorkspaceAfterAccount: jest.fn() }))
jest.mock('@/lib/quota-helpers', () => ({
  checkSocialAccountLimit: jest.fn(async () => undefined),
  isAccountPaymentRequired: () => false,
  accountLimitErrorCode: () => 'account_limit_reached',
}))
jest.mock('@/lib/socials/provision-over-allowance', () => ({
  provisionPaidAccount: jest.fn(),
  gateReconnect: jest.fn(async () => null),
}))
jest.mock('@/lib/storage-admin', () => ({ storeSocialProfileImage: jest.fn(async () => null) }))

import { NextRequest } from 'next/server'
import { GET as instagramCallback } from '@/app/api/socials/instagram/callback/route'
import { signConnectState } from '@/lib/socials/oauth-state'

const USER = 'owner1'
const json = (body: unknown) => new Response(JSON.stringify(body))
/** Who Instagram says is signed in. */
let signedIn = { user_id: '222', username: 'shop_b' }

const unified = (extra: Record<string, unknown> = {}): Doc => ({
  id: 'docU',
  workspaceId: 'ws1',
  ownerId: USER,
  platform: 'instagram',
  accountId: '222',
  accountHandle: '@shop_b',
  accountName: 'shop_b',
  isActive: true,
  loginType: 'unified_login',
  accessToken: 'system-user-token',
  tokenHealthStatus: 'healthy',
  ...extra,
})

beforeEach(() => {
  docs.length = 0
  updates.length = 0
  added.length = 0
  sessions.clear()
  captureFailed.mockReset()
  captureConnected.mockReset()
  signedIn = { user_id: '222', username: 'shop_b' }
  process.env.APP_URL = 'https://antwork.io'
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  process.env.INSTAGRAM_CLIENT_ID = 'ig-app'
  process.env.INSTAGRAM_CLIENT_SECRET = 'ig-secret'
  global.fetch = jest.fn(async (input: string | URL) => {
    const url = new URL(String(input))
    if (url.hostname === 'api.instagram.com') return json({ data: [{ access_token: 'short', user_id: signedIn.user_id, permissions: 'instagram_business_basic' }] })
    if (url.pathname === '/access_token') return json({ access_token: 'long', expires_in: 5184000 })
    return json({ ...signedIn, id: `app-${signedIn.user_id}`, account_type: 'BUSINESS' })
  }) as unknown as typeof fetch
})

const connect = (reauthAccountId?: string) =>
  instagramCallback(
    new NextRequest(
      `https://antwork.io/api/socials/instagram/callback?code=c&state=${encodeURIComponent(
        signConnectState({ userId: USER, workspaceId: 'ws1', ...(reauthAccountId ? { reauthAccountId } : {}) })!,
      )}`,
    ),
  )

const FLOW_FIELDS = ['accountId', 'accessToken', 'mainAccessToken', 'expiresAt', 'tokenHealthStatus', 'loginType', 'appScopedUserId', 'grantedPermissions']

describe('Instagram Login callback and an account connected through Facebook', () => {
  it('keeps a working Facebook-route doc on its flow and token on a plain connect', async () => {
    docs.push(unified())
    const res = await connect()
    expect(res.headers.get('location')).toContain('already=shop_b')
    expect(updates.map(([id]) => id)).toEqual(['docU'])
    const written = updates[0][1]
    for (const field of FLOW_FIELDS) expect(written).not.toHaveProperty(field)
    expect(written).toMatchObject({ accountHandle: '@shop_b', accountName: 'shop_b', isActive: true })
    expect(added).toHaveLength(0)
  })

  it('lands on that doc by username when Instagram answers another id, never a second doc', async () => {
    docs.push(unified({ accountId: '999', accountHandle: '@Shop_B' }))
    const res = await connect()
    expect(res.headers.get('location')).toContain('already=shop_b')
    expect(updates.map(([id]) => id)).toEqual(['docU'])
    for (const field of FLOW_FIELDS) expect(updates[0][1]).not.toHaveProperty(field)
    expect(added).toHaveLength(0)
  })

  it.each([
    ['its token is failing', { tokenHealthStatus: 'needs_reconnection' }],
    ['it was switched off', { isActive: false }],
    ['its token is gone', { accessToken: undefined }],
  ])('gives the Instagram Login token to a Facebook-route doc when %s', async (_why, extra) => {
    docs.push(unified(extra))
    await connect()
    expect(updates.map(([id]) => id)).toEqual(['docU'])
    expect(updates[0][1]).toMatchObject({ accessToken: 'long', loginType: 'instagram_business_login', tokenHealthStatus: 'healthy' })
  })

  it('moves the doc to Instagram Login on a reconnect through this callback', async () => {
    docs.push(unified())
    await connect('docU')
    expect(updates.map(([id]) => id)).toEqual(['docU'])
    expect(updates[0][1]).toMatchObject({ accessToken: 'long', loginType: 'instagram_business_login' })
  })

  it('still refreshes the token of an Instagram Login doc', async () => {
    docs.push(unified({ loginType: 'instagram_business_login', accessToken: 'old' }))
    await connect()
    expect(updates[0][1]).toMatchObject({ accessToken: 'long', loginType: 'instagram_business_login', accountId: '222' })
  })

  it('adds a new account next to a Facebook-route one', async () => {
    docs.push(unified({ accountId: '111', accountHandle: '@shop_a', accountName: 'shop_a' }))
    const res = await connect()
    expect(res.headers.get('location')).toBe('https://antwork.io/workspace/ws1/connections?success=instagram_connected')
    expect(updates).toHaveLength(0)
    expect(added).toHaveLength(1)
    expect(added[0]).toMatchObject({ accountId: '222', loginType: 'instagram_business_login', accessToken: 'long' })
  })
})
