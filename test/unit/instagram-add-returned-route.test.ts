/**
 * #158: "Add @B" after a reconnect came back as an Instagram account that is
 * not connected here. The callback kept the account and its token in
 * `oauth_sessions` (`instagram-returned-accounts.ts`); the add route writes it
 * as a new account, once, for the person and workspace it was kept for, within
 * the plan's allowance like any connect.
 */
import { Timestamp } from 'firebase-admin/firestore'

type Doc = Record<string, unknown> & { id: string }
const docs: Doc[] = []
const added: Array<Record<string, unknown>> = []
const sessions = new Map<string, Record<string, unknown>>()
const workspaceUpdates: Array<Record<string, unknown>> = []
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'workspaces') {
        return { doc: () => ({ update: async (d: Record<string, unknown>) => void workspaceUpdates.push(d) }) }
      }
      if (name === 'oauth_sessions') {
        return {
          doc: (id: string) => ({
            get: async () => ({ exists: sessions.has(id), data: () => sessions.get(id) }),
            delete: async () => void sessions.delete(id),
          }),
        }
      }
      const filters: Record<string, unknown> = {}
      const query = {
        where: (field: string, _op: string, value: unknown) => {
          filters[field] = value
          return query
        },
        get: async () => {
          const hits = docs.filter((d) => Object.entries(filters).every(([k, v]) => d[k] === v))
          return { docs: hits.map((d) => ({ id: d.id, get: (f: string) => d[f] })) }
        },
      }
      return {
        ...query,
        add: async (d: Record<string, unknown>) => {
          added.push(d)
          return { id: `new${added.length}` }
        },
      }
    },
  }),
}))
let principal: { userId: string; workspaceId: string; surface: string; clientLinkId?: string } = {
  userId: 'member1',
  workspaceId: 'ws1',
  surface: 'web',
}
jest.mock('@/lib/socials/connect-auth', () => ({
  resolveConnectPrincipal: async () => ({ ok: true, principal }),
  connectAuthFailureResponse: jest.fn(),
}))
const captureConnected = jest.fn()
const captureFailed = jest.fn()
jest.mock('@/lib/social-connect-analytics', () => ({
  captureSocialConnected: (...a: unknown[]) => captureConnected(...a),
  captureSocialConnectFailed: (...a: unknown[]) => captureFailed(...a),
}))
jest.mock('@/lib/workspace-access', () => ({ workspaceBillingOwner: async () => 'owner1' }))
jest.mock('@/lib/workspace-naming', () => ({ nameWorkspaceAfterAccount: jest.fn() }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn() }))
jest.mock('@/lib/storage-admin', () => ({
  storeSocialProfileImage: jest.fn(async (_u: string, _w: string, _p: string, id: string) => `https://storage/profile-${id}.jpg`),
}))
let limit: 'ok' | 'pay' | 'refuse' = 'ok'
jest.mock('@/lib/quota-helpers', () => ({
  checkSocialAccountLimit: jest.fn(async () => {
    if (limit !== 'ok') throw new Error(limit)
  }),
  isAccountPaymentRequired: (e: Error) => e.message === 'pay',
  accountLimitErrorCode: () => 'social_account_limit_reached',
}))
const provisionPaidAccount = jest.fn(async (_input: Record<string, unknown>) => Response.redirect('https://antwork.io/paywall'))
jest.mock('@/lib/socials/provision-over-allowance', () => ({
  provisionPaidAccount: (input: Record<string, unknown>) => provisionPaidAccount(input),
}))

import { NextRequest } from 'next/server'
import { GET as addReturned } from '@/app/api/socials/instagram/add-returned/route'

const SESSION = 'instagram_add_1_abc'
const kept = (over: Record<string, unknown> = {}) => ({
  purpose: 'instagram_add_returned',
  platform: 'instagram',
  userId: 'owner1',
  actorId: 'member1',
  workspaceId: 'ws1',
  loginType: 'unified',
  accounts: [
    {
      username: 'shop_b',
      profilePictureUrl: 'https://cdn/b.jpg',
      fields: { workspaceId: 'ws1', accountId: '222', accountName: 'shop_b', accountHandle: '@shop_b', accessToken: 'tok-b', loginType: 'unified_login', accountType: 'business' },
    },
  ],
  expiresAtTimestamp: Timestamp.fromDate(new Date(Date.now() + 60_000)),
  ...over,
})

beforeEach(() => {
  docs.length = 0
  added.length = 0
  sessions.clear()
  workspaceUpdates.length = 0
  captureConnected.mockReset()
  captureFailed.mockReset()
  provisionPaidAccount.mockClear()
  limit = 'ok'
  principal = { userId: 'member1', workspaceId: 'ws1', surface: 'web' }
  process.env.APP_URL = 'https://antwork.io'
})

const press = (session = SESSION) =>
  addReturned(new NextRequest(`https://antwork.io/api/socials/instagram/add-returned?workspaceId=ws1&ticket=t&session=${session}`))
const location = async (res: Response | Promise<Response>) => (await res).headers.get('location')

describe('GET /api/socials/instagram/add-returned', () => {
  it('adds the account that came back, with its token, as a new account of the owner', async () => {
    sessions.set(SESSION, kept())
    expect(await location(press())).toBe('https://antwork.io/workspace/ws1/connections?success=instagram_connected')
    expect(added).toHaveLength(1)
    expect(added[0]).toMatchObject({
      accountId: '222',
      accountHandle: '@shop_b',
      accessToken: 'tok-b',
      loginType: 'unified_login',
      isActive: true,
      ownerId: 'owner1',
      connectedBy: 'member1',
      platform: 'instagram',
      workspaceId: 'ws1',
      profileImageUrl: 'https://storage/profile-222.jpg',
    })
    expect(sessions.has(SESSION)).toBe(false)
    expect(workspaceUpdates).toHaveLength(1)
    expect(captureConnected).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'owner1', isReconnect: false, loginType: 'unified', accountCount: 1 }),
    )
  })

  it('adds once: a second press finds the offer spent', async () => {
    sessions.set(SESSION, kept())
    await press()
    expect(await location(press())).toBe('https://antwork.io/workspace/ws1/connections?error=instagram_add_expired')
    expect(added).toHaveLength(1)
  })

  it.each([
    ['another member', { actorId: 'member2' }],
    ['another workspace', { workspaceId: 'ws2' }],
    ['another purpose', { purpose: 'youtube' }],
  ])('refuses an offer kept for %s', async (_label, over) => {
    sessions.set(SESSION, kept(over))
    expect(await location(press())).toContain('error=instagram_add_expired')
    expect(added).toHaveLength(0)
  })

  it('refuses an offer past its ten minutes, and spends it', async () => {
    sessions.set(SESSION, kept({ expiresAtTimestamp: Timestamp.fromDate(new Date(Date.now() - 1000)) }))
    expect(await location(press())).toContain('error=instagram_add_expired')
    expect(added).toHaveLength(0)
    expect(sessions.has(SESSION)).toBe(false)
  })

  it('refuses a session id that is not an add offer', async () => {
    sessions.set('youtube_1', kept())
    expect(await location(press('youtube_1'))).toContain('error=instagram_add_expired')
    expect(sessions.has('youtube_1')).toBe(true)
  })

  it('adds nothing when the account was connected here meanwhile', async () => {
    docs.push({ id: 'docB', workspaceId: 'ws1', platform: 'instagram', accountId: '222', accountHandle: '@shop_b' })
    sessions.set(SESSION, kept())
    expect(await location(press())).toContain('success=instagram_connected')
    expect(added).toHaveLength(0)
    expect(captureConnected).not.toHaveBeenCalled()
  })

  it('goes to the paywall past the allowance, like any connect', async () => {
    limit = 'pay'
    sessions.set(SESSION, kept())
    expect(await location(press())).toBe('https://antwork.io/paywall')
    expect(provisionPaidAccount).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'owner1', workspaceId: 'ws1', platform: 'instagram', loginType: 'unified' }),
    )
    expect(added).toHaveLength(0)
  })

  it('says so when the plan has no room', async () => {
    limit = 'refuse'
    sessions.set(SESSION, kept())
    expect(await location(press())).toBe('https://antwork.io/workspace/ws1/connections?error=social_account_limit_reached')
    expect(captureFailed).toHaveBeenCalledWith(expect.objectContaining({ reason: 'account_limit_reached' }))
    expect(added).toHaveLength(0)
  })
})
