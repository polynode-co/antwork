/**
 * #3523: a reconnect of one account that the provider answered as another, on
 * the callbacks that take whichever account the browser is signed into
 * (Threads, TikTok, X, Pinterest) and YouTube's one-channel path. The
 * Instagram twins are in instagram-reconnect-wrong-account.test.ts (#3520).
 *
 * Each callback updated the doc matching the id that came back, else the
 * reconnect target. So another account connected here was refreshed while the
 * target stayed broken and the redirect said "connected", or the target took
 * the other account's id and token and its posts went out there. Now nothing
 * is written and Connections names both accounts.
 */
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
const captureFailed = jest.fn()
jest.mock('@/lib/social-connect-analytics', () => ({
  captureSocialConnected: (...a: unknown[]) => captureConnected(...a),
  captureSocialConnectFailed: (...a: unknown[]) => captureFailed(...a),
  redirectWithConnectFailure: jest.fn(async (args: { redirectUrl: string }) => {
    captureFailed(args)
    return Response.redirect(args.redirectUrl)
  }),
  reportSocialCallbackError: jest.fn(),
}))
jest.mock('@/lib/workspace-naming', () => ({ nameWorkspaceAfterAccount: jest.fn() }))
jest.mock('@/lib/workspace-access', () => ({ workspaceBillingOwner: async () => 'u1' }))
jest.mock('@/lib/storage-admin', () => ({ storeSocialProfileImage: jest.fn(async () => null) }))
jest.mock('@/lib/socials/connect-attempts', () => ({ markConnectAttemptsAtPicker: jest.fn() }))
jest.mock('@/lib/platforms/pinterest/boards', () => ({ probePinterestAppAccess: jest.fn(async () => 'ok') }))
jest.mock('@/lib/quota-helpers', () => ({
  checkSocialAccountLimit: jest.fn(async () => undefined),
  isAccountPaymentRequired: () => false,
  isSocialAccountLimitReached: () => false,
  accountLimitErrorCode: () => 'account_limit_reached',
}))
jest.mock('@/lib/socials/provision-over-allowance', () => ({
  AccountCheckoutNeeded: class extends Error {},
  gateReconnect: jest.fn(async () => null),
  provisionPaidAccount: jest.fn(),
  reconnectRequiresPayment: jest.fn(async () => false),
}))

import { NextRequest } from 'next/server'
import { GET as threadsCallback } from '@/app/api/socials/threads/callback/route'
import { GET as tiktokCallback } from '@/app/api/socials/tiktok/callback/route'
import { GET as xCallback } from '@/app/api/socials/x/callback/route'
import { GET as pinterestCallback } from '@/app/api/socials/pinterest/callback/route'
import { GET as youtubeCallback } from '@/app/api/socials/youtube/callback/route'
import { signConnectState } from '@/lib/socials/oauth-state'
import { isReconnectTarget } from '@/lib/socials/reauth-target'

const json = (body: unknown) => new Response(JSON.stringify(body))

/** Who the provider says is signed in. */
interface Who {
  id: string
  handle: string
}
let signedIn: Who

interface Case {
  platform: 'threads' | 'tiktok' | 'x' | 'pinterest' | 'youtube'
  callback: (req: NextRequest) => Promise<Response>
  /** The provider's answers, for the account signed in. */
  respond: (url: string, who: Who) => unknown
  /** The doc a connect of `who` writes: what the reconnect target stores. */
  stored: (who: Who) => { accountId: string; accountHandle: string }
  /** Whether a provider id change for the same handle still lands on the target. */
  handleCounts: boolean
  state?: Doc
}

const CASES: Case[] = [
  {
    platform: 'threads',
    callback: threadsCallback,
    respond: (url, who) => {
      if (url.includes('/oauth/access_token')) return { access_token: 'short', user_id: Number(who.id) }
      if (url.includes('th_exchange_token')) return { access_token: 'long', expires_in: 5184000 }
      if (url.includes('/v1.0/me')) return { id: who.id, username: who.handle, name: who.handle }
    },
    stored: (who) => ({ accountId: who.id, accountHandle: who.handle }),
    handleCounts: true,
  },
  {
    platform: 'tiktok',
    callback: tiktokCallback,
    respond: (url, who) => {
      if (url.includes('/v2/oauth/token/')) return { access_token: 'at', refresh_token: 'rt', expires_in: 86400 }
      if (url.includes('/v2/user/info/')) return { data: { user: { open_id: who.id, display_name: who.handle } } }
    },
    stored: (who) => ({ accountId: who.id, accountHandle: `@${who.handle}` }),
    // The display name is not unique: only the open_id says who it is.
    handleCounts: false,
  },
  {
    platform: 'x',
    callback: xCallback,
    state: { v: 'verifier' },
    respond: (url, who) => {
      if (url.includes('/2/oauth2/token')) return { access_token: 'at', refresh_token: 'rt', token_type: 'bearer' }
      if (url.includes('/2/users/me')) return { data: { id: who.id, name: who.handle, username: who.handle } }
    },
    stored: (who) => ({ accountId: who.id, accountHandle: `@${who.handle}` }),
    handleCounts: true,
  },
  {
    platform: 'pinterest',
    callback: pinterestCallback,
    respond: (url, who) => {
      if (url.includes('/v5/oauth/token')) return { access_token: 'at', refresh_token: 'rt', expires_in: 2592000 }
      if (url.includes('/v5/user_account')) return { id: who.id, username: who.handle }
    },
    // Pinterest's accountId is the username.
    stored: (who) => ({ accountId: who.handle, accountHandle: `@${who.handle}` }),
    handleCounts: false,
  },
  {
    platform: 'youtube',
    callback: youtubeCallback,
    respond: (url, who) => {
      if (url.includes('oauth2.googleapis.com/token')) return { access_token: 'at', refresh_token: 'rt', expires_in: 3599 }
      if (url.includes('/youtube/v3/channels')) return { items: [{ id: who.id, snippet: { title: who.handle, customUrl: `@${who.handle}` } }] }
    },
    stored: (who) => ({ accountId: who.id, accountHandle: `@${who.handle}` }),
    handleCounts: true,
  },
]

const A: Who = { id: '111', handle: 'shop_a' }
const B: Who = { id: '222', handle: 'shop_b' }

beforeEach(() => {
  for (const k of Object.keys(accounts)) delete accounts[k]
  updates.length = 0
  added.length = 0
  captureConnected.mockReset()
  captureFailed.mockReset()
  jest.spyOn(console, 'log').mockImplementation(() => {})
  jest.spyOn(console, 'warn').mockImplementation(() => {})
  process.env.APP_URL = 'https://antwork.io'
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  for (const p of ['THREADS', 'TIKTOK', 'X', 'PINTEREST', 'YOUTUBE']) {
    process.env[`${p}_CLIENT_ID`] = `${p}-id`
    process.env[`${p}_CLIENT_SECRET`] = `${p}-secret`
  }
})

afterEach(() => jest.restoreAllMocks())

describe.each(CASES)('$platform reconnect', (c) => {
  beforeEach(() => {
    signedIn = B
    global.fetch = jest.fn(async (input: string | URL) => {
      const url = String(input)
      const body = c.respond(url, signedIn)
      if (body === undefined) throw new Error(`unexpected fetch ${url}`)
      return json(body)
    }) as unknown as typeof fetch
  })

  const account = (id: string, who: Who, extra: Doc = {}) => {
    accounts[id] = { workspaceId: 'ws1', ownerId: 'u1', platform: c.platform, isActive: true, ...c.stored(who), ...extra }
  }
  const reconnect = (reauthAccountId?: string) => {
    const state = signConnectState({ userId: 'u1', workspaceId: 'ws1', ...c.state, ...(reauthAccountId ? { reauthAccountId } : {}) })!
    return c.callback(
      new NextRequest(`https://antwork.io/api/socials/${c.platform}/callback?code=c&state=${encodeURIComponent(state)}`),
    )
  }
  const landing = (res: Response) => new URL(res.headers.get('location')!)

  it('leaves another account connected here alone and names both', async () => {
    account('docA', A, { tokenHealthStatus: 'needs_reconnection' })
    account('docB', B)
    const to = landing(await reconnect('docA'))
    expect(to.pathname).toBe('/workspace/ws1/connections')
    expect(Object.fromEntries(to.searchParams)).toEqual({
      error: 'reconnect_wrong_account',
      platform: c.platform,
      accountId: 'docA',
      needs: 'shop_a',
      signedInAs: '@shop_b',
    })
    expect(updates).toHaveLength(0)
    expect(added).toHaveLength(0)
    expect(captureConnected).not.toHaveBeenCalled()
    expect(captureFailed).toHaveBeenCalledWith(expect.objectContaining({ platform: c.platform, reason: 'reconnect_wrong_account' }))
  })

  it('does not hand the target to an account not connected here', async () => {
    account('docA', A, { tokenHealthStatus: 'needs_reconnection' })
    const to = landing(await reconnect('docA'))
    expect(to.searchParams.get('error')).toBe('reconnect_wrong_account')
    expect(updates).toHaveLength(0)
    expect(added).toHaveLength(0)
    expect(accounts.docA).toMatchObject(c.stored(A))
  })

  it('reconnects the target when the provider answers as it', async () => {
    signedIn = A
    account('docA', A, { tokenHealthStatus: 'needs_reconnection' })
    const to = landing(await reconnect('docA'))
    expect(to.searchParams.get('error')).toBeNull()
    expect(to.searchParams.get('success')).toBe(`${c.platform}_connected`)
    expect(updates.map(([id]) => id)).toEqual(['docA'])
    expect(accounts.docA).toMatchObject({ tokenHealthStatus: 'healthy', isActive: true })
    expect(added).toHaveLength(0)
  })

  it(c.handleCounts ? 'keeps landing on the target when the id changed but the handle did not' : 'refuses another id behind the same name', async () => {
    signedIn = { id: '999', handle: 'Shop_A' }
    account('docA', A)
    const to = landing(await reconnect('docA'))
    if (c.handleCounts) {
      expect(to.searchParams.get('error')).toBeNull()
      expect(updates.map(([id]) => id)).toEqual(['docA'])
      expect(accounts.docA.accountId).toBe('999')
    } else if (c.platform === 'tiktok') {
      expect(to.searchParams.get('error')).toBe('reconnect_wrong_account')
      expect(updates).toHaveLength(0)
    } else {
      // Pinterest's id is the username: the same name is the same account.
      expect(to.searchParams.get('error')).toBeNull()
      expect(updates.map(([id]) => id)).toEqual(['docA'])
    }
    expect(added).toHaveLength(0)
  })

  it('leaves a plain connect as it was: the account that came back is refreshed', async () => {
    account('docB', B)
    const to = landing(await reconnect())
    expect(to.searchParams.get('error')).toBeNull()
    expect(updates.map(([id]) => id)).toEqual(['docB'])
    expect(added).toHaveLength(0)
  })
})

describe('isReconnectTarget', () => {
  const target = { accountId: '111', accountHandle: '@Shop_A' }
  it('is the same id, or the same handle with case and @ ignored', () => {
    expect(isReconnectTarget(target, { id: '111' })).toBe(true)
    expect(isReconnectTarget(target, { id: '999', handle: 'shop_a' })).toBe(true)
    expect(isReconnectTarget(target, { id: '999', handle: '@SHOP_A' })).toBe(true)
  })
  it('is not another id with another handle, or no handle', () => {
    expect(isReconnectTarget(target, { id: '999', handle: 'shop_b' })).toBe(false)
    expect(isReconnectTarget(target, { id: '999' })).toBe(false)
    expect(isReconnectTarget(target, { id: '999', handle: '' })).toBe(false)
    expect(isReconnectTarget({ accountHandle: '' }, { id: '999', handle: '' })).toBe(false)
  })
})
