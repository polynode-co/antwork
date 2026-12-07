/**
 * A YouTube video scheduled in Studio (private, with a `status.publishAt`
 * ahead) is listed by MCP `fetch_platform_posts` and the API's
 * `platform-posts:fetch` as scheduled, with that time, never as published;
 * Home's recent posts and the voice samples leave it out.
 *
 * The real YouTube fetcher runs under the real `fetchPlatformPosts`, on a
 * channel with a published video, a scheduled one and a private one with no
 * publish time. The `videos.list` answers have the Data API's shape: a
 * scheduled video comes back `privacyStatus: "private"` with `publishAt`,
 * and its `snippet.publishedAt` is the upload time.
 */
import { NextRequest } from 'next/server'
import type { PlatformPost } from '@/types/database'

type Doc = Record<string, unknown>
const accounts: Record<string, Doc> = {
  'acc-yt': { workspaceId: 'ws-1', platform: 'youtube', accountHandle: 'brand', accountName: 'Brand', isActive: true, accessToken: 'yt-token' },
}

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => {
          const data = name === 'social_accounts' ? accounts[id] : undefined
          return { id, exists: !!data, data: () => data }
        },
        set: async () => undefined,
      }),
    }),
  }),
}))
jest.mock('@/lib/utils', () => ({ sleep: jest.fn(async () => undefined) }))
jest.mock('@/lib/platforms/youtube/token', () => ({ isYouTubeTokenExpired: () => false, refreshYouTubeToken: jest.fn() }))
jest.mock('@/lib/platforms/common/token-utils', () => ({ ensureValidToken: jest.fn(async () => 'yt-token') }))
jest.mock('@/lib/platforms/common/post-fetchers', () => ({
  getRefreshFn: jest.fn(async () => undefined),
  getFetcher: jest.fn(async () => jest.requireActual('@/lib/platforms/youtube/fetcher')),
}))
jest.mock('@/lib/workspaces/agent-workspace-reads', () => ({
  workspaceSocialAccountsForAgent: jest.fn(async () => Object.entries(accounts).map(([id, a]) => ({ id, ...a }))),
}))
jest.mock('@/lib/workspace-access', () => ({
  isWorkspaceMember: jest.fn(async (actor?: string, wid?: string) => actor === 'user-1' && wid === 'ws-1'),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/api-error', () => ({ serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })) }))
jest.mock('@/lib/log', () => ({ log: { warn: jest.fn(), info: jest.fn(), error: jest.fn() } }))
jest.mock('@/lib/api-v1/authenticate', () => ({ authenticateApiV1: jest.fn() }))

import { fetchHistoricalPosts, youtubeScheduledFor } from '@/lib/platforms/youtube/fetcher'
import { fetchWorkspacePlatformPosts } from '@/lib/platforms/common/workspace-platform-posts'
import { POST as restRoute } from '@/app/api/v1/accounts/[accountId]/platform-posts:fetch/route'
import { authenticateApiV1 } from '@/lib/api-v1/authenticate'
import { toRecentPosts } from '@/lib/platforms/recent-posts-store'
import { voiceSamplesFor } from '@/lib/posts/voice-samples'
import type { SocialAccount } from '@/types/database'

const NOW = Date.parse('2026-12-07T12:00:00Z')
const PUBLISH_AT = '2026-12-10T15:00:00Z'

const video = (id: string, title: string, status: Doc, publishedAt: string) => ({
  id,
  snippet: { title, description: '', publishedAt },
  statistics: { viewCount: '10', likeCount: '1', commentCount: '0' },
  status: { uploadStatus: 'processed', ...status },
})
const VIDEOS = [
  video('vid-sched', 'Launch day', { privacyStatus: 'private', publishAt: PUBLISH_AT }, '2026-12-06T09:00:00Z'),
  video('vid-pub', 'Last week', { privacyStatus: 'public' }, '2026-12-01T09:00:00Z'),
  video('vid-priv', 'Just for me', { privacyStatus: 'private' }, '2026-11-20T09:00:00Z'),
]

const videosUrls: string[] = []
let keyId = 0
beforeEach(() => {
  jest.clearAllMocks()
  jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout'] })
  videosUrls.length = 0
  global.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
    if (url.includes('/channels?')) return json({ items: [{ contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] })
    if (url.includes('/playlistItems?')) return json({ items: VIDEOS.map((v) => ({ snippet: { resourceId: { videoId: v.id } } })) })
    if (url.includes('/videos?')) {
      videosUrls.push(url)
      return json({ items: VIDEOS })
    }
    throw new Error(`unexpected fetch ${url}`)
  }) as typeof fetch
  ;(authenticateApiV1 as jest.Mock).mockImplementation(async () => ({
    ok: true,
    principal: { keyId: `yt-scheduled-${++keyId}`, ownerId: 'user-1', scopes: ['read'] },
    rateLimit: { allowed: true, limit: 10000, remaining: 9999, resetAt: new Date('2026-12-31T00:00:00Z'), retryAfterSeconds: 0, scope: 'ok' },
  }))
})
afterEach(() => jest.useRealTimers())

const byId = (posts: unknown[]) => Object.fromEntries((posts as Doc[]).map((p) => [p.id, p]))

describe('youtubeScheduledFor', () => {
  it('a private video with a publishAt ahead is scheduled for it', () => {
    expect(youtubeScheduledFor({ privacyStatus: 'private', publishAt: PUBLISH_AT }, NOW)?.toISOString()).toBe('2026-12-10T15:00:00.000Z')
  })
  it('a public, a private unscheduled, a past publishAt or a bad date is not', () => {
    expect(youtubeScheduledFor({ privacyStatus: 'public' }, NOW)).toBeUndefined()
    expect(youtubeScheduledFor({ privacyStatus: 'private' }, NOW)).toBeUndefined()
    expect(youtubeScheduledFor({ privacyStatus: 'private', publishAt: '2026-12-01T00:00:00Z' }, NOW)).toBeUndefined()
    expect(youtubeScheduledFor({ privacyStatus: 'private', publishAt: 'soon' }, NOW)).toBeUndefined()
    expect(youtubeScheduledFor(undefined, NOW)).toBeUndefined()
  })
})

describe('the YouTube fetcher', () => {
  it('asks videos.list for status, and marks only the scheduled video', async () => {
    const posts = await fetchHistoricalPosts({ id: 'acc-yt', ...accounts['acc-yt'] } as unknown as SocialAccount, { maxPosts: 10 })
    expect(decodeURIComponent(videosUrls[0])).toContain('part=snippet,statistics,status')
    const scheduled = posts.find((p) => p.platformPostId === 'vid-sched')
    expect(scheduled?.scheduledFor?.toISOString()).toBe('2026-12-10T15:00:00.000Z')
    expect(posts.find((p) => p.platformPostId === 'vid-pub')?.scheduledFor).toBeUndefined()
    expect(posts.find((p) => p.platformPostId === 'vid-priv')?.scheduledFor).toBeUndefined()
  })
})

describe('fetch_platform_posts on a channel with a scheduled video', () => {
  it('MCP: the scheduled video is marked with its time and no publish date, and not counted as published', async () => {
    const all = await fetchWorkspacePlatformPosts('ws-1', { maxPosts: 10, actorId: 'user-1' })
    if (!all.ok) throw new Error('read refused')
    const entry = all.entries[0]
    const posts = byId(entry.posts as unknown[])
    expect(posts['vid-sched']).toMatchObject({ scheduled: true, scheduledFor: '2026-12-10T15:00:00.000Z', publishedAt: null })
    expect(posts['vid-pub']).toMatchObject({ publishedAt: '2026-12-01T09:00:00.000Z' })
    expect(posts['vid-pub']).not.toHaveProperty('scheduled')
    expect(posts['vid-priv']).toMatchObject({ publishedAt: '2026-11-20T09:00:00.000Z' })
    expect(posts['vid-priv']).not.toHaveProperty('scheduled')
    expect(entry).toMatchObject({ postCount: 2, scheduledCount: 1 })
    expect(all.totalPosts).toBe(2)
  })

  it('REST: the same rows, postCount published only, scheduledCount the rest', async () => {
    const res = await restRoute(
      new NextRequest('https://antwork.io/api/v1/accounts/acc-yt/platform-posts:fetch', { method: 'POST', body: JSON.stringify({ maxPosts: 10 }) }),
      { params: Promise.resolve({ accountId: 'acc-yt' }) },
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as Doc
    const posts = byId(body.posts as unknown[])
    expect(posts['vid-sched']).toMatchObject({ scheduled: true, scheduledFor: '2026-12-10T15:00:00.000Z', publishedAt: null })
    expect(posts['vid-pub']).not.toHaveProperty('scheduled')
    expect(posts['vid-priv']).not.toHaveProperty('scheduled')
    expect(body).toMatchObject({ postCount: 2, scheduledCount: 1 })
  })

  it('voice samples leave the scheduled video out', async () => {
    const samples = await voiceSamplesFor('ws-1', { id: 'acc-yt', ...accounts['acc-yt'] }, 10)
    expect(samples.map((s) => s.text)).toEqual(['Last week', 'Just for me'])
  })
})

describe("Home's recent posts", () => {
  it('store published videos only', () => {
    const post = (id: string, extra: Partial<PlatformPost> = {}): PlatformPost => ({
      id: '',
      workspaceId: 'ws-1',
      socialAccountId: 'acc-yt',
      platform: 'youtube',
      platformPostId: id,
      text: id,
      publishedAt: new Date('2026-12-01T09:00:00Z'),
      fetchedAt: new Date(NOW),
      ...extra,
    })
    const recent = toRecentPosts([post('vid-pub'), post('vid-sched', { scheduledFor: new Date(PUBLISH_AT) })], NOW)
    expect(recent.map((p) => p.platformPostId)).toEqual(['vid-pub'])
  })
})
