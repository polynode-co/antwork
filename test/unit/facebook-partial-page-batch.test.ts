/**
 * #2708: Facebook returns every Page the user ticked on its consent screen. On
 * the plans model a batch larger than the free slots used to refuse EVERY Page,
 * even with a slot free. Now the batch goes to the Page picker with only the
 * Pages that fit ticked; with no slot at all it is still refused.
 */
type Doc = Record<string, unknown> & { id: string }
const docs: Doc[] = []
const added: Array<Record<string, unknown>> = []
const sessions: Record<string, Record<string, unknown>> = {}
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'users') {
        return { doc: () => ({ set: jest.fn(), get: async () => ({ get: () => undefined }) }) }
      }
      if (name === 'workspaces') return { doc: () => ({ update: jest.fn() }) }
      if (name === 'oauth_sessions') {
        return { doc: (id: string) => ({ set: async (d: Record<string, unknown>) => void (sessions[id] = d) }) }
      }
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
const captureFailed = jest.fn()
jest.mock('@/lib/social-connect-analytics', () => ({
  captureSocialConnected: jest.fn(),
  captureSocialConnectFailed: (...a: unknown[]) => captureFailed(...a),
  captureSocialConnectStarted: jest.fn(),
  redirectWithConnectFailure: jest.fn(async (args: { redirectUrl: string }) => Response.redirect(args.redirectUrl)),
  reportSocialCallbackError: jest.fn(),
}))
const atPicker = jest.fn()
jest.mock('@/lib/socials/connect-attempts', () => ({ markConnectAttemptsAtPicker: (...a: unknown[]) => atPicker(...a) }))
jest.mock('@/lib/workspace-access', () => ({ workspaceBillingOwner: async (_ws: string, actor: string) => actor }))
jest.mock('@/lib/workspace-naming', () => ({ nameWorkspaceAfterAccount: jest.fn() }))

// A plan refusal as `checkSocialAccountLimit` throws it: branded, with the slots left.
let refusal: { used: number; limit: number } | null = null
jest.mock('@/lib/quota-helpers', () => ({
  checkSocialAccountLimit: jest.fn(async () => {
    if (!refusal) return
    throw Object.assign(new Error('Your Pro plan includes 5 social accounts.'), {
      isSocialAccountLimitReached: true,
      code: 'plan_account_limit',
      used: refusal.used,
      limit: refusal.limit,
      available: Math.max(0, refusal.limit - refusal.used),
    })
  }),
  isSocialAccountLimitReached: (e: unknown) =>
    !!e && (e as { isSocialAccountLimitReached?: boolean }).isSocialAccountLimitReached === true,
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

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const PAGES = [
  { id: 'p1', name: 'Page one', access_token: 't1' },
  { id: 'p2', name: 'Page two', access_token: 't2' },
]
global.fetch = jest.fn(async (input: string | URL) => {
  const url = new URL(String(input))
  if (url.pathname.endsWith('/oauth/access_token')) return json({ access_token: 'long', expires_in: 5184000 })
  if (url.pathname.endsWith('/me/accounts')) return json({ data: PAGES })
  if (url.pathname.endsWith('/me')) return json({ id: 'fbuser' })
  throw new Error(`unexpected fetch ${url.href}`)
}) as unknown as typeof fetch

beforeEach(() => {
  docs.length = 0
  added.length = 0
  for (const k of Object.keys(sessions)) delete sessions[k]
  captureFailed.mockReset()
  atPicker.mockReset()
  refusal = null
  process.env.APP_URL = 'https://antwork.io'
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  process.env.FACEBOOK_CLIENT_ID = 'fb-client'
  process.env.FACEBOOK_CLIENT_SECRET = 'fb-secret'
  jest.spyOn(console, 'log').mockImplementation(() => {})
  jest.spyOn(console, 'warn').mockImplementation(() => {})
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

const runCallback = (claims: Record<string, unknown> = {}) => {
  const state = signConnectState({ workspaceId: 'ws1', userId: 'u1', onboarding: false, reauthAccountId: null, businessAccess: false, ...claims })
  return callback(new NextRequest(`https://antwork.io/api/socials/facebook/callback?code=c&state=${state}`))
}
const location = (res: Response) => new URL(res.headers.get('location') as string)

describe('Facebook callback: a batch larger than the free slots', () => {
  it('sends the batch to the picker with the slots left, and writes no Page', async () => {
    refusal = { used: 4, limit: 5 }
    const url = location(await runCallback())

    expect(url.pathname).toBe('/workspace/ws1/connections')
    expect(url.searchParams.get('select')).toBe('facebook')
    const session = sessions[url.searchParams.get('sessionId') as string]
    expect(session).toMatchObject({ platform: 'facebook', userId: 'u1', workspaceId: 'ws1', slotsLeft: 1 })
    expect((session.accounts as Array<{ id: string }>).map((a) => a.id)).toEqual(['p1', 'p2'])
    expect(added).toHaveLength(0)
    expect(captureFailed).not.toHaveBeenCalled()
    expect(atPicker).toHaveBeenCalledWith({ userId: 'u1', platform: 'facebook' })
  })

  it('still refuses when no slot is left', async () => {
    refusal = { used: 5, limit: 5 }
    const url = location(await runCallback())

    expect(url.searchParams.get('error')).toBe('plan_account_limit')
    expect(Object.keys(sessions)).toHaveLength(0)
    expect(added).toHaveLength(0)
    expect(captureFailed).toHaveBeenCalledWith(expect.objectContaining({ reason: 'account_limit_reached' }))
  })

  it('connects every Page directly when the batch fits', async () => {
    const url = location(await runCallback())

    expect(url.searchParams.get('success')).toBe('facebook_connected')
    expect(added.map((d) => d.accountId)).toEqual(['p1', 'p2'])
    expect(Object.keys(sessions)).toHaveLength(0)
  })
})
