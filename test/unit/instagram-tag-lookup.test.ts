import {
  checkInstagramTag,
  checkInstagramTags,
  recentInstagramTags,
  resetInstagramTagChecks,
} from '@/lib/platforms/instagram/tag-lookup'
import type { SocialAccount, UserTag } from '@/types/database'

jest.mock('@/lib/platforms/instagram/token', () => ({
  refreshInstagramToken: jest.fn(),
  isInstagramTokenExpired: () => false,
}))

// Two queries (published, scheduled); each answers with its own docs.
const queryDocs: Record<string, Array<Record<string, unknown>>> = {}
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => {
      const filters: Record<string, unknown> = {}
      const q = {
        where: (field: string, _op: string, value: unknown) => { filters[field] = value; return q },
        orderBy: () => q,
        limit: () => q,
        select: () => q,
        get: async () => ({ docs: (queryDocs[String(filters.status)] ?? []).map((d) => ({ data: () => d })) }),
      }
      return q
    },
  }),
}))

/**
 * Instagram has no username search, so the composer suggests handles the
 * account tagged before and looks a typed one up with Business Discovery.
 * Only Business and Creator accounts answer; everything else must read as
 * `unchecked`, never as "not found", because a personal account can still be
 * tagged.
 */

const account = {
  id: 'acc1',
  accountId: '1789',
  accessToken: 'tok',
  loginType: 'facebook_login',
} as unknown as SocialAccount

const jsonOk = (body: unknown) => ({ ok: true, json: async () => body })
const ts = (ms: number) => ({ toMillis: () => ms })
const tag = (username: string, extra: Partial<UserTag> = {}): UserTag => ({ username, platform: 'instagram', type: 'photo_tag', ...extra })

beforeEach(() => {
  resetInstagramTagChecks()
  for (const k of Object.keys(queryDocs)) delete queryDocs[k]
})

describe('checkInstagramTag', () => {
  it('returns the profile Business Discovery finds', async () => {
    global.fetch = jest.fn().mockResolvedValue(
      jsonOk({ business_discovery: { username: 'samplebusiness', name: 'Sample Business', profile_picture_url: 'https://cdn/p.jpg' } }),
    ) as unknown as typeof fetch
    await expect(checkInstagramTag(account, '@SampleBusiness ')).resolves.toEqual({
      username: 'samplebusiness',
      status: 'found',
      name: 'Sample Business',
      pictureUrl: 'https://cdn/p.jpg',
    })
    const url = String((global.fetch as jest.Mock).mock.calls[0][0])
    expect(url.startsWith('https://graph.facebook.com/v23.0/1789?fields=')).toBe(true)
    expect(decodeURIComponent(url)).toContain('business_discovery.username(samplebusiness)')
  })

  // graph.instagram.com has no business_discovery ("nonexisting field"), so
  // an Instagram Login account is never sent there.
  it('does not look up a handle for Instagram Login accounts', async () => {
    global.fetch = jest.fn() as unknown as typeof fetch
    await expect(
      checkInstagramTag({ ...account, loginType: 'instagram_business_login' } as SocialAccount, 'someone'),
    ).resolves.toEqual({ username: 'someone', status: 'unchecked' })
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it('reads an error, a network failure and an invalid handle as unchecked', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 400 }) as unknown as typeof fetch
    await expect(checkInstagramTag(account, 'personal.one')).resolves.toEqual({ username: 'personal.one', status: 'unchecked' })

    global.fetch = jest.fn().mockRejectedValue(new Error('offline')) as unknown as typeof fetch
    await expect(checkInstagramTag(account, 'other.one')).resolves.toEqual({ username: 'other.one', status: 'unchecked' })

    global.fetch = jest.fn() as unknown as typeof fetch
    await expect(checkInstagramTag(account, 'not a handle!')).resolves.toMatchObject({ status: 'unchecked' })
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it('asks Instagram once per handle while it is cached', async () => {
    global.fetch = jest.fn().mockResolvedValue(jsonOk({ business_discovery: { username: 'acme' } })) as unknown as typeof fetch
    await checkInstagramTag(account, 'acme')
    await checkInstagramTag(account, '@ACME')
    expect(global.fetch).toHaveBeenCalledTimes(1)
  })

  it('checks each tagged handle once, Instagram media tags only', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 400 }) as unknown as typeof fetch
    const checks = await checkInstagramTags(account, [
      tag('a'),
      tag('a', { mediaIndex: 1 }),
      tag('b'),
      { username: 'Acme', platform: 'linkedin', type: 'mention' },
    ])
    expect(checks.map((c) => c.username)).toEqual(['a', 'b'])
  })
})

describe('recentInstagramTags', () => {
  it('lists handles newest first, each once, skipping deleted posts and non-media tags', async () => {
    queryDocs.published = [
      { scheduledFor: ts(100), content: { userTags: [tag('old.one'), tag('shared')] } },
      { scheduledFor: ts(300), deletedAt: ts(1), content: { userTags: [tag('deleted.one')] } },
    ]
    queryDocs.scheduled = [
      { scheduledFor: ts(200), content: { userTags: [tag('Shared'), tag('newer'), { username: 'Acme', platform: 'linkedin' }] } },
    ]
    await expect(recentInstagramTags('ws1', 'acc1')).resolves.toEqual(['shared', 'newer', 'old.one'])
  })

  it('stops at the limit', async () => {
    queryDocs.published = [{ scheduledFor: ts(1), content: { userTags: [tag('a'), tag('b'), tag('c')] } }]
    await expect(recentInstagramTags('ws1', 'acc1', 2)).resolves.toEqual(['a', 'b'])
  })
})
