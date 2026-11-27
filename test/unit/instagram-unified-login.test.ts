/**
 * What `loginType: 'unified_login'` changes once an Instagram account is
 * connected: graph.facebook.com for every read and write, no token refresh
 * (the system-user token never expires), a health probe that names the IG
 * account instead of /me, and the comment permission under its Facebook
 * Login name. Plus Business Discovery, which only graph.facebook.com serves.
 */
const writes: Array<[string, Record<string, unknown>]> = []
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({ doc: (id: string) => ({ update: async (d: Record<string, unknown>) => void writes.push([id, d]) }) }),
  }),
}))

import type { SocialAccount } from '@/types/database'
import { instagramGraphHost } from '@/lib/platforms/instagram/graph-host'
import { isInstagramTokenExpired, refreshInstagramToken } from '@/lib/platforms/instagram/token'
import { checkInstagramTag, resetInstagramTagChecks } from '@/lib/platforms/instagram/tag-lookup'
import { fetchInstagramFollowers } from '@/lib/platforms/instagram/followers'
import { fetchInstagramMetrics } from '@/lib/platforms/instagram/metrics'
import { checkAccountHealth } from '@/lib/services/connection-health-service'
import { commentSupportFor } from '@/lib/comments/registry'
import { instagramCommentsScopesFor } from '@/lib/socials/meta-comments-scopes'
import {
  instagramIdsFromGranularScopes,
  isInstagramUnifiedTester,
  listAssignedInstagramAccounts,
  pickUnifiedTargetDoc,
  selectUnifiedProfilesToConnect,
} from '@/lib/socials/instagram-unified-login'

const unified = {
  id: 'acc1',
  platform: 'instagram',
  accountId: '1789',
  accountName: 'brand',
  accessToken: 'sys-token',
  loginType: 'unified_login',
  ownerId: 'TestUid020000000000000000000',
  // Long past: a Unified Login token is judged by its probe, never its date.
  expiresAt: new Date(Date.now() - 24 * 3600 * 1000),
} as unknown as SocialAccount
const igLogin = { ...unified, loginType: 'instagram_business_login' } as SocialAccount

const fetchMock = jest.fn()
beforeEach(() => {
  writes.length = 0
  fetchMock.mockReset()
  global.fetch = fetchMock as unknown as typeof fetch
  resetInstagramTagChecks()
})

describe('Graph host per loginType', () => {
  it.each([
    ['instagram_business_login', 'https://graph.instagram.com'],
    ['unified_login', 'https://graph.facebook.com'],
    ['facebook_login', 'https://graph.facebook.com'],
    [undefined, 'https://graph.facebook.com'],
  ])('%s reads from %s', (loginType, host) => {
    expect(instagramGraphHost({ loginType } as Pick<SocialAccount, 'loginType'>)).toBe(host)
  })

  it('sends a Unified Login account\'s reads to graph.facebook.com by IG user id', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ followers_count: 42 })))
    await expect(fetchInstagramFollowers(unified)).resolves.toMatchObject({ state: 'measured', followers: 42 })
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/^https:\/\/graph\.facebook\.com\/v23\.0\/1789\?fields=followers_count/)

    fetchMock.mockReset()
    fetchMock.mockImplementation(async (url: string) =>
      new Response(JSON.stringify(String(url).includes('/insights') ? { data: [] } : { like_count: 1, comments_count: 0, media_type: 'IMAGE' })),
    )
    await fetchInstagramMetrics(unified, 'm1')
    const urls = fetchMock.mock.calls.map(([u]) => String(u))
    expect(urls.every((u) => u.startsWith('https://graph.facebook.com/v23.0/m1'))).toBe(true)
  })
})

describe('Token refresh', () => {
  it('never calls a Unified Login token expired, whatever its date', () => {
    expect(isInstagramTokenExpired(unified)).toBe(false)
    expect(isInstagramTokenExpired(igLogin)).toBe(true)
  })

  it('refreshes nothing on Unified Login: no call, no write, same token', async () => {
    await expect(refreshInstagramToken(unified)).resolves.toBe('sys-token')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(writes).toEqual([])
  })
})

describe('Tag lookup (Business Discovery)', () => {
  it('does not ask graph.instagram.com, which has no business_discovery', async () => {
    await expect(checkInstagramTag(igLogin, 'someone')).resolves.toEqual({ username: 'someone', status: 'unchecked' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('asks graph.facebook.com for a Unified Login account', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ business_discovery: { username: 'someone', name: 'Some One' } })))
    await expect(checkInstagramTag(unified, '@someone')).resolves.toMatchObject({ status: 'found', name: 'Some One' })
    expect(String(fetchMock.mock.calls[0][0]).startsWith('https://graph.facebook.com/v23.0/1789?fields=')).toBe(true)
  })
})

describe('Connection health on Unified Login', () => {
  const answer = (body: unknown, status = 200) => fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }))

  it('probes the IG account on graph.facebook.com and is healthy past its tracking date', async () => {
    answer({ id: '1789' })
    await expect(checkAccountHealth(unified)).resolves.toMatchObject({ isHealthy: true, tokenHealthStatus: 'healthy' })
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/^https:\/\/graph\.facebook\.com\/v23\.0\/1789\?fields=id&/)
  })

  it.each([
    ['an invalid token (190)', { error: { code: 190, message: 'Error validating access token: The user has not authorized application' } }],
    ['an account no longer shared (100/33)', { error: { code: 100, error_subcode: 33, message: 'Object with ID does not exist' } }],
  ])('needs reconnection on %s', async (_label, body) => {
    answer(body, 400)
    await expect(checkAccountHealth(unified)).resolves.toMatchObject({ isHealthy: false, tokenHealthStatus: 'needs_reconnection' })
  })

  it('leaves a checkpoint or an outage healthy', async () => {
    answer({ error: { code: 190, message: 'You cannot access the app till you log in to www.instagram.com and follow the instructions given.' } }, 400)
    await expect(checkAccountHealth(unified)).resolves.toMatchObject({ tokenHealthStatus: 'healthy' })
    fetchMock.mockReset()
    fetchMock.mockResolvedValue(new Response('down', { status: 503 }))
    await expect(checkAccountHealth(unified)).resolves.toMatchObject({ tokenHealthStatus: 'healthy' })
  })
})

describe('Comments permission name', () => {
  it('is instagram_manage_comments on Unified Login', () => {
    expect(instagramCommentsScopesFor(unified)).toEqual(['instagram_manage_comments'])
    expect(instagramCommentsScopesFor(igLogin)).toEqual(['instagram_business_manage_comments'])
  })

  it('reads a Unified Login grant by that name, not as missing the Instagram Login one', () => {
    const support = commentSupportFor('instagram', { ...unified, grantedPermissions: ['instagram_basic', 'instagram_manage_comments'] })
    expect(support.read).toEqual({ ok: true })
  })
})

describe('Shared accounts and their docs', () => {
  it('lists every page of assigned_instagram_accounts, each id once', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ id: '1' }, { id: '2' }], paging: { next: 'https://graph.facebook.com/next' } })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ id: '2' }, { id: '3' }] })))
    await expect(listAssignedInstagramAccounts('t')).resolves.toEqual(['1', '2', '3'])
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/^https:\/\/graph\.facebook\.com\/v23\.0\/me\/assigned_instagram_accounts\?/)
  })

  it('matches by IG user id, then Instagram Login username, then the reconnect target, never one doc twice', () => {
    const docs = [
      { id: 'a', accountId: '1', loginType: 'instagram_business_login' },
      { id: 'b', accountId: '9', accountHandle: '@two', loginType: 'instagram_business_login' },
      { id: 'c', accountId: '8', accountHandle: '@three', loginType: 'unified_login' },
    ]
    const taken = new Set<string>()
    expect(pickUnifiedTargetDoc(docs, { id: '1', username: 'one' }, { taken })).toEqual({ docId: 'a', match: 'account_id' })
    expect(pickUnifiedTargetDoc(docs, { id: '2', username: 'Two' }, { taken })).toEqual({ docId: 'b', match: 'username' })
    // A Unified Login doc is matched by id only, unless it is the reconnect target.
    expect(pickUnifiedTargetDoc(docs, { id: '3', username: 'three' }, { taken })).toEqual({ docId: null, match: null })
    expect(pickUnifiedTargetDoc(docs, { id: '3', username: 'three' }, { reauthTarget: docs[2], taken })).toEqual({ docId: 'c', match: 'reauth' })
    expect(pickUnifiedTargetDoc(docs, { id: '1', username: 'one' }, { taken: new Set(['a']) })).toEqual({ docId: null, match: null })
  })

  // #3520: it used to take whichever account came back, turning the account
  // being reconnected into another one.
  it('never lands another account on the reconnect target', () => {
    const target = { id: 'r', accountId: '5', accountHandle: '@shop_a' }
    expect(pickUnifiedTargetDoc([], { id: '6', username: 'shop_b' }, { reauthTarget: target, taken: new Set() })).toEqual({ docId: null, match: null })
    expect(pickUnifiedTargetDoc([], { id: '7', username: 'Shop_A' }, { reauthTarget: target, taken: new Set() })).toEqual({ docId: 'r', match: 'reauth' })
    expect(pickUnifiedTargetDoc([], { id: '5', username: 'x' }, { reauthTarget: target, taken: new Set(['r']) })).toEqual({ docId: null, match: null })
  })
})

describe('selectUnifiedProfilesToConnect (#2960)', () => {
  const fresh = { id: 'new', username: 'example_hours' }
  const leftover = { id: 'old', username: 'example_user' }
  const elsewhere = [{ id: 'd1', accountId: 'old', isActive: true }]

  it('keeps the new pick and drops an earlier share connected only elsewhere', () => {
    expect(selectUnifiedProfilesToConnect([fresh, leftover], { here: [], elsewhere })).toEqual({ connect: [fresh], skipped: [leftover] })
  })

  it('matches the earlier share by username too', () => {
    const byName = [{ id: 'd1', accountId: 'other-id', accountHandle: '@Example_User', isActive: true }]
    expect(selectUnifiedProfilesToConnect([fresh, leftover], { here: [], elsewhere: byName }).skipped).toEqual([leftover])
  })

  it('keeps an account that is also connected here', () => {
    const here = [{ id: 'h', accountId: 'old' }]
    expect(selectUnifiedProfilesToConnect([fresh, leftover], { here, elsewhere }).connect).toEqual([fresh, leftover])
  })

  it('ignores inactive docs elsewhere', () => {
    const inactive = [{ id: 'd1', accountId: 'old', isActive: false }]
    expect(selectUnifiedProfilesToConnect([fresh, leftover], { here: [], elsewhere: inactive }).skipped).toEqual([])
  })

  it('keeps everything when every shared account is connected elsewhere', () => {
    expect(selectUnifiedProfilesToConnect([leftover], { here: [], elsewhere })).toEqual({ connect: [leftover], skipped: [] })
  })
})

describe('The tester list', () => {
  it('holds only the allowlisted ids', () => {
    expect(isInstagramUnifiedTester('TestUid020000000000000000000')).toBe(true)
    expect(isInstagramUnifiedTester('TestUid030000000000000000000')).toBe(true)
    expect(isInstagramUnifiedTester('TestUid010000000000000000000')).toBe(false)
    expect(isInstagramUnifiedTester(null)).toBe(false)
  })
})

describe('instagramIdsFromGranularScopes', () => {
  it("reads any instagram_* scope's target ids, the fallback for an empty assignment list", () => {
    expect(
      instagramIdsFromGranularScopes([
        { scope: 'instagram_basic', target_ids: ['178', 179] },
        { scope: 'instagram_content_publish', target_ids: ['999'] },
        { scope: 'business_management', target_ids: ['555'] },
        { scope: 'instagram_basic', target_ids: ['178'] },
      ]),
    ).toEqual(['178', '179', '999'])
    expect(instagramIdsFromGranularScopes(undefined)).toEqual([])
    expect(instagramIdsFromGranularScopes([{ scope: 'instagram_basic' }])).toEqual([])
  })
})
