/**
 * A repeat Facebook connect that comes back with only the Pages the workspace
 * already has: the callback logs what Meta returned (counts, ids and
 * permission names, never Page names) and answers with the no-new-Page panel
 * on Connections instead of a "connected" toast.
 */
import { readFileSync } from 'fs'
import { join } from 'path'

type Doc = Record<string, unknown> & { id: string }
const docs: Doc[] = []
const added: Array<Record<string, unknown>> = []
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'users') {
        return { doc: () => ({ set: jest.fn(), get: async () => ({ get: () => undefined }) }) }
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
          const hits = docs.filter((d) => Object.entries(filters).every(([k, v]) => d[k] === v))
          return { empty: hits.length === 0, docs: hits.map((d) => ({ id: d.id, data: () => d })) }
        },
      }
      return {
        ...query,
        doc: (id: string) => ({ update: jest.fn(), get: async () => ({ id, exists: false, data: () => undefined }) }),
        add: async (doc: Record<string, unknown>) => {
          added.push(doc)
          return { id: `new${added.length}` }
        },
      }
    },
  }),
}))

jest.mock('@/lib/posthog-server-client', () => ({
  getPostHogServerClient: () => ({ evaluateFlags: async () => ({ getFlag: () => false }) }),
}))
const captureConnected = jest.fn()
jest.mock('@/lib/social-connect-analytics', () => ({
  captureSocialConnected: (...a: unknown[]) => captureConnected(...a),
  captureSocialConnectFailed: jest.fn(),
  captureSocialConnectStarted: jest.fn(),
  redirectWithConnectFailure: jest.fn(async (args: { redirectUrl: string }) => Response.redirect(args.redirectUrl)),
  reportSocialCallbackError: jest.fn(),
}))
jest.mock('@/lib/socials/connect-attempts', () => ({ markConnectAttemptsAtPicker: jest.fn() }))
jest.mock('@/lib/socials/facebook-no-pages', () => ({ rememberFacebookNoPages: jest.fn() }))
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

import { NextRequest } from 'next/server'
import { GET as callback } from '@/app/api/socials/facebook/callback/route'
import { signConnectState } from '@/lib/socials/oauth-state'
import {
  FACEBOOK_NO_NEW_PAGE,
  addedNoNewFacebookPage,
  facebookCallbackLogLine,
  readFacebookPermissions,
} from '@/lib/socials/facebook-callback-pages'
import {
  FACEBOOK_DECLINE_GUIDE,
  FACEBOOK_NO_NEW_PAGE_GUIDE,
  FACEBOOK_PAGE_RECOVERY,
  facebookPanelRecovery,
} from '@/lib/socials/facebook-page-recovery'
import en from '@/messages/en.json'
import es from '@/messages/es.json'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
let pages: Array<{ id: string; name: string; access_token: string }> = []
const defaultPermissions = () =>
  json({
    data: [
      { permission: 'pages_show_list', status: 'granted' },
      { permission: 'pages_manage_posts', status: 'granted' },
      { permission: 'read_insights', status: 'declined' },
    ],
  })
let permissionsResponse: () => Response = defaultPermissions
const fetchMock = jest.fn(async (input: string | URL) => {
  const url = new URL(String(input))
  if (url.pathname.endsWith('/oauth/access_token')) return json({ access_token: 'long', expires_in: 5184000 })
  if (url.pathname.endsWith('/me/accounts')) return json({ data: pages })
  if (url.pathname.endsWith('/me/permissions')) return permissionsResponse()
  if (url.pathname.endsWith('/me')) return json({ id: 'fbuser' })
  throw new Error(`unexpected fetch ${url.href}`)
})
global.fetch = fetchMock as unknown as typeof fetch

let logSpy: jest.SpyInstance
beforeEach(() => {
  docs.length = 0
  added.length = 0
  captureConnected.mockReset()
  permissionsResponse = defaultPermissions
  pages = [
    { id: 'p1', name: 'Page one', access_token: 't1' },
    { id: 'p2', name: 'Page two', access_token: 't2' },
  ]
  process.env.APP_URL = 'https://antwork.io'
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  process.env.FACEBOOK_CLIENT_ID = 'fb-client'
  process.env.FACEBOOK_CLIENT_SECRET = 'fb-secret'
  logSpy = jest.spyOn(console, 'log').mockImplementation(() => {})
  logSpy.mockClear()
  jest.spyOn(console, 'warn').mockImplementation(() => {})
  jest.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => jest.restoreAllMocks())

const connected = (accountId: string, extra: Record<string, unknown> = {}) =>
  docs.push({
    id: `doc-${accountId}`,
    workspaceId: 'ws1',
    ownerId: 'u1',
    platform: 'facebook',
    accountId,
    billingState: 'billable',
    ...extra,
  })

const runCallback = (claims: Record<string, unknown> = {}) => {
  const state = signConnectState({
    workspaceId: 'ws1',
    userId: 'u1',
    onboarding: false,
    reauthAccountId: null,
    businessAccess: false,
    flowId: 'flow-1',
    ...claims,
  })
  return callback(new NextRequest(`https://antwork.io/api/socials/facebook/callback?code=c&state=${state}`))
}
const location = (res: Response) => new URL(res.headers.get('location') as string)
const pagesLog = () => {
  const call = logSpy.mock.calls.filter((c) => c[0] === '[facebook] callback pages').pop()
  return call ? (call[1] as Record<string, unknown>) : undefined
}

describe('Facebook callback: a repeat connect that adds no Page', () => {
  it('answers with the no-new-Page notice when every Page was already connected', async () => {
    connected('p1')
    connected('p2')
    const url = location(await runCallback({ onboarding: true }))

    expect(url.pathname).toBe('/workspace/ws1/connections')
    expect(url.searchParams.get('notice')).toBe(FACEBOOK_NO_NEW_PAGE)
    expect(url.searchParams.get('success')).toBeNull()
    expect(added).toHaveLength(0)
    expect(captureConnected).toHaveBeenCalledWith(
      expect.objectContaining({ platform: 'facebook', accountCount: 2, connectedNote: 'facebook_no_new_page' })
    )
  })

  it('logs Page and permission counts and ids, never a Page name', async () => {
    connected('p1')
    connected('p2')
    await runCallback()

    const line = pagesLog()
    expect(line).toMatchObject({
      flow_id: 'flow-1',
      login_type: 'facebook',
      page_count: 2,
      page_ids: ['p1', 'p2'],
      new_page_count: 0,
      new_page_ids: [],
      granted_count: 2,
      granted: ['pages_manage_posts', 'pages_show_list'],
      declined: ['read_insights'],
    })
    expect(JSON.stringify(line)).not.toContain('Page one')
    expect(JSON.stringify(line)).not.toContain('long')
  })

  it('is a plain success when one Page is new', async () => {
    connected('p1')
    const url = location(await runCallback())

    expect(url.searchParams.get('success')).toBe('facebook_connected')
    expect(url.searchParams.get('notice')).toBeNull()
    expect(added.map((a) => a.accountId)).toEqual(['p2'])
    expect(pagesLog()).toMatchObject({ page_count: 2, new_page_count: 1, new_page_ids: ['p2'] })
    expect(captureConnected.mock.calls[0][0].connectedNote).toBeUndefined()
  })

  it('counts a Page given back earlier as new', async () => {
    connected('p1')
    connected('p2', { billingState: 'released' })
    const url = location(await runCallback())
    expect(url.searchParams.get('success')).toBe('facebook_connected')
  })

  it('leaves a reconnect of one Page alone', async () => {
    connected('p1')
    connected('p2')
    const url = location(await runCallback({ reauthAccountId: 'doc-p1' }))
    expect(url.searchParams.get('success')).toBe('facebook_connected')
    expect(pagesLog()).toMatchObject({ is_reconnect: true })
  })

  it('still connects when the permission list cannot be read', async () => {
    permissionsResponse = () => json({ error: 'nope' }, 400)
    const url = location(await runCallback())
    expect(url.searchParams.get('success')).toBe('facebook_connected')
    expect(pagesLog()).toMatchObject({ page_count: 2, granted_count: null, granted: null })
  })

  it('logs the no-Pages case too', async () => {
    pages = []
    await runCallback({ businessAccess: true })
    expect(pagesLog()).toMatchObject({ page_count: 0, page_ids: [], new_page_count: null, business_access: true })
  })
})

describe('facebook-callback-pages helpers', () => {
  it('addedNoNewFacebookPage', () => {
    const here = new Set(['a', 'b'])
    expect(addedNoNewFacebookPage({ pageIds: ['a', 'b'], alreadyConnectedIds: here, isReconnect: false })).toBe(true)
    expect(addedNoNewFacebookPage({ pageIds: ['a'], alreadyConnectedIds: here, isReconnect: false })).toBe(true)
    expect(addedNoNewFacebookPage({ pageIds: ['a', 'c'], alreadyConnectedIds: here, isReconnect: false })).toBe(false)
    expect(addedNoNewFacebookPage({ pageIds: ['a'], alreadyConnectedIds: here, isReconnect: true })).toBe(false)
    expect(addedNoNewFacebookPage({ pageIds: [], alreadyConnectedIds: here, isReconnect: false })).toBe(false)
  })

  it('facebookCallbackLogLine carries only counts, ids and permission names', () => {
    const line = facebookCallbackLogLine({
      loginType: 'unified',
      businessAccess: false,
      isReconnect: false,
      pageIds: ['1'],
      newPageIds: ['1'],
      permissions: null,
    })
    expect(Object.keys(line).sort()).toEqual(
      [
        'business_access',
        'declined',
        'flow_id',
        'granted',
        'granted_count',
        'is_reconnect',
        'login_type',
        'new_page_count',
        'new_page_ids',
        'page_count',
        'page_ids',
      ].sort()
    )
  })

  it('readFacebookPermissions is null on a network failure', async () => {
    fetchMock.mockImplementationOnce(async () => {
      throw new Error('down')
    })
    await expect(readFacebookPermissions('tok')).resolves.toBeNull()
  })
})

describe('the no-new-Page panel', () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

  it('opens from the notice on Connections', () => {
    const tab = read('src/components/workspace/socials-tab.tsx')
    expect(tab).toMatch(/if \(notice === FACEBOOK_NO_NEW_PAGE\) \{[\s\S]*?setFacebookRecovery\('no_new_page'\)/)
  })

  it('has its copy in both locales', () => {
    for (const messages of [en, es]) {
      const n = messages.socials.facebookRecovery.noNewPage
      for (const text of [n.title, n.body, n.unticked.title, n.unticked.body, n.noAccess.title, n.noAccess.body, n.retry]) {
        expect(typeof text).toBe('string')
        expect(text.length).toBeGreaterThan(0)
      }
    }
    expect(es.socials.facebookRecovery.noNewPage.body).not.toBe(en.socials.facebookRecovery.noNewPage.body)
  })

  it('names both causes in the panel', () => {
    const panel = read('src/components/socials/facebook-page-recovery.tsx')
    const branch = panel.slice(panel.indexOf("if (reason === 'no_new_page')"), panel.indexOf("if (reason === 'no_facebook_pages')"))
    for (const key of ['title', 'body', 'unticked.title', 'unticked.body', 'noAccess.title', 'noAccess.body', 'retry']) {
      expect(branch).toContain(`t('noNewPage.${key}')`)
    }
  })

  it('tags a retry from it, allowlisted on the connect route', () => {
    expect(facebookPanelRecovery('no_new_page')).toBe(FACEBOOK_NO_NEW_PAGE_GUIDE)
    expect(facebookPanelRecovery('declined')).toBe(FACEBOOK_DECLINE_GUIDE)
    expect(facebookPanelRecovery('no_facebook_pages')).toBe(FACEBOOK_PAGE_RECOVERY)
    const connect = read('src/app/api/socials/facebook/connect/route.ts')
    expect(connect).toContain(
      'const PANEL_RECOVERIES = [FACEBOOK_PAGE_RECOVERY, FACEBOOK_DECLINE_GUIDE, FACEBOOK_NO_NEW_PAGE_GUIDE] as const'
    )
  })
})
