/**
 * #3434: Pinterest connected accounts it refuses Antwork's app access to (403,
 * code 6410, "Your application does not have access to read pinner data"), and
 * they read as healthy until a draft or publish failed. The callback now runs
 * the boards lookup once: a refusal is said on the account (`platformHold`,
 * `pinterest_app_access`) and on the connect result, the account stays healthy
 * and active, and a 200 or a timeout connects as before.
 */
import { FieldValue } from 'firebase-admin/firestore'

type Doc = Record<string, unknown>
const accounts: Record<string, Doc> = {}
let nextId = 1

function apply(doc: Doc, update: Doc) {
  for (const [key, value] of Object.entries(update)) {
    if (value instanceof FieldValue && value.isEqual(FieldValue.delete())) delete doc[key]
    else doc[key] = value
  }
}

function query(filters: Array<[string, unknown]> = []) {
  const q = {
    where: (field: string, _op: string, value: unknown) => query([...filters, [field, value]]),
    limit: () => q,
    get: async () => {
      const docs = Object.entries(accounts)
        .filter(([, d]) => filters.every(([f, v]) => d[f] === v))
        .map(([id, d]) => ({ id, data: () => d }))
      return { empty: docs.length === 0, docs }
    },
  }
  return q
}

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'workspaces') return { doc: () => ({ update: jest.fn() }) }
      return {
        ...query(),
        doc: (id: string) => ({
          get: async () => ({ id, exists: id in accounts, data: () => accounts[id] }),
          update: async (u: Doc) => apply(accounts[id], u),
        }),
        add: async (d: Doc) => {
          const id = `doc${nextId++}`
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
  reportSocialCallbackError: jest.fn(),
}))
jest.mock('@/lib/workspace-naming', () => ({ nameWorkspaceAfterAccount: jest.fn() }))
jest.mock('@/lib/workspace-access', () => ({ workspaceBillingOwner: async () => 'u1' }))
jest.mock('@/lib/storage-admin', () => ({ storeSocialProfileImage: async () => 'https://img/stored.jpg' }))
jest.mock('@/lib/quota-helpers', () => ({
  checkSocialAccountLimit: jest.fn(async () => undefined),
  isAccountPaymentRequired: () => false,
  accountLimitErrorCode: () => 'account_limit_reached',
}))
jest.mock('@/lib/socials/provision-over-allowance', () => ({
  gateReconnect: jest.fn(async () => null),
  provisionPaidAccount: jest.fn(),
}))

import { NextRequest } from 'next/server'
import { GET as callback } from '@/app/api/socials/pinterest/callback/route'
import { signConnectState } from '@/lib/socials/oauth-state'
import { probePinterestAppAccess } from '@/lib/platforms/pinterest/boards'
import { platformHold, platformHoldKindFor, platformHoldPayload } from '@/lib/socials/platform-hold'
import { blockedKind } from '@/lib/socials/account-attention'
import type { SocialAccount } from '@/types/database'
import en from '@/messages/en.json'
import es from '@/messages/es.json'

const REFUSED_BODY = JSON.stringify({ code: 6410, message: 'Your application does not have access to read pinner data' })
const json = (body: unknown, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })

let boards: () => Promise<Response>

beforeEach(() => {
  for (const k of Object.keys(accounts)) delete accounts[k]
  captureConnected.mockReset()
  jest.spyOn(console, 'log').mockImplementation(() => {})
  jest.spyOn(console, 'warn').mockImplementation(() => {})
  process.env.APP_URL = 'https://antwork.io'
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  process.env.PINTEREST_CLIENT_ID = 'pin-client'
  process.env.PINTEREST_CLIENT_SECRET = 'pin-secret'
  boards = async () => json({ items: [{ id: 'b1', name: 'Board' }] })
  global.fetch = jest.fn(async (input: string | URL) => {
    const url = String(input)
    if (url === 'https://api.pinterest.com/v5/oauth/token') return json({ access_token: 'at', refresh_token: 'rt', expires_in: 2592000 })
    if (url === 'https://api.pinterest.com/v5/user_account') return json({ username: 'shop', profile_image: 'https://img/p.jpg' })
    if (url.startsWith('https://api.pinterest.com/v5/boards')) return boards()
    throw new Error(`unexpected fetch ${url}`)
  }) as unknown as typeof fetch
})

afterEach(() => jest.restoreAllMocks())

const run = (extra: Doc = {}) => {
  const state = signConnectState({ userId: 'u1', workspaceId: 'ws1', ...extra })!
  return callback(new NextRequest(`https://antwork.io/api/socials/pinterest/callback?code=c&state=${encodeURIComponent(state)}`))
}
const landing = (res: Response) => new URL(res.headers.get('location')!)
const onlyAccount = () => {
  const docs = Object.values(accounts)
  expect(docs).toHaveLength(1)
  return docs[0]
}

describe('pinterest callback, the boards lookup at connect', () => {
  it('on a 403 code 6410, connects the account healthy and says Pinterest refuses it', async () => {
    boards = async () => json(REFUSED_BODY, 403)
    const to = landing(await run())
    expect(to.searchParams.get('success')).toBe('pinterest_connected')

    const account = onlyAccount()
    // Not a reconnect, not deactivated: wording only.
    expect(account).toMatchObject({ platform: 'pinterest', isActive: true, tokenHealthStatus: 'healthy' })
    expect(account.pinterestAppAccessRefusedAt).toBeDefined()

    const hold = platformHold(account)
    expect(hold?.kind).toBe('pinterest_app_access')
    const advice = String(platformHoldPayload(hold!).advice)
    expect(advice).toMatch(/reconnecting will not help/)
    expect(advice).toMatch(/directly on Pinterest/)

    // Connections lists it under "Needs you" with that wording, and a link to
    // Pinterest rather than a Reconnect button.
    expect(blockedKind({ ...account, id: 'a' } as unknown as SocialAccount)).toBe('pinterestAppAccess')
    expect(en.socials.table.fix.pinterestAppAccess).toMatch(/reconnecting won't help/i)
    expect(es.socials.table.fix.pinterestAppAccess).toMatch(/reconectar no lo soluciona/i)

    expect(captureConnected).toHaveBeenCalledWith(expect.objectContaining({ platform: 'pinterest', connectedNote: 'pinterest_app_access' }))
  })

  it('on a 200, connects as today', async () => {
    landing(await run())
    const account = onlyAccount()
    expect(account).toMatchObject({ isActive: true, tokenHealthStatus: 'healthy' })
    expect(account.pinterestAppAccessRefusedAt).toBeUndefined()
    expect(platformHold(account)).toBeNull()
    expect(captureConnected).toHaveBeenCalledWith(expect.not.objectContaining({ connectedNote: expect.anything() }))
  })

  it('on a timeout, connects as today', async () => {
    boards = async () => {
      throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' })
    }
    const to = landing(await run())
    expect(to.searchParams.get('success')).toBe('pinterest_connected')
    const account = onlyAccount()
    expect(account.pinterestAppAccessRefusedAt).toBeUndefined()
    expect(account.tokenHealthStatus).toBe('healthy')
  })

  it('ignores any other lookup failure, a dead-token 401 included', async () => {
    boards = async () => json({ code: 2, message: 'Authentication failed.' }, 401)
    landing(await run())
    const account = onlyAccount()
    expect(account.pinterestAppAccessRefusedAt).toBeUndefined()
    expect(account.tokenHealthStatus).toBe('healthy')
  })

  it('clears an old refusal on a reconnect whose lookup answers', async () => {
    accounts.existing = {
      workspaceId: 'ws1',
      ownerId: 'u1',
      platform: 'pinterest',
      accountId: 'shop',
      isActive: true,
      tokenHealthStatus: 'healthy',
      pinterestAppAccessRefusedAt: new Date(),
    }
    landing(await run())
    expect(Object.keys(accounts)).toEqual(['existing'])
    expect(accounts.existing.pinterestAppAccessRefusedAt).toBeUndefined()
  })

  it('keeps an old refusal when the reconnect lookup times out', async () => {
    const at = new Date()
    accounts.existing = { workspaceId: 'ws1', ownerId: 'u1', platform: 'pinterest', accountId: 'shop', isActive: true, pinterestAppAccessRefusedAt: at }
    boards = async () => {
      throw new Error('network down')
    }
    landing(await run())
    expect(accounts.existing.pinterestAppAccessRefusedAt).toBe(at)
  })
})

describe('probePinterestAppAccess', () => {
  it('reads only an app-access refusal as refused', async () => {
    boards = async () => json(REFUSED_BODY, 403)
    await expect(probePinterestAppAccess('at')).resolves.toBe('refused')
    boards = async () => json({ message: 'Forbidden' }, 403)
    await expect(probePinterestAppAccess('at')).resolves.toBe('unknown')
    boards = async () => json('oops', 500)
    await expect(probePinterestAppAccess('at')).resolves.toBe('unknown')
    boards = async () => json({ items: [] })
    await expect(probePinterestAppAccess('at')).resolves.toBe('ok')
  })
})

describe('a publish that meets the refusal', () => {
  it('marks the same hold on the account', () => {
    const message = "Pinterest refused Antwork's app access to this account (403): Your application does not have access to read pinner data"
    expect(platformHoldKindFor('pinterest', message)).toBe('pinterest_app_access')
    expect(platformHoldKindFor('pinterest', 'Pinterest authentication failed (401). Please reconnect your Pinterest account.')).toBeNull()
  })
})
