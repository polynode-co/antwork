/**
 * A TikTok connect (not a reconnect) that came back as an account already
 * connected here. TikTok connects whichever account is logged in to it in the
 * browser, so someone adding a second account got the first one again and a
 * plain "connected". The callback now says so (`already=`, and the
 * `same_account_again` note the AI reads in `connectAttempts`); a first
 * connect and a real reconnect are unchanged. Nothing about what is allowed
 * changes: the account is still refreshed.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

type Doc = Record<string, unknown>
const accounts: Record<string, Doc> = {}
const updates: Array<[string, Doc]> = []
const added: Doc[] = []

function query(filters: Array<[string, unknown]> = []) {
  const q = {
    where: (field: string, _op: string, value: unknown) => query([...filters, [field, value]]),
    limit: () => q,
    get: async () => {
      const docs = Object.entries(accounts)
        .filter(([, d]) => filters.every(([f, v]) => d[f] === v))
        .map(([id, d]) => ({ id, data: () => d, get: (f: string) => d[f] }))
      return { empty: docs.length === 0, docs }
    },
  }
  return q
}

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'workspaces') return { doc: () => ({ update: jest.fn(async () => undefined) }) }
      return {
        ...query(),
        doc: (id: string) => ({
          get: async () => ({ id, exists: id in accounts, data: () => accounts[id] }),
          update: async (u: Doc) => {
            updates.push([id, u])
            Object.assign(accounts[id], u)
          },
        }),
        add: async (d: Doc) => {
          added.push(d)
          const id = `new${added.length}`
          accounts[id] = d
          return { id }
        },
      }
    },
  }),
}))

const captureConnected = jest.fn()
jest.mock('@/lib/social-connect-analytics', () => ({
  captureSocialConnected: (...a: unknown[]) => captureConnected(...a),
  captureSocialConnectFailed: jest.fn(),
  redirectWithConnectFailure: jest.fn(async (args: { redirectUrl: string }) => Response.redirect(args.redirectUrl)),
  reportSocialCallbackError: jest.fn(),
}))
jest.mock('@/lib/workspace-naming', () => ({ nameWorkspaceAfterAccount: jest.fn() }))
jest.mock('@/lib/workspace-access', () => ({ workspaceBillingOwner: async () => 'u1' }))
jest.mock('@/lib/storage-admin', () => ({ storeSocialProfileImage: jest.fn(async () => null) }))
jest.mock('@/lib/quota-helpers', () => ({
  checkSocialAccountLimit: jest.fn(async () => undefined),
  isAccountPaymentRequired: () => false,
  isSocialAccountLimitReached: () => false,
  accountLimitErrorCode: () => 'account_limit_reached',
}))
jest.mock('@/lib/socials/provision-over-allowance', () => ({
  gateReconnect: jest.fn(async () => null),
  provisionPaidAccount: jest.fn(),
}))

import { NextRequest } from 'next/server'
import { GET as tiktokCallback } from '@/app/api/socials/tiktok/callback/route'
import { signConnectState } from '@/lib/socials/oauth-state'

const A = { id: '111', handle: 'shop_a' }
const B = { id: '222', handle: 'shop_b' }
let signedIn = A

beforeEach(() => {
  for (const k of Object.keys(accounts)) delete accounts[k]
  updates.length = 0
  added.length = 0
  captureConnected.mockReset()
  jest.spyOn(console, 'log').mockImplementation(() => {})
  jest.spyOn(console, 'warn').mockImplementation(() => {})
  process.env.APP_URL = 'https://antwork.io'
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  process.env.TIKTOK_CLIENT_ID = 'tiktok-id'
  process.env.TIKTOK_CLIENT_SECRET = 'tiktok-secret'
  signedIn = A
  global.fetch = jest.fn(async (input: string | URL) => {
    const url = String(input)
    if (url.includes('/v2/oauth/token/')) return new Response(JSON.stringify({ access_token: 'at', refresh_token: 'rt', expires_in: 86400 }))
    if (url.includes('/v2/user/info/')) {
      return new Response(JSON.stringify({ data: { user: { open_id: signedIn.id, display_name: signedIn.handle } } }))
    }
    throw new Error(`unexpected fetch ${url}`)
  }) as unknown as typeof fetch
})

afterEach(() => jest.restoreAllMocks())

const account = (id: string, who: typeof A, extra: Doc = {}) => {
  accounts[id] = {
    workspaceId: 'ws1',
    ownerId: 'u1',
    platform: 'tiktok',
    isActive: true,
    accountId: who.id,
    accountHandle: `@${who.handle}`,
    ...extra,
  }
}
const connect = async (extra: Doc = {}) => {
  const state = signConnectState({ userId: 'u1', workspaceId: 'ws1', ...extra })!
  const res = await tiktokCallback(
    new NextRequest(`https://antwork.io/api/socials/tiktok/callback?code=c&state=${encodeURIComponent(state)}`),
  )
  return new URL(res.headers.get('location')!)
}

describe('tiktok callback: the account that came back is already connected', () => {
  it('a new connect returning an active account here says so, not a plain success', async () => {
    account('docA', A)
    const to = await connect()
    expect(to.pathname).toBe('/workspace/ws1/connections')
    expect(to.searchParams.get('success')).toBe('tiktok_connected')
    expect(to.searchParams.get('already')).toBe('shop_a')
    expect(captureConnected).toHaveBeenCalledWith(
      expect.objectContaining({ platform: 'tiktok', isReconnect: false, connectedNote: 'same_account_again' }),
    )
    // Nothing about what is allowed changes: the account is still refreshed.
    expect(updates.map(([id]) => id)).toEqual(['docA'])
    expect(added).toHaveLength(0)
  })

  it('says so on the onboarding landing too', async () => {
    account('docA', A)
    const to = await connect({ onboarding: true })
    expect(to.pathname).toBe('/workspace/ws1/analytics')
    expect(to.searchParams.get('already')).toBe('shop_a')
  })

  it('a first connect is unchanged', async () => {
    const to = await connect()
    expect(to.searchParams.get('success')).toBe('tiktok_connected')
    expect(to.searchParams.has('already')).toBe(false)
    expect(captureConnected.mock.calls[0][0]).not.toHaveProperty('connectedNote')
    expect(added).toHaveLength(1)
  })

  it('connecting another account next to an existing one is unchanged', async () => {
    account('docA', A)
    signedIn = B
    const to = await connect()
    expect(to.searchParams.has('already')).toBe(false)
    expect(added).toHaveLength(1)
  })

  it('a real reconnect is unchanged', async () => {
    account('docA', A, { tokenHealthStatus: 'needs_reconnection' })
    const to = await connect({ reauthAccountId: 'docA' })
    expect(to.searchParams.get('success')).toBe('tiktok_connected')
    expect(to.searchParams.has('already')).toBe(false)
    expect(captureConnected.mock.calls[0][0]).not.toHaveProperty('connectedNote')
  })

  it('an account that was disconnected here comes back as a plain connect', async () => {
    account('docA', A, { isActive: false })
    const to = await connect()
    expect(to.searchParams.has('already')).toBe(false)
  })
})

describe('Connections page: the already-connected TikTok notice', () => {
  const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8')
  const tab = read('src/components/workspace/socials-tab.tsx')
  const notice = read('src/components/socials/account-switch-notice.tsx')

  it('names the handle, says to switch on tiktok.com, and connects again straight to TikTok', () => {
    const start = tab.indexOf("success === 'tiktok_connected' && alreadyConnectedAs")
    expect(start).toBeGreaterThan(-1)
    const block = tab.slice(start, start + 300)
    expect(block).toContain("setAccountSwitchNotice({ kind: 'tiktok_already', handle: alreadyConnectedAs })")
    const tiktok = notice.slice(notice.indexOf("case 'tiktok_already':"))
    expect(tiktok).toContain("t('alreadyConnected', { handle: notice.handle })")
    expect(tiktok).toContain("t('tiktokAlreadyBody')")
    expect(tiktok).toContain("primary(t('connectAgain'), onTikTokAgain)")
    expect(tab).toContain("onTikTokAgain={() => useDifferentAccountRef.current('tiktok', { hinted: true })}")
  })
})
