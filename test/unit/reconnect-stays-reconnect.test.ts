/**
 * #2843, after #2829: a web Reconnect has to arrive as a reconnect on every
 * platform that lists several accounts after the provider's screen.
 *
 * #2829 was a Reconnect that silently became a plain connect: the URL carried
 * the ID token the connect routes no longer read, the 401 sent it through
 * sign-in to `?connect=<platform>`, and the reauth target was lost. The picker
 * then locked the expired account as "Already connected" with 0 selected, and
 * only Iker noticed. So each platform here runs the whole chain on the real
 * routes, with Firestore and the provider APIs faked:
 *
 * 1. `/api/socials/<docId>/reauthenticate` answers a URL that, with the
 *    browser's connect ticket (`reauthConnectUrl`), the connect route accepts.
 * 2. The connect route signs `reauthAccountId` into the OAuth state.
 * 3. The callback carries it on: into the picker session (Google Business,
 *    LinkedIn, YouTube), or, for Facebook, which writes Pages without a picker
 *    on a reconnect, onto the expired document itself.
 * 4. The picker's accounts route leaves that account selectable.
 */
import { NextRequest } from 'next/server'

const SECRET = 'test-secret-value'
process.env.MCP_CONNECT_SECRET = SECRET
process.env.APP_URL = 'https://antwork.test'
for (const p of ['FACEBOOK', 'LINKEDIN', 'YOUTUBE', 'GOOGLE_BUSINESS']) {
  process.env[`${p}_CLIENT_ID`] = `${p.toLowerCase()}-client`
  process.env[`${p}_CLIENT_SECRET`] = `${p.toLowerCase()}-secret`
}

// --- An in-memory Firestore, enough for these routes -------------------------
type Doc = Record<string, unknown>
const store: Record<string, Record<string, Doc>> = {}
const col = (name: string) => (store[name] ??= {})
let autoId = 0

function query(name: string, filters: Array<[string, unknown]>, max?: number) {
  const run = () => {
    const docs = Object.entries(col(name))
      .filter(([, d]) => filters.every(([f, v]) => d[f] === v))
      .slice(0, max)
      .map(([id, d]) => ({ id, exists: true, data: () => d, ref: docRef(name, id) }))
    return { empty: docs.length === 0, size: docs.length, docs }
  }
  return {
    where: (f: string, _op: string, v: unknown) => query(name, [...filters, [f, v]], max),
    limit: (n: number) => query(name, filters, n),
    orderBy: () => query(name, filters, max),
    get: async () => run(),
  }
}
function docRef(name: string, id: string) {
  return {
    id,
    get: async () => ({ id, exists: id in col(name), data: () => col(name)[id], get: (f: string) => col(name)[id]?.[f] }),
    set: async (d: Doc, opts?: { merge?: boolean }) => void (col(name)[id] = opts?.merge ? { ...col(name)[id], ...d } : d),
    update: async (d: Doc) => void (col(name)[id] = { ...(col(name)[id] ?? {}), ...d }),
    delete: async () => void delete col(name)[id],
  }
}
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({
      ...query(name, []),
      doc: (id?: string) => docRef(name, id ?? `auto-${++autoId}`),
      add: async (d: Doc) => {
        const id = `auto-${++autoId}`
        col(name)[id] = d
        return { id }
      },
    }),
  }),
}))

// --- Side effects these routes have that are not under test ------------------
jest.mock('@/lib/api-auth', () => ({
  verifyAuthAndSubscription: jest.fn(async () => ({ userId: 'u1' })),
  verifyAuthOrRespond: jest.fn(async () => ({ userId: 'u1' })),
}))
jest.mock('@/lib/client-links/picker-auth', () => ({ pickerActorOrRespond: jest.fn(async () => 'u1') }))
jest.mock('@/lib/client-links/client-links', () => ({ resolveClientLinkToken: jest.fn(async () => null) }))
jest.mock('@/lib/workspace-access', () => ({
  isWorkspaceMember: jest.fn(async () => true),
  workspaceBillingOwner: jest.fn(async () => 'u1'),
}))
jest.mock('@/lib/social-connect-analytics', () => ({
  captureSocialConnected: jest.fn(),
  captureSocialConnectFailed: jest.fn(),
  captureSocialConnectStarted: jest.fn(),
  reportSocialCallbackError: jest.fn(),
  redirectWithConnectFailure: jest.fn(async (a: { redirectUrl: string }) => Response.redirect(a.redirectUrl)),
}))
jest.mock('@/lib/socials/connect-attempts', () => ({ markConnectAttemptsAtPicker: jest.fn() }))
jest.mock('@/lib/socials/connect-limit-precheck', () => ({ refuseConnectAtAccountLimit: jest.fn(async () => null) }))
jest.mock('@/lib/storage-admin', () => ({ storeSocialProfileImage: jest.fn(async (url: string | null) => url) }))
jest.mock('@/lib/workspace-naming', () => ({ nameWorkspaceAfterAccount: jest.fn() }))
jest.mock('@/lib/platforms/gated-server', () => ({ canUsePlatformById: jest.fn(async () => true) }))
jest.mock('@/lib/socials/facebook-login-variant', () => ({
  facebookLoginVariant: jest.fn(async () => ({ variant: 'facebook', source: 'default' })),
}))
jest.mock('@/lib/socials/facebook-no-pages', () => ({
  recentlyFoundNoFacebookPages: jest.fn(async () => false),
  rememberFacebookNoPages: jest.fn(),
}))
jest.mock('@/lib/quota-helpers', () => ({
  ...jest.requireActual('@/lib/quota-helpers'),
  checkSocialAccountLimit: jest.fn(async () => undefined),
}))

// --- The providers ------------------------------------------------------------
type Provider = { match: string; body: unknown }
let providers: Provider[] = []
const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
beforeAll(() => {
  global.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    const hit = providers.find((p) => url.includes(p.match))
    return hit ? json(hit.body) : new Response('not faked', { status: 404 })
  }) as typeof fetch
})

import { reauthConnectUrl } from '@/lib/socials/connect-ticket-client'
import { mintConnectTicket } from '@/lib/socials/connect-ticket'
import { verifyConnectState } from '@/lib/socials/oauth-state'

const WS = 'ws1'
const EXPIRED_DOC = 'doc-expired'

type Platform = {
  name: string
  route: string
  callback: string
  accounts?: string
  /** The platform id of the account being reconnected, as the provider lists it. */
  platformId: string
  providers: Provider[]
}

const PLATFORMS: Platform[] = [
  {
    name: 'google_business',
    route: 'google_business',
    callback: 'google-business',
    accounts: 'google_business',
    platformId: '111',
    providers: [
      { match: 'oauth2.googleapis.com/token', body: { access_token: 'gbp-at', refresh_token: 'gbp-rt', expires_in: 3600 } },
      { match: 'mybusinessaccountmanagement.googleapis.com/v1/accounts', body: { accounts: [{ name: 'accounts/9', accountName: 'Acme' }] } },
      {
        match: 'mybusinessbusinessinformation.googleapis.com',
        body: {
          locations: [
            { name: 'locations/111', title: 'Acme Madrid', languageCode: 'es' },
            { name: 'locations/222', title: 'Acme Bilbao', languageCode: 'es' },
          ],
        },
      },
    ],
  },
  {
    name: 'linkedin',
    route: 'linkedin',
    callback: 'linkedin',
    accounts: 'linkedin',
    platformId: '777',
    providers: [
      { match: 'linkedin.com/oauth/v2/accessToken', body: { access_token: 'li-at', expires_in: 5184000, refresh_token: 'li-rt' } },
      { match: 'api.linkedin.com/v2/me', body: { id: 'person-1', localizedFirstName: 'Iker', localizedLastName: 'G' } },
      { match: 'api.linkedin.com/v2/emailAddress', body: { elements: [] } },
      {
        match: 'api.linkedin.com/v2/organizationAcls',
        body: { elements: [{ 'organization~': { id: 777, localizedName: 'Acme' } }] },
      },
    ],
  },
  {
    name: 'youtube',
    route: 'youtube',
    callback: 'youtube',
    accounts: 'youtube',
    platformId: 'UC-one',
    providers: [
      { match: 'oauth2.googleapis.com/token', body: { access_token: 'yt-at', refresh_token: 'yt-rt', expires_in: 3600 } },
      {
        match: 'youtube/v3/channels',
        body: {
          items: [
            { id: 'UC-one', snippet: { title: 'Acme', customUrl: '@acme' } },
            { id: 'UC-two', snippet: { title: 'Acme Clips' } },
          ],
        },
      },
    ],
  },
  {
    name: 'facebook',
    route: 'facebook',
    callback: 'facebook',
    platformId: 'page-1',
    providers: [
      { match: 'graph.facebook.com/v21.0/oauth/access_token', body: { access_token: 'fb-at', expires_in: 5184000 } },
      { match: 'graph.facebook.com/v21.0/me?', body: { id: 'fb-user' } },
      { match: 'graph.facebook.com/v21.0/me/accounts', body: { data: [{ id: 'page-1', name: 'Acme', access_token: 'page-at' }] } },
    ],
  },
]

const request = (url: string) => new NextRequest(url)
const loc = (res: Response) => res.headers.get('location') ?? ''

describe.each(PLATFORMS)('a web Reconnect on $name', (p) => {
  beforeEach(() => {
    for (const k of Object.keys(store)) delete store[k]
    providers = p.providers
    col('workspaces')[WS] = { ownerId: 'u1', name: 'Acme' }
    // The account being reconnected: still active, token expired.
    col('social_accounts')[EXPIRED_DOC] = {
      workspaceId: WS,
      ownerId: 'u1',
      platform: p.name,
      accountId: p.platformId,
      accountName: 'Acme',
      accountType: 'page',
      isActive: true,
      tokenHealthStatus: 'expired',
      accessToken: 'old',
    }
  })

  async function startReconnect(): Promise<string> {
    const { POST } = await import('@/app/api/socials/[accountId]/reauthenticate/route')
    const res = await POST(
      request(`https://antwork.test/api/socials/${EXPIRED_DOC}/reauthenticate?workspaceId=${WS}&userId=u1`),
      { params: Promise.resolve({ accountId: EXPIRED_DOC }) }
    )
    expect(res.status).toBe(200)
    const { redirectUrl } = (await res.json()) as { redirectUrl: string }
    return reauthConnectUrl(redirectUrl, mintConnectTicket('u1', WS)!).toString()
  }

  async function throughProvider(connectUrl: string) {
    const connect = await import(`@/app/api/socials/${p.route}/connect/route`)
    const started = await connect.GET(request(connectUrl))
    // Straight to the provider: not the 401 that detours through sign-in.
    expect(started.status).toBeGreaterThanOrEqual(300)
    expect(started.status).toBeLessThan(400)
    expect(loc(started)).not.toContain('/login')
    const state = new URL(loc(started)).searchParams.get('state')
    expect(verifyConnectState<{ reauthAccountId?: string }>(state)?.reauthAccountId).toBe(EXPIRED_DOC)

    const callback = await import(`@/app/api/socials/${p.callback}/callback/route`)
    return callback.GET(request(`https://antwork.test/api/socials/${p.callback}/callback?code=c&state=${encodeURIComponent(state!)}`))
  }

  it('reaches the connect route with a valid connect ticket and the reauth target', async () => {
    const url = new URL(await startReconnect())
    expect(url.searchParams.get('ticket')).toBeTruthy()
    expect(url.searchParams.get('token')).toBeNull()
    expect(url.searchParams.get('reauthenticate')).toBe('true')
    expect(url.searchParams.get('accountId')).toBe(EXPIRED_DOC)
    const { resolveConnectPrincipal } = await import('@/lib/socials/connect-auth')
    await expect(resolveConnectPrincipal(url.searchParams)).resolves.toMatchObject({ ok: true })
  })

  if (p.accounts) {
    it('carries reauthAccountId into the picker session, where the account is selectable', async () => {
      const done = await throughProvider(await startReconnect())
      const sessionId = new URL(loc(done)).searchParams.get('sessionId')
      expect(sessionId).toBeTruthy()
      expect(col('oauth_sessions')[sessionId!]?.reauthAccountId).toBe(EXPIRED_DOC)

      const accounts = await import(`@/app/api/socials/${p.accounts}/accounts/route`)
      const res = await accounts.GET(request(`https://antwork.test/api/socials/${p.accounts}/accounts?sessionId=${sessionId}`))
      const body = (await res.json()) as { accounts: Array<{ id: string }>; connectedAccountIds: string[] }
      expect(body.accounts.map((a) => String(a.id))).toContain(p.platformId)
      expect(body.connectedAccountIds).not.toContain(p.platformId)
    })
  } else {
    it('puts the fresh token on the expired document itself (no picker on a reconnect)', async () => {
      await throughProvider(await startReconnect())
      const doc = col('social_accounts')[EXPIRED_DOC]
      expect(doc.tokenHealthStatus).toBe('healthy')
      expect(doc.accessToken).toBe('page-at')
      // Refreshed in place, not a second document for the same Page.
      const sameAccount = Object.values(col('social_accounts')).filter((d) => d.accountId === p.platformId)
      expect(sameAccount).toHaveLength(1)
    })
  }
})
