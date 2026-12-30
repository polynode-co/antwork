/**
 * Instagram through Meta's Unified Login (`instagram-unified-login.ts`): the
 * tester gate on Connect Instagram, the dialog URL, and the callback that
 * lists every shared IG account and lands each on its existing doc when there
 * is one, so posts and schedules carry over.
 */
const TESTER = 'TestUid020000000000000000000'

type Doc = Record<string, unknown> & { id: string }
const docs: Doc[] = []
const updates: Array<[string, Record<string, unknown>]> = []
const added: Array<Record<string, unknown>> = []
/** `oauth_sessions` writes: the account a reconnect came back with, kept for "Add @B". */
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
          return {
            size: hits.length,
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
const captureStarted = jest.fn()
const captureConnected = jest.fn()
jest.mock('@/lib/social-connect-analytics', () => ({
  captureSocialConnected: (...a: unknown[]) => captureConnected(...a),
  captureSocialConnectFailed: (...a: unknown[]) => captureFailed(...a),
  captureSocialConnectStarted: (...a: unknown[]) => captureStarted(...a),
  redirectWithConnectFailure: jest.fn(async (args: { redirectUrl: string; reason: string; loginType?: string }) => {
    captureFailed(args)
    return Response.redirect(args.redirectUrl)
  }),
  reportSocialCallbackError: jest.fn(),
}))
// The `instagram-unified-login` flag; null is "could not evaluate".
let flagOn: boolean | null = false
jest.mock('@/lib/posthog-server-client', () => ({
  getPostHogServerClient: () => ({
    evaluateFlags: async () => {
      if (flagOn === null) throw new Error('flags unavailable')
      return { getFlag: () => flagOn }
    },
  }),
}))
let principalUser = TESTER
let principalClientLink: string | undefined
jest.mock('@/lib/socials/connect-auth', () => ({
  resolveConnectPrincipal: async () => ({
    ok: true,
    principal: { userId: principalUser, workspaceId: 'ws1', surface: 'web', clientLinkId: principalClientLink },
  }),
  connectAuthFailureResponse: jest.fn(),
}))
jest.mock('@/lib/workspace-access', () => ({ workspaceBillingOwner: async (_ws: string, actor: string) => actor }))
jest.mock('@/lib/workspace-naming', () => ({ nameWorkspaceAfterAccount: jest.fn() }))
jest.mock('@/lib/quota-helpers', () => ({
  checkSocialAccountLimit: jest.fn(async () => undefined),
  isAccountPaymentRequired: () => false,
  accountLimitErrorCode: () => 'account_limit_reached',
}))
const gateReconnect = jest.fn(async () => null)
jest.mock('@/lib/socials/provision-over-allowance', () => ({
  provisionPaidAccount: jest.fn(),
  gateReconnect: (...a: unknown[]) => gateReconnect(...(a as [])),
}))
jest.mock('@/lib/storage-admin', () => ({
  storeSocialProfileImage: jest.fn(async (_u: string, _w: string, _p: string, id: string) => `https://storage/profile-${id}.jpg`),
}))

import { NextRequest } from 'next/server'
import { GET as instagramConnect } from '@/app/api/socials/instagram/connect/route'
import { GET as unifiedConnect } from '@/app/api/socials/instagram/unified/connect/route'
import { GET as unifiedCallback } from '@/app/api/socials/instagram/unified/callback/route'
import { signConnectState, verifyConnectState } from '@/lib/socials/oauth-state'
import { INSTAGRAM_UNIFIED_CONFIG_ID } from '@/lib/socials/instagram-unified-login'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const fetchMock = jest.fn()
let shared: string[] = ['111', '222']

beforeEach(() => {
  docs.length = 0
  updates.length = 0
  added.length = 0
  sessions.clear()
  captureFailed.mockReset()
  captureStarted.mockReset()
  captureConnected.mockReset()
  gateReconnect.mockClear()
  flagOn = false
  principalUser = TESTER
  principalClientLink = undefined
  shared = ['111', '222']
  process.env.APP_URL = 'https://antwork.io'
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  process.env.FACEBOOK_CLIENT_ID = 'meta-app'
  process.env.FACEBOOK_CLIENT_SECRET = 'meta-secret'
  process.env.INSTAGRAM_CLIENT_ID = 'ig-app'
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    expect(url.hostname).toBe('graph.facebook.com')
    if (url.pathname === '/v23.0/oauth/access_token') {
      const form = new URLSearchParams(String(init?.body))
      expect(form.get('client_id')).toBe('meta-app')
      expect(form.get('client_secret')).toBe('meta-secret')
      expect(form.get('redirect_uri')).toBe('https://antwork.io/api/socials/instagram/unified/callback')
      return form.get('code') === 'good' ? json({ access_token: 'sys-token', token_type: 'bearer' }) : json({ error: {} }, 400)
    }
    if (url.pathname === '/v23.0/debug_token') {
      expect(url.searchParams.get('access_token')).toBe('meta-app|meta-secret')
      return json({ data: { type: 'SYSTEM_USER', expires_at: 0, scopes: ['instagram_basic', 'instagram_manage_comments'] } })
    }
    expect(url.searchParams.get('access_token')).toBe('sys-token')
    if (url.pathname === '/v23.0/me/assigned_instagram_accounts') return json({ data: shared.map((id) => ({ id })) })
    const id = url.pathname.split('/').pop()!
    return json({ id, username: `user${id}`, profile_picture_url: `https://cdn/${id}.jpg`, followers_count: 10 })
  })
  global.fetch = fetchMock as unknown as typeof fetch
})

const req = (path: string) => new NextRequest(`https://antwork.io${path}`)
const callbackWith = (code: string, extra: Record<string, unknown> = {}) =>
  unifiedCallback(
    req(
      `/api/socials/instagram/unified/callback?code=${code}&state=${encodeURIComponent(
        signConnectState({ userId: TESTER, workspaceId: 'ws1', ...extra })!,
      )}`,
    ),
  )

describe('Connect Instagram, tester gate', () => {
  it('sends a tester to the Unified Login connect with the same parameters and a signed handoff', async () => {
    const res = await instagramConnect(req('/api/socials/instagram/connect?workspaceId=ws1&ticket=t'))
    const location = new URL(res.headers.get('location')!)
    expect(location.origin + location.pathname).toBe('https://antwork.io/api/socials/instagram/unified/connect')
    expect(location.searchParams.get('workspaceId')).toBe('ws1')
    expect(location.searchParams.get('ticket')).toBe('t')
    expect(location.searchParams.get('igLogin')).toBeTruthy()
    expect(captureStarted).not.toHaveBeenCalled()
  })

  it('keeps everyone else, and any client link, on Instagram Login', async () => {
    for (const [user, link] of [['someone', undefined], [TESTER, 'link1']] as const) {
      principalUser = user
      principalClientLink = link
      const res = await instagramConnect(req('/api/socials/instagram/connect?workspaceId=ws1'))
      expect(new URL(res.headers.get('location')!).origin).toBe('https://www.instagram.com')
    }
    expect(captureStarted).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ platform: 'instagram', loginType: 'instagram', loginVariantSource: 'flag' }),
    )
    expect(captureStarted).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ loginType: 'instagram', loginVariantSource: 'client_link' }),
    )
  })

  it('sends a new connect with the flag on through Unified Login, deciding once', async () => {
    principalUser = 'someone'
    flagOn = true
    const first = await instagramConnect(req('/api/socials/instagram/connect?workspaceId=ws1'))
    const hop = new URL(first.headers.get('location')!)
    expect(hop.pathname).toBe('/api/socials/instagram/unified/connect')
    // A flag that fails on the second hop must not bounce the user back.
    flagOn = null
    const res = await unifiedConnect(req(`${hop.pathname}${hop.search}`))
    expect(new URL(res.headers.get('location')!).origin).toBe('https://www.facebook.com')
    expect(captureStarted).toHaveBeenCalledTimes(1)
    expect(captureStarted).toHaveBeenCalledWith(
      expect.objectContaining({ platform: 'instagram', loginType: 'unified', loginVariantSource: 'flag' }),
    )
  })

  it('reconnects a Unified Login account through Unified Login, flag off, and an Instagram Login one through Instagram Login', async () => {
    principalUser = 'someone'
    docs.push({ id: 'uni', workspaceId: 'ws1', platform: 'instagram', loginType: 'unified_login' })
    docs.push({ id: 'igl', workspaceId: 'ws1', platform: 'instagram', loginType: 'instagram_business_login' })
    const uni = await instagramConnect(req('/api/socials/instagram/connect?workspaceId=ws1&reauthenticate=true&accountId=uni'))
    expect(new URL(uni.headers.get('location')!).pathname).toBe('/api/socials/instagram/unified/connect')
    flagOn = true
    const igl = await instagramConnect(req('/api/socials/instagram/connect?workspaceId=ws1&reauthenticate=true&accountId=igl'))
    expect(new URL(igl.headers.get('location')!).origin).toBe('https://www.instagram.com')
    expect(captureStarted).toHaveBeenCalledWith(
      expect.objectContaining({ isReconnect: true, loginType: 'instagram', loginVariantSource: 'reconnect' }),
    )
  })

  it('moves an Instagram Login account to Unified Login on loginVia=unified, flag off, recording opt_in', async () => {
    principalUser = 'someone'
    docs.push({ id: 'igl', workspaceId: 'ws1', platform: 'instagram', loginType: 'instagram_business_login' })
    const first = await instagramConnect(
      req('/api/socials/instagram/connect?workspaceId=ws1&reauthenticate=true&accountId=igl&loginVia=unified'),
    )
    const hop = new URL(first.headers.get('location')!)
    expect(hop.pathname).toBe('/api/socials/instagram/unified/connect')
    const res = await unifiedConnect(req(`${hop.pathname}${hop.search}`))
    const dialog = new URL(res.headers.get('location')!)
    expect(dialog.origin).toBe('https://www.facebook.com')
    expect(verifyConnectState(dialog.searchParams.get('state'))).toMatchObject({ reauthAccountId: 'igl' })
    expect(captureStarted).toHaveBeenCalledWith(
      expect.objectContaining({ isReconnect: true, loginType: 'unified', loginVariantSource: 'opt_in', creatorReads: true }),
    )
  })

  it('brings a cancelled creator-reads reconnect back naming its account, and no other connect (#496)', async () => {
    principalUser = 'someone'
    flagOn = true
    docs.push({ id: 'igl', workspaceId: 'ws1', platform: 'instagram', loginType: 'instagram_business_login' })
    docs.push({ id: 'uni', workspaceId: 'ws1', platform: 'instagram', loginType: 'unified_login' })
    const cancel = async (query: string) => {
      const first = await instagramConnect(req(`/api/socials/instagram/connect?workspaceId=ws1${query}`))
      const hop = new URL(first.headers.get('location')!)
      const dialog = new URL((await unifiedConnect(req(`${hop.pathname}${hop.search}`))).headers.get('location')!)
      const state = encodeURIComponent(dialog.searchParams.get('state')!)
      const back = await unifiedCallback(
        req(`/api/socials/instagram/unified/callback?error=access_denied&error_reason=user_denied&state=${state}`),
      )
      return new URL(back.headers.get('location')!).searchParams
    }
    const moved = await cancel('&reauthenticate=true&accountId=igl&loginVia=unified')
    expect(moved.get('declinedVia')).toBe('unified')
    expect(moved.get('accountId')).toBe('igl')
    for (const query of ['', '&loginVia=unified', '&reauthenticate=true&accountId=uni']) {
      const other = await cancel(query)
      expect(other.get('declinedVia')).toBe('unified')
      expect(other.get('accountId')).toBeNull()
    }
  })

  it('ignores loginVia=unified on a client link', async () => {
    principalUser = 'someone'
    principalClientLink = 'link1'
    const res = await instagramConnect(req('/api/socials/instagram/connect?workspaceId=ws1&loginVia=unified'))
    expect(new URL(res.headers.get('location')!).origin).toBe('https://www.instagram.com')
    expect(captureStarted).toHaveBeenCalledWith(expect.objectContaining({ loginVariantSource: 'client_link' }))
  })

  it('does not honour a handoff minted for someone else', async () => {
    principalUser = 'someone'
    flagOn = true
    const first = await instagramConnect(req('/api/socials/instagram/connect?workspaceId=ws1'))
    const hop = new URL(first.headers.get('location')!)
    principalUser = 'another'
    flagOn = false
    const res = await unifiedConnect(req(`${hop.pathname}${hop.search}`))
    const back = new URL(res.headers.get('location')!)
    expect(back.pathname).toBe('/api/socials/instagram/connect')
    expect(back.searchParams.get('igLogin')).toBeNull()
  })

  it('opens the Facebook Login for Business dialog with the Unified Login config', async () => {
    const res = await unifiedConnect(req('/api/socials/instagram/unified/connect?workspaceId=ws1'))
    const location = new URL(res.headers.get('location')!)
    expect(location.origin + location.pathname).toBe('https://www.facebook.com/dialog/oauth')
    expect(location.searchParams.get('client_id')).toBe('meta-app')
    expect(location.searchParams.get('config_id')).toBe(INSTAGRAM_UNIFIED_CONFIG_ID)
    expect(location.searchParams.get('response_type')).toBe('code')
    expect(location.searchParams.get('override_default_response_type')).toBeNull()
    expect(location.searchParams.get('redirect_uri')).toBe('https://antwork.io/api/socials/instagram/unified/callback')
    expect(location.searchParams.get('scope')).toBeNull()
    expect(verifyConnectState(location.searchParams.get('state'))).toMatchObject({ userId: TESTER, workspaceId: 'ws1' })
    expect(captureStarted).toHaveBeenCalledWith(
      expect.objectContaining({ platform: 'instagram', loginType: 'unified', loginVariantSource: 'tester' }),
    )
  })

  it('sends a non-tester who lands on the unified connect back to Instagram Login', async () => {
    principalUser = 'someone'
    const res = await unifiedConnect(req('/api/socials/instagram/unified/connect?workspaceId=ws1'))
    expect(res.headers.get('location')).toBe('https://antwork.io/api/socials/instagram/connect?workspaceId=ws1')
  })
})

describe('GET /api/socials/instagram/unified/callback', () => {
  it('connects every shared account, reading each by its IG user id, never /me', async () => {
    const res = await callbackWith('good')
    expect(res.headers.get('location')).toBe('https://antwork.io/workspace/ws1/connections?success=instagram_connected')
    expect(added).toHaveLength(2)
    expect(added[0]).toMatchObject({
      platform: 'instagram',
      accountId: '111',
      accountName: 'user111',
      accountHandle: '@user111',
      accessToken: 'sys-token',
      loginType: 'unified_login',
      tokenHealthStatus: 'healthy',
      ownerId: TESTER,
      profileImageUrl: 'https://storage/profile-111.jpg',
      grantedPermissions: ['instagram_basic', 'instagram_manage_comments'],
    })
    expect(added[1]).toMatchObject({ accountId: '222', accountName: 'user222' })
    expect(captureConnected).toHaveBeenCalledWith(expect.objectContaining({ platform: 'instagram', loginType: 'unified' }))
    // `expires_at: 0` is "never": a year's tracking value, not the 60 days of Instagram Login.
    const expiresAt = added[0].expiresAt as Date
    expect(expiresAt.getTime() - Date.now()).toBeGreaterThan(300 * 24 * 3600 * 1000)
    const paths = fetchMock.mock.calls.map(([u]) => new URL(String(u)).pathname)
    expect(paths).not.toContain('/v23.0/me')
    expect(paths).toEqual(expect.arrayContaining(['/v23.0/111', '/v23.0/222']))
  })

  it('updates an Instagram Login doc for the same account in place, and adds the other', async () => {
    docs.push({
      id: 'docA',
      workspaceId: 'ws1',
      ownerId: TESTER,
      platform: 'instagram',
      accountId: '111',
      accountHandle: '@user111',
      isActive: true,
      loginType: 'instagram_business_login',
      appScopedUserId: 'person-on-the-instagram-app',
      tokenHealthStatus: 'needs_reconnection',
    })
    const res = await callbackWith('good')
    // A switch of login type is not "already connected".
    expect(res.headers.get('location')).not.toContain('already=')
    expect(updates).toHaveLength(1)
    const [id, written] = updates[0]
    expect(id).toBe('docA')
    expect(written).toMatchObject({ accessToken: 'sys-token', loginType: 'unified_login', tokenHealthStatus: 'healthy', isActive: true })
    // The Instagram app's id for the person goes with the switch.
    expect(written.appScopedUserId).toBeNull()
    expect(gateReconnect).toHaveBeenCalledWith(expect.objectContaining({ existingAccountId: 'docA' }))
    expect(added.map((d) => d.accountId)).toEqual(['222'])
  })

  it('lands on the Instagram Login doc by username when Meta answers another id', async () => {
    shared = ['999']
    docs.push({ id: 'docB', workspaceId: 'ws1', ownerId: TESTER, platform: 'instagram', accountId: '555', accountHandle: '@user999', loginType: 'instagram_business_login' })
    await callbackWith('good')
    expect(updates.map(([id, d]) => [id, d.accountId])).toEqual([['docB', '999']])
    expect(added).toHaveLength(0)
  })

  it('upgrades the reconnected Instagram Login doc in place, even one another member owns', async () => {
    shared = ['999']
    docs.push({
      id: 'igl',
      workspaceId: 'ws1',
      ownerId: 'billing-owner',
      platform: 'instagram',
      accountId: '999',
      accountHandle: '@user999',
      isActive: true,
      loginType: 'instagram_business_login',
    })
    const res = await callbackWith('good', { reauthAccountId: 'igl' })
    expect(res.headers.get('location')).not.toContain('already=')
    expect(updates).toHaveLength(1)
    const [id, written] = updates[0]
    expect(id).toBe('igl')
    expect(written).toMatchObject({ accountId: '999', accessToken: 'sys-token', loginType: 'unified_login', facebookPageId: '', isActive: true })
    expect(added).toHaveLength(0)
    expect(captureConnected).toHaveBeenCalledWith(expect.objectContaining({ isReconnect: true, loginType: 'unified' }))
  })

  it('lands a reconnect on its Unified Login target by username when Meta answers another id', async () => {
    shared = ['999']
    docs.push({ id: 'uni', workspaceId: 'ws1', ownerId: TESTER, platform: 'instagram', accountId: '555', accountHandle: '@user999', isActive: true, loginType: 'unified_login' })
    await callbackWith('good', { reauthAccountId: 'uni' })
    expect(updates.map(([id, d]) => [id, d.accountId])).toEqual([['uni', '999']])
    expect(added).toHaveLength(0)
  })

  // #3520: three "connected" redirects in a row, and the account stayed broken.
  describe('a reconnect Meta answered with other accounts only', () => {
    const target = { id: 'docA', workspaceId: 'ws1', ownerId: TESTER, platform: 'instagram', accountId: '111', accountHandle: '@shop_a', isActive: true, loginType: 'unified_login', tokenHealthStatus: 'needs_reconnection' }

    it('does not refresh the other account connected here, and says which one came back', async () => {
      shared = ['222']
      docs.push(target, { id: 'docB', workspaceId: 'ws1', ownerId: TESTER, platform: 'instagram', accountId: '222', isActive: true, loginType: 'unified_login' })
      const res = await callbackWith('good', { reauthAccountId: 'docA' })
      const location = new URL(res.headers.get('location')!)
      expect(location.pathname).toBe('/workspace/ws1/connections')
      expect(Object.fromEntries(location.searchParams)).toEqual({
        error: 'reconnect_wrong_account',
        platform: 'instagram',
        accountId: 'docA',
        needs: 'shop_a',
        signedInAs: '@user222',
      })
      expect(updates).toHaveLength(0)
      expect(added).toHaveLength(0)
      // Already connected here: nothing to offer adding.
      expect(sessions.size).toBe(0)
      expect(captureConnected).not.toHaveBeenCalled()
      expect(captureFailed).toHaveBeenCalledWith(expect.objectContaining({ reason: 'reconnect_wrong_account', loginType: 'unified' }))
    })

    it('does not turn the target into an account that is not connected, nor add one', async () => {
      shared = ['333', '444']
      docs.push(target)
      const res = await callbackWith('good', { reauthAccountId: 'docA' })
      expect(new URL(res.headers.get('location')!).searchParams.get('signedInAs')).toBe('@user333, @user444')
      expect(updates).toHaveLength(0)
      expect(added).toHaveLength(0)
    })

    // #158: the account that came back is offered as an addition, same token.
    it('keeps the accounts not connected here and offers to add them', async () => {
      shared = ['222', '333']
      docs.push(target, { id: 'docB', workspaceId: 'ws1', ownerId: TESTER, platform: 'instagram', accountId: '222', isActive: true, loginType: 'unified_login' })
      const res = await callbackWith('good', { reauthAccountId: 'docA' })
      const location = new URL(res.headers.get('location')!)
      expect(location.searchParams.get('error')).toBe('reconnect_wrong_account')
      expect(location.searchParams.get('addAs')).toBe('@user333')
      const sessionId = location.searchParams.get('addSession')!
      expect(sessionId).toMatch(/^instagram_add_/)
      const session = sessions.get(sessionId)!
      expect(session).toMatchObject({ purpose: 'instagram_add_returned', workspaceId: 'ws1', userId: TESTER, actorId: TESTER, loginType: 'unified' })
      const accounts = session.accounts as Array<{ username: string; fields: Record<string, unknown> }>
      expect(accounts.map((a) => a.username)).toEqual(['user333'])
      expect(accounts[0].fields).toMatchObject({ accountId: '333', accessToken: 'sys-token', loginType: 'unified_login', accountType: 'business' })
      expect(updates).toHaveLength(0)
      expect(added).toHaveLength(0)
    })

    it('still reconnects the target when it is among the accounts shared', async () => {
      shared = ['222', '111']
      docs.push(target, { id: 'docB', workspaceId: 'ws1', ownerId: TESTER, platform: 'instagram', accountId: '222', isActive: true, loginType: 'unified_login' })
      const res = await callbackWith('good', { reauthAccountId: 'docA' })
      expect(res.headers.get('location')).toContain('success=instagram_connected')
      expect(updates.map(([id]) => id).sort()).toEqual(['docA', 'docB'])
      expect(updates.find(([id]) => id === 'docA')![1]).toMatchObject({ tokenHealthStatus: 'healthy', accessToken: 'sys-token' })
    })
  })

  it('says "already connected" when the one account shared is already live on Unified Login', async () => {
    shared = ['111']
    docs.push({ id: 'docA', workspaceId: 'ws1', ownerId: TESTER, platform: 'instagram', accountId: '111', isActive: true, loginType: 'unified_login' })
    const res = await callbackWith('good')
    expect(res.headers.get('location')).toContain('already=user111')
    // Connections then knows Facebook's list was the route already taken (#158).
    expect(res.headers.get('location')).toContain('alreadyVia=facebook')
  })

  // #2960: Meta's assigned list keeps every earlier share, ticked or not.
  it('leaves out an account shared earlier and connected only in another workspace', async () => {
    docs.push({ id: 'other', workspaceId: 'ws-other', ownerId: TESTER, platform: 'instagram', accountId: '111', isActive: true, loginType: 'instagram_business_login' })
    await callbackWith('good')
    expect(added.map((d) => d.accountId)).toEqual(['222'])
    expect(updates).toHaveLength(0)
  })

  it('refreshes only this workspace\'s account on a reconnect, not an earlier share from another workspace', async () => {
    docs.push(
      { id: 'here', workspaceId: 'ws1', ownerId: TESTER, platform: 'instagram', accountId: '222', isActive: true, loginType: 'unified_login' },
      { id: 'other', workspaceId: 'ws-other', ownerId: TESTER, platform: 'instagram', accountId: '111', isActive: true, loginType: 'unified_login' },
    )
    await callbackWith('good', { reauthAccountId: 'here' })
    expect(updates.map(([id]) => id)).toEqual(['here'])
    expect(added).toHaveLength(0)
  })

  it('adds an account used in another workspace when that is all Meta shared', async () => {
    shared = ['111']
    docs.push({ id: 'other', workspaceId: 'ws-other', ownerId: TESTER, platform: 'instagram', accountId: '111', isActive: true, loginType: 'unified_login' })
    await callbackWith('good')
    expect(added.map((d) => d.accountId)).toEqual(['111'])
  })

  it('names the case where no account was shared', async () => {
    shared = []
    const res = await callbackWith('good')
    expect(res.headers.get('location')).toBe('https://antwork.io/workspace/ws1/connections?error=instagram_no_accounts_shared')
    expect(added).toHaveLength(0)
    expect(captureFailed).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'instagram_no_accounts_shared', loginType: 'unified' }),
    )
  })

  it('answers a refused code through the token-exchange path, writing nothing', async () => {
    const res = await callbackWith('bad')
    expect(res.headers.get('location')).toContain('/workspace/ws1/connections?error=')
    expect(added).toHaveLength(0)
    expect(updates).toHaveLength(0)
  })
})
