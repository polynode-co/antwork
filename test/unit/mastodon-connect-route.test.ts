/**
 * The Mastodon connect: the server form's submit (`authorize`) and the OAuth
 * callback. Everything the callback trusts comes from the state `authorize`
 * signed, never from the query.
 */
const added: Array<Record<string, unknown>> = []
const apps: Record<string, Record<string, unknown>> = {}
const workspaceUpdate = jest.fn()
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'workspaces') {
        return { doc: () => ({ update: workspaceUpdate, get: async () => ({ exists: true, data: () => ({ ownerId: 'u1' }) }) }) }
      }
      if (name === 'mastodon_apps') {
        return {
          doc: (id: string) => ({
            get: async () => ({ exists: id in apps, data: () => apps[id] }),
            set: async (d: Record<string, unknown>) => void (apps[id] = d),
            create: async (d: Record<string, unknown>) => void (apps[id] = d),
            delete: async () => void delete apps[id],
          }),
        }
      }
      const query = { where: () => query, limit: () => query, get: async () => ({ empty: true, docs: [] }) }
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
  redirectWithConnectFailure: jest.fn(async ({ redirectUrl }: { redirectUrl: string }) => Response.redirect(redirectUrl)),
  reportSocialCallbackError: jest.fn(),
}))
jest.mock('@/lib/workspace-naming', () => ({ nameWorkspaceAfterAccount: jest.fn() }))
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
const resolved: Record<string, string> = {}
jest.mock('node:dns/promises', () => ({
  lookup: async (host: string) => [{ address: resolved[host] ?? '93.184.216.34', family: 4 }],
}))

import { NextRequest } from 'next/server'
import { POST as authorize } from '@/app/api/socials/mastodon/authorize/route'
import { GET as callback } from '@/app/api/socials/mastodon/callback/route'
import { signConnectState, verifyConnectState } from '@/lib/socials/oauth-state'

const fetchMock = jest.fn()
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

const authorizeRequest = (body: unknown) =>
  new NextRequest('http://localhost/api/socials/mastodon/authorize', { method: 'POST', body: JSON.stringify(body) })

beforeEach(() => {
  added.length = 0
  for (const key of Object.keys(apps)) delete apps[key]
  for (const key of Object.keys(resolved)) delete resolved[key]
  captureFailed.mockReset()
  captureConnected.mockReset()
  workspaceUpdate.mockReset()
  process.env.APP_URL = 'https://antwork.io'
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    switch (url.pathname) {
      case '/api/v2/instance':
        return url.hostname === 'blog.example'
          ? new Response('<html></html>', { status: 200 })
          : json({ domain: url.hostname, title: 'M', version: '4.3.0', configuration: { statuses: { max_characters: 1000 } } })
      case '/api/v1/instance':
        return new Response('<html></html>', { status: 200 })
      case '/api/v1/apps':
        return json({ client_id: 'cid', client_secret: 'csecret' })
      case '/.well-known/oauth-authorization-server':
        return json({ code_challenge_methods_supported: ['S256'] })
      case '/oauth/token': {
        const form = new URLSearchParams(String(init?.body))
        if (form.get('code') !== 'good-code') return json({ error: 'invalid_grant' }, 400)
        expect(form.get('client_secret')).toBe('csecret')
        expect(form.get('code_verifier')).toBeTruthy()
        return json({ access_token: 'tok', token_type: 'Bearer', scope: 'read write:statuses write:media' })
      }
      case '/api/v1/accounts/verify_credentials':
        return json({ id: '109', username: 'me', acct: 'me', display_name: 'Me', avatar_static: 'https://files.m.example/a.png' })
      default:
        throw new Error(`unexpected fetch ${url}`)
    }
  })
  global.fetch = fetchMock as unknown as typeof fetch
})

const formState = () => signConnectState({ userId: 'u1', workspaceId: 'ws1', timestamp: Date.now(), onboarding: false })!

describe('POST /api/socials/mastodon/authorize', () => {
  it('refuses a state we did not sign, before any request', async () => {
    const res = await authorize(authorizeRequest({ state: 'forged', instance: 'm.example' }))
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ ok: false, code: 'state_expired' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refuses a private address, counted, before any request', async () => {
    const res = await authorize(authorizeRequest({ state: formState(), instance: '127.0.0.1' }))
    expect(await res.json()).toEqual({ ok: false, code: 'invalid_instance' })
    resolved['sneaky.example'] = '10.0.0.7'
    const res2 = await authorize(authorizeRequest({ state: formState(), instance: 'sneaky.example' }))
    expect(await res2.json()).toEqual({ ok: false, code: 'instance_not_allowed' })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(captureFailed).toHaveBeenCalledWith(expect.objectContaining({ platform: 'mastodon', reason: 'instance_not_allowed' }))
  })

  it('refuses a website that is not Mastodon', async () => {
    const res = await authorize(authorizeRequest({ state: formState(), instance: 'blog.example' }))
    expect(await res.json()).toEqual({ ok: false, code: 'not_mastodon' })
  })

  it('registers once and sends the browser to the server\'s consent screen with PKCE', async () => {
    const res = await authorize(authorizeRequest({ state: formState(), instance: '@me@M.Example' }))
    const body = await res.json()
    expect(body.ok).toBe(true)
    const url = new URL(body.redirectTo)
    expect(url.origin + url.pathname).toBe('https://m.example/oauth/authorize')
    expect(url.searchParams.get('client_id')).toBe('cid')
    expect(url.searchParams.get('redirect_uri')).toBe('https://antwork.io/api/socials/mastodon/callback')
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    const claims = verifyConnectState<Record<string, unknown>>(url.searchParams.get('state'))
    expect(claims).toMatchObject({ userId: 'u1', workspaceId: 'ws1', instance: 'https://m.example', clientId: 'cid', maxCharacters: 1000 })
    expect(typeof claims!.v).toBe('string')
    expect(apps['m.example']).toMatchObject({ clientId: 'cid', clientSecret: 'csecret' })

    await authorize(authorizeRequest({ state: formState(), instance: 'm.example' }))
    expect(fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/api/v1/apps'))).toHaveLength(1)
  })
})

async function consentState(): Promise<string> {
  const res = await authorize(authorizeRequest({ state: formState(), instance: 'm.example' }))
  return new URL((await res.json()).redirectTo).searchParams.get('state')!
}

const callbackRequest = (query: Record<string, string>) =>
  new NextRequest(`http://localhost/api/socials/mastodon/callback?${new URLSearchParams(query)}`)

describe('GET /api/socials/mastodon/callback', () => {
  it('exchanges the code at the server the state names and saves the account', async () => {
    const state = await consentState()
    const res = await callback(callbackRequest({ code: 'good-code', state }))
    expect(res.headers.get('location')).toBe('https://antwork.io/workspace/ws1/connections?success=mastodon_connected')
    const token = fetchMock.mock.calls.find(([u]) => String(u).endsWith('/oauth/token'))!
    expect(String(token[0])).toBe('https://m.example/oauth/token')

    expect(added).toHaveLength(1)
    expect(added[0]).toMatchObject({
      platform: 'mastodon',
      accountId: 'm.example:109',
      accountHandle: 'me@m.example',
      accountName: 'Me',
      instanceUrl: 'https://m.example',
      maxCharacters: 1000,
      accessToken: 'tok',
      profileImageUrl: 'https://files.m.example/a.png',
      isActive: true,
      billingState: 'billable',
    })
    expect(workspaceUpdate).toHaveBeenCalledWith(expect.objectContaining({ 'settings.socialMediaConnections.mastodon': true }))
    expect(captureConnected).toHaveBeenCalledWith(expect.objectContaining({ platform: 'mastodon' }))
  })

  // The pre-publish token check and the health check refuse an account with
  // no expiresAt; without it every publish said "needs to be reconnected".
  it('saves a far-future expiresAt, since Mastodon tokens do not expire', async () => {
    const state = await consentState()
    await callback(callbackRequest({ code: 'good-code', state }))
    const expiresAt = added[0].expiresAt as { toMillis: () => number }
    expect(expiresAt?.toMillis()).toBeGreaterThan(Date.now() + 5 * 365 * 24 * 60 * 60 * 1000)
  })

  it('refuses the form\'s state, which names no server', async () => {
    const res = await callback(callbackRequest({ code: 'good-code', state: formState() }))
    expect(res.headers.get('location')).toContain('error=invalid_state')
    expect(added).toHaveLength(0)
  })

  it('answers a declined consent through the provider-error path', async () => {
    const state = await consentState()
    const res = await callback(callbackRequest({ error: 'access_denied', state }))
    expect(res.headers.get('location')).toContain('error=connect_cancelled')
    expect(added).toHaveLength(0)
  })

  it('refuses a code once the stored client changed under it', async () => {
    const state = await consentState()
    apps['m.example'].clientId = 'someone-else'
    const res = await callback(callbackRequest({ code: 'good-code', state }))
    expect(res.headers.get('location')).toContain('error=mastodon_auth_failed')
    expect(added).toHaveLength(0)
  })

  it('reports a rejected code as a token exchange failure', async () => {
    const state = await consentState()
    const res = await callback(callbackRequest({ code: 'bad-code', state }))
    expect(res.headers.get('location')).toContain('error=token_exchange_failed&platform=mastodon')
    expect(added).toHaveLength(0)
  })
})
