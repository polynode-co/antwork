/**
 * The Bluesky sign-in submit: an app password goes in, a session comes out,
 * and only the session is ever written.
 */
const added: Array<Record<string, unknown>> = []
/** Who owns `ws1`. The connecting user, `u1`, unless a test makes them a member. */
const workspaceOwner = { id: 'u1' }
const workspaceUpdate = jest.fn()
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'workspaces') {
        return { doc: () => ({ update: workspaceUpdate, get: async () => ({ exists: true, data: () => ({ ownerId: workspaceOwner.id }) }) }) }
      }
      const query = {
        where: () => query,
        limit: () => query,
        get: async () => ({ empty: true, docs: [] }),
      }
      return {
        ...query,
        add: async (doc: Record<string, unknown>) => {
          added.push(doc)
          return { id: 'new' }
        },
        doc: () => ({ get: async () => ({ exists: false }) }),
      }
    },
  }),
}))
const captureFailed = jest.fn()
const captureConnected = jest.fn()
jest.mock('@/lib/social-connect-analytics', () => ({
  captureSocialConnected: (...a: unknown[]) => captureConnected(...a),
  captureSocialConnectFailed: (...a: unknown[]) => captureFailed(...a),
  reportSocialCallbackError: jest.fn(),
}))
jest.mock('@/lib/socials/oauth-state', () => ({
  verifyConnectState: (s: string | null) => (s === 'good' ? { userId: 'u1', workspaceId: 'ws1' } : null),
}))
jest.mock('@/lib/workspace-naming', () => ({ nameWorkspaceAfterAccount: jest.fn() }))
jest.mock('@/lib/storage-admin', () => ({ storeSocialProfileImage: jest.fn(async () => 'https://stored/avatar.jpg') }))
jest.mock('@/lib/quota-helpers', () => ({
  checkSocialAccountLimit: jest.fn(async () => undefined),
  isAccountPaymentRequired: () => false,
  isSocialAccountLimitReached: () => false,
}))
jest.mock('@/lib/socials/provision-over-allowance', () => ({
  AccountCheckoutNeeded: class extends Error {},
  provisionPaidAccount: jest.fn(),
  reconnectRequiresPayment: jest.fn(async () => false),
}))
jest.mock('node:dns/promises', () => ({ lookup: async () => [{ address: '93.184.216.34', family: 4 }] }))

import { NextRequest } from 'next/server'
import { POST } from '@/app/api/socials/bluesky/callback/route'

const APP_PASSWORD = 'abcd-efgh-ijkl-mnop'
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
const jwt = (exp: number) => `${b64({ alg: 'ES256K' })}.${b64({ exp })}.sig`
const now = Math.floor(Date.now() / 1000)

const request = (body: unknown) =>
  new NextRequest('http://localhost/api/socials/bluesky/callback', { method: 'POST', body: JSON.stringify(body) })

const fetchMock = jest.fn()
beforeEach(() => {
  added.length = 0
  captureFailed.mockReset()
  captureConnected.mockReset()
  fetchMock.mockReset()
  process.env.APP_URL = 'https://antwork.io'
  global.fetch = fetchMock as unknown as typeof fetch
  fetchMock.mockImplementation(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
    if (url.pathname === '/xrpc/com.atproto.identity.resolveHandle') return json({ did: 'did:plc:me' })
    if (url.hostname === 'plc.directory')
      return json({ service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://pds.example.com' }] })
    if (url.pathname === '/xrpc/com.atproto.server.createSession') {
      const { password } = JSON.parse(String(init?.body))
      if (password !== APP_PASSWORD) return json({ error: 'AuthenticationRequired', message: 'Invalid identifier or password' }, 401)
      return json({ did: 'did:plc:me', handle: 'me.bsky.social', accessJwt: jwt(now + 7200), refreshJwt: jwt(now + 60 * 86400), active: true })
    }
    if (url.pathname === '/xrpc/app.bsky.actor.getProfile') return json({ displayName: 'Me', avatar: 'https://cdn.bsky.app/a.jpg' })
    throw new Error(`unexpected fetch ${url}`)
  })
})

describe('POST /api/socials/bluesky/callback', () => {
  it('refuses a state we did not sign', async () => {
    const res = await POST(request({ state: 'forged', identifier: 'me.bsky.social', appPassword: APP_PASSWORD }))
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ ok: false, code: 'state_expired' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refuses an account password before it is sent anywhere', async () => {
    const res = await POST(request({ state: 'good', identifier: 'me.bsky.social', appPassword: 'hunter2hunter2' }))
    expect(await res.json()).toEqual({ ok: false, code: 'not_app_password' })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(captureFailed).toHaveBeenCalledWith(expect.objectContaining({ platform: 'bluesky', reason: 'not_app_password' }))
  })

  it('answers a wrong app password inline and counts it', async () => {
    const res = await POST(request({ state: 'good', identifier: '@me.bsky.social', appPassword: 'zzzz-zzzz-zzzz-zzzz' }))
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ ok: false, code: 'invalid_credentials' })
    expect(captureFailed).toHaveBeenCalledWith(expect.objectContaining({ reason: 'invalid_credentials' }))
    expect(added).toHaveLength(0)
  })

  it('signs in at the PDS the handle resolves to and stores the session, never the password', async () => {
    const res = await POST(request({ state: 'good', identifier: ' @Me.bsky.social ', appPassword: APP_PASSWORD }))
    expect(await res.json()).toEqual({
      ok: true,
      redirectTo: 'https://antwork.io/workspace/ws1/connections?success=bluesky_connected',
    })

    const session = fetchMock.mock.calls.find(([u]) => String(u).includes('createSession'))!
    expect(String(session[0])).toBe('https://pds.example.com/xrpc/com.atproto.server.createSession')
    expect(JSON.parse(String(session[1].body)).identifier).toBe('me.bsky.social')

    expect(added).toHaveLength(1)
    const doc = added[0]
    expect(doc).toMatchObject({
      platform: 'bluesky',
      accountId: 'did:plc:me',
      accountHandle: 'me.bsky.social',
      accountName: 'Me',
      pdsUrl: 'https://pds.example.com',
      isActive: true,
      tokenHealthStatus: 'healthy',
      billingState: 'billable',
    })
    expect(typeof doc.accessToken).toBe('string')
    expect(typeof doc.refreshToken).toBe('string')
    expect(JSON.stringify(doc)).not.toContain(APP_PASSWORD)
    expect(workspaceUpdate).toHaveBeenCalledWith(expect.objectContaining({ 'settings.socialMediaConnections.bluesky': true }))
    expect(captureConnected).toHaveBeenCalledWith(expect.objectContaining({ platform: 'bluesky', userId: 'u1' }))
  })

  it("bills a member's connection to the workspace owner, and records who connected it", async () => {
    workspaceOwner.id = 'owner-1'
    try {
      await POST(request({ state: 'good', identifier: 'me.bsky.social', appPassword: APP_PASSWORD }))
      expect(added).toHaveLength(1)
      expect(added[0]).toMatchObject({ ownerId: 'owner-1', connectedBy: 'u1' })
    } finally {
      workspaceOwner.id = 'u1'
    }
  })
})
