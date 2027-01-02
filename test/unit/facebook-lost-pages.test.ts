/**
 * A repeat Facebook connect whose grant leaves out a Page connected before:
 * Facebook revokes that Page's token at once. The callback asks the stored
 * token, marks the Page for reconnect and names it on the landing; and before
 * the connect, every surface says to keep the connected Pages ticked.
 */
import { readFileSync } from 'fs'
import { join } from 'path'

type Doc = Record<string, unknown> & { id: string }
let docs: Doc[] = []
let failRead = false
const updates: Array<[string, Record<string, unknown>]> = []
const added: Array<Record<string, unknown>> = []
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name !== 'social_accounts') {
        return { doc: () => ({ set: jest.fn(), update: jest.fn(), get: async () => ({ get: () => undefined }) }) }
      }
      const query = (filters: Array<[string, unknown]>): Record<string, unknown> => ({
        where: (field: string, _op: string, value: unknown) => query([...filters, [field, value]]),
        limit: () => query(filters),
        get: async () => {
          if (failRead) throw new Error('read failed')
          const hits = docs.filter((d) => filters.every(([k, v]) => d[k] === v))
          return { empty: hits.length === 0, docs: hits.map((d) => ({ id: d.id, data: () => d })) }
        },
      })
      return {
        ...query([]),
        doc: (id: string) => ({ update: async (d: Record<string, unknown>) => void updates.push([id, d]) }),
        add: async (d: Record<string, unknown>) => {
          added.push(d)
          return { id: `new${added.length}` }
        },
      }
    },
  }),
}))
const emitAccountEvent = jest.fn(async (..._args: unknown[]) => undefined)
jest.mock('@/lib/webhooks/emit', () => ({ emitAccountEvent: (...a: unknown[]) => emitAccountEvent(...a) }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
const captureConnected = jest.fn()
jest.mock('@/lib/social-connect-analytics', () => ({
  captureSocialConnected: (...a: unknown[]) => captureConnected(...a),
  captureSocialConnectFailed: jest.fn(),
  captureSocialConnectStarted: jest.fn(),
  redirectWithConnectFailure: jest.fn(async (args: { redirectUrl: string }) => Response.redirect(args.redirectUrl)),
  reportSocialCallbackError: jest.fn(),
}))
jest.mock('@/lib/socials/connect-attempts', () => ({ markConnectAttemptsAtPicker: jest.fn() }))
jest.mock('@/lib/socials/facebook-no-pages', () => ({
  rememberFacebookNoPages: jest.fn(),
  recentlyFoundNoFacebookPages: async () => false,
}))
jest.mock('@/lib/workspace-access', () => ({ workspaceBillingOwner: async (_ws: string, actor: string) => actor }))
jest.mock('@/lib/workspace-naming', () => ({ nameWorkspaceAfterAccount: jest.fn() }))
jest.mock('@/lib/quota-helpers', () => ({
  checkSocialAccountLimit: jest.fn(async () => undefined),
  isSocialAccountLimitReached: () => false,
  isAccountPaymentRequired: () => false,
}))
jest.mock('@/lib/socials/provision-over-allowance', () => ({
  includedSlotsLeft: jest.fn(async () => 0),
  resolveSelectionBilling: jest.fn(),
}))
jest.mock('@/lib/socials/reauth-target', () => ({ resolveReauthTargetDoc: async () => null }))
jest.mock('@/lib/storage-admin', () => ({ storeSocialProfileImage: async () => 'https://img' }))
let surface: 'web' | 'mcp' | 'client_link' = 'web'
jest.mock('@/lib/socials/connect-auth', () => ({
  resolveConnectPrincipal: async () => ({ ok: true, principal: { userId: 'u1', workspaceId: 'ws1', surface } }),
  connectAuthFailureResponse: jest.fn(),
}))
jest.mock('@/lib/socials/connect-limit-precheck', () => ({ refuseConnectAtAccountLimit: async () => null }))
jest.mock('@/lib/socials/facebook-login-variant', () => ({
  ...jest.requireActual('@/lib/socials/facebook-login-variant'),
  facebookLoginVariant: async () => ({ variant: 'facebook', source: 'flag' }),
}))

import { NextRequest } from 'next/server'
import { GET as callback } from '@/app/api/socials/facebook/callback/route'
import { GET as connect } from '@/app/api/socials/facebook/connect/route'
import { clientConnectCookieValue } from '@/lib/client-links/connect-return'
import { signConnectState } from '@/lib/socials/oauth-state'
import { pageNamesLine, parseLostPages, withLostPages } from '@/lib/socials/facebook-callback-pages'
import { createTranslator, getMessages } from '@/lib/translations'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const revoked = () =>
  json({ error: { code: 190, message: "permission(s) must be granted before impersonating a user's page." } }, 400)
let granted: string[] = []
/** What `/me` answers for each stored Page token. */
let tokens: Record<string, () => Response> = {}
const probed: string[] = []
global.fetch = jest.fn(async (input: string | URL) => {
  const url = new URL(String(input))
  const token = url.searchParams.get('access_token') ?? ''
  if (url.pathname.endsWith('/oauth/access_token')) return json({ access_token: 'long', expires_in: 5184000 })
  if (url.pathname.endsWith('/me/accounts')) {
    return json({ data: granted.map((id) => ({ id, name: `Page ${id}`, access_token: `new-${id}` })) })
  }
  if (url.pathname.endsWith('/me/permissions')) return json({ data: [] })
  if (url.pathname.endsWith('/me') && token.startsWith('old-')) {
    probed.push(token)
    return tokens[token]()
  }
  if (url.pathname.endsWith('/me')) return json({ id: 'fbuser' })
  throw new Error(`unexpected fetch ${url.pathname}`)
}) as unknown as typeof fetch

const page = (accountId: string, extra: Record<string, unknown> = {}) =>
  docs.push({
    id: `doc-${accountId}`,
    workspaceId: 'ws1',
    ownerId: 'u1',
    platform: 'facebook',
    accountId,
    accountName: `Page ${accountId}`,
    accessToken: `old-${accountId}`,
    isActive: true,
    tokenHealthStatus: 'healthy',
    billingState: 'billable',
    ...extra,
  })

const run = async (claims: Record<string, unknown> = {}) => {
  const state = signConnectState({ workspaceId: 'ws1', userId: 'u1', onboarding: false, reauthAccountId: null, businessAccess: false, flowId: 'f', ...claims })
  const res = await callback(new NextRequest(`https://antwork.io/api/socials/facebook/callback?code=c&state=${state}`))
  return new URL(res.headers.get('location') as string)
}
const marked = () =>
  updates.filter(([, d]) => d.tokenHealthStatus === 'needs_reconnection').map(([id]) => id).sort()

beforeEach(() => {
  docs = []
  failRead = false
  updates.length = 0
  added.length = 0
  probed.length = 0
  granted = []
  surface = 'web'
  tokens = { 'old-p1': revoked, 'old-p2': revoked, 'old-p3': revoked }
  captureConnected.mockClear()
  emitAccountEvent.mockClear()
  process.env.APP_URL = 'https://antwork.io'
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  process.env.FACEBOOK_CLIENT_ID = 'fb-client'
  process.env.FACEBOOK_CLIENT_SECRET = 'fb-secret'
  for (const level of ['log', 'warn', 'error'] as const) jest.spyOn(console, level).mockImplementation(() => {})
})

describe('Facebook callback: a second grant that returns only the new Page', () => {
  it('marks the earlier Pages for reconnect at once and names them on the landing', async () => {
    page('p1')
    page('p2')
    page('p3')
    granted = ['p4']
    const url = await run()

    expect(added.map((a) => a.accountId)).toEqual(['p4'])
    expect(marked()).toEqual(['doc-p1', 'doc-p2', 'doc-p3'])
    expect(emitAccountEvent).toHaveBeenCalledTimes(3)
    expect(url.pathname).toBe('/workspace/ws1/connections')
    expect(url.searchParams.get('success')).toBe('facebook_connected')
    expect(parseLostPages(url.searchParams.get('lostPages'))).toEqual(['doc-p1', 'doc-p2', 'doc-p3'])
    expect(captureConnected).toHaveBeenCalledWith(expect.objectContaining({ connectedNote: 'facebook_pages_lost' }))
  })

  it('leaves a missing Page alone while its token still works, or when Facebook gives no clear answer', async () => {
    page('p1')
    page('p2')
    page('p3')
    tokens['old-p1'] = () => json({ id: 'p1' })
    tokens['old-p2'] = () => json({ error: { code: 4, message: 'Application request limit reached' } }, 400)
    tokens['old-p3'] = () => {
      throw new Error('timeout')
    }
    granted = ['p4']
    const url = await run()

    expect(probed.sort()).toEqual(['old-p1', 'old-p2', 'old-p3'])
    expect(marked()).toEqual([])
    expect(url.searchParams.has('lostPages')).toBe(false)
    expect(captureConnected.mock.calls[0][0].connectedNote).toBeUndefined()
  })

  it('asks nothing about Pages the grant returned, disconnected or already marked', async () => {
    page('p1')
    page('p2', { isActive: false })
    page('p3', { tokenHealthStatus: 'needs_reconnection' })
    granted = ['p1', 'p4']
    const url = await run()
    expect(probed).toEqual([])
    expect(url.searchParams.has('lostPages')).toBe(false)
  })

  it('stays on Connections from onboarding, where the panel is', async () => {
    page('p1')
    granted = ['p4']
    expect((await run({ onboarding: true })).pathname).toBe('/workspace/ws1/connections')
  })

  it('covers a reconnect of one Page that drops another', async () => {
    page('p1')
    page('p2')
    granted = ['p1']
    const url = await run({ reauthAccountId: 'doc-p1' })
    expect(marked()).toEqual(['doc-p2'])
    expect(url.searchParams.get('lostPages')).toBe('doc-p2')
  })

  it('says so when the Page being reconnected did not come back', async () => {
    page('p1', { tokenHealthStatus: 'needs_reconnection' })
    page('p2')
    granted = ['p2']
    expect((await run({ reauthAccountId: 'doc-p1' })).searchParams.get('lostPages')).toBe('doc-p1')
  })

  it('covers a grant with no Page at all', async () => {
    page('p1')
    const url = await run({ businessAccess: true })
    expect(url.searchParams.get('error')).toBe('no_facebook_pages')
    expect(url.searchParams.get('lostPages')).toBe('doc-p1')
    expect(marked()).toEqual(['doc-p1'])
  })
})

describe('before a repeat connect from a link', () => {
  const go = async (query = '', cookie?: string) => {
    const res = await connect(
      new NextRequest(`https://antwork.io/api/socials/facebook/connect?${query}`, cookie ? { headers: { cookie } } : undefined)
    )
    return new URL(res.headers.get('location') as string)
  }

  it('goes by the page that says to keep the Pages ticked, once', async () => {
    surface = 'mcp'
    page('p1')
    const url = await go('mcpToken=tok')
    expect(url.pathname).toBe('/connect/facebook')
    expect(url.searchParams.get('keepPages')).toBe('1')
    expect(url.searchParams.get('mcpToken')).toBe('tok')
    expect((await go('mcpToken=tok&pagesNoted=1')).hostname).toContain('facebook.com')
  })

  it('goes straight to Meta with no other Page to keep, or when the read fails', async () => {
    surface = 'mcp'
    expect((await go()).hostname).toContain('facebook.com')
    page('p1')
    expect((await go('reauthenticate=true&accountId=doc-p1')).hostname).toContain('facebook.com')
    failRead = true
    expect((await go()).hostname).toContain('facebook.com')
  })

  it('keeps a client link in its language', async () => {
    surface = 'client_link'
    page('p1')
    const value = clientConnectCookieValue({ workspaceId: 'ws1', locale: 'es', token: 'a'.repeat(32) })
    expect((await go('clientToken=x', `antwork_client_connect=${value}`)).pathname).toBe('/es/connect/facebook')
  })

  it('leaves a web connect to the dialog on Connections', async () => {
    page('p1')
    expect((await go()).hostname).toContain('facebook.com')
  })
})

describe('on Connections', () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
  const tab = read('src/components/workspace/socials-tab.tsx')

  it('asks first on a connect and on a reconnect', () => {
    expect(tab).toContain("go: () => void handleConnect('facebook', { ...options, pagesNoted: true })")
    expect(tab).toContain('handleReauthenticateAccount(accountId, accountName, platform, { ...opts, pagesNoted: true })')
    expect(tab).toContain('<FacebookKeepPagesDialog')
  })

  it('names the lost Pages, and a chat connect stays to show them', () => {
    expect(tab).toMatch(/reason="pages_lost"\s*lostPages=\{lostFacebookPages\}/)
    expect(read('src/app/[locale]/(app)/workspace/[workspaceId]/connections/page.tsx')).toContain(
      'if (platform && arrival.lostPages) return'
    )
  })
})

describe('helpers and copy', () => {
  it('adds the param to a URL with or without a query', () => {
    expect(withLostPages('https://a/b', [])).toBe('https://a/b')
    expect(withLostPages('https://a/b', ['x', 'y'])).toBe('https://a/b?lostPages=x,y')
    expect(withLostPages('https://a/b?c=1', ['x'])).toBe('https://a/b?c=1&lostPages=x')
    expect(parseLostPages(null)).toEqual([])
    expect(parseLostPages('ok,../x,<b>')).toEqual(['ok'])
  })

  it('shortens a long list of names', () => {
    expect(pageNamesLine(['A', 'B'])).toBe('A, B')
    expect(pageNamesLine(['A', 'B', 'C', 'D', 'E', 'F', 'G'])).toBe('A, B, C, D, E (+2)')
  })

  it.each(['en', 'es'])('fills the client page sentence in %s', (locale) => {
    const t = createTranslator(getMessages(locale), 'clientLink')
    for (const count of [1, 2]) {
      const text = t('connected.pagesLost', { count, pages: 'Bakery' })
      expect(text).toContain('Bakery')
      expect(text).not.toMatch(/[{}]/)
    }
  })
})
