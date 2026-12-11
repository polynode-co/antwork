/**
 * Analytics → an account → Posts lists only the posts that account published
 * in the window: the rows of its performance report. Drafts (with or without
 * a proposed time), scheduled, held for approval, failed and deleted posts
 * stay on the Posts page. The toggle's count and the CSV count the same rows.
 */
import type { ScheduledPost, SocialAccount } from '@/types/database'

type Doc = Record<string, unknown> & { id: string }
let store: Record<string, Doc[]> = {}

// A Firestore stand-in that applies the filters the report's query asks for,
// so the status and window rules tested here are the query's own.
jest.mock('@/lib/firebase-admin', () => {
  const query = (docs: Doc[]): unknown => ({
    where: (field: string, op: string, value: unknown) =>
      query(
        docs.filter((d) => {
          const v = d[field]
          if (op === '==') return v === value
          if (!(v instanceof Date) || !(value instanceof Date)) return false
          return op === '>=' ? v >= value : op === '<=' ? v <= value : false
        }),
      ),
    orderBy: () => query(docs),
    limit: (n: number) => query(docs.slice(0, n)),
    get: async () => ({ docs: docs.map(({ id, ...data }) => ({ id, data: () => data })) }),
  })
  return { getAdminDb: () => ({ collection: (name: string) => query(store[name] ?? []) }) }
})

import { buildWorkspacePerformance } from '@/lib/metrics/performance'
import { accountPosts, reportedPostIds, rowsByAccount } from '@/lib/metrics/analytics-overview'
import { buildAnalyticsCsv } from '@/lib/metrics/analytics-csv'
import { buildSections } from '@/components/posts/shared/post-sections'

const NOW = new Date('2026-11-20T10:00:00Z')
const FROM = new Date('2026-11-01T00:00:00.000Z')
const TO = new Date('2026-11-30T23:59:59.999Z')
const day = (d: number) => new Date(Date.UTC(2026, 10, d, 9))

function post(id: string, over: Record<string, unknown> = {}): ScheduledPost {
  return {
    id,
    workspaceId: 'ws',
    userId: 'u',
    accountId: 'acc-x',
    platform: 'x',
    status: 'scheduled',
    content: { text: id },
    createdAt: day(1),
    updatedAt: day(1),
    scheduledFor: day(25),
    ...over,
  } as unknown as ScheduledPost
}

const published = (id: string, at: Date, over: Record<string, unknown> = {}) =>
  post(id, {
    status: 'published',
    publishedAt: at,
    scheduledFor: at,
    platformStatus: { x: { status: 'success', postId: `x-${id}` } },
    platformMetrics: { x: { metrics: { likes: 3, comments: 1, shares: 0, impressions: 90 }, fetchedAt: NOW.toISOString() } },
    ...over,
  })

const posts: ScheduledPost[] = [
  post('draft-no-time', { status: 'draft', scheduledFor: day(1), createdAt: day(1) }),
  post('draft-proposed', { status: 'draft', scheduledFor: day(24), createdAt: day(2) }),
  post('scheduled', { status: 'scheduled', scheduledFor: day(26) }),
  post('pending', { status: 'pending_approval', scheduledFor: day(27) }),
  post('failed', { status: 'failed', scheduledFor: day(10), platformStatus: { x: { status: 'failed', error: 'rejected' } } }),
  published('pub-recent', day(18)),
  published('pub-older', day(5)),
  // Published, but the last metrics read failed: still a published post.
  published('pub-metrics-failed', day(12), {
    platformMetrics: { x: { metrics: {}, fetchedAt: NOW.toISOString(), degradedFields: ['impressions'], lastError: 'rate limited' } },
  }),
  published('pub-deleted', day(15), { deletedAt: day(16) }),
  published('pub-before-window', new Date('2026-10-20T09:00:00Z')),
  published('other-account', day(14), { accountId: 'acc-li', platform: 'linkedin', platformStatus: { linkedin: { status: 'success' } } }),
]

const accounts = [
  { id: 'acc-x', workspaceId: 'ws', platform: 'x', isActive: true },
  { id: 'acc-li', workspaceId: 'ws', platform: 'linkedin', isActive: true },
] as unknown as SocialAccount[]

beforeEach(() => {
  store = {
    posts: posts.map((p) => ({ ...p }) as unknown as Doc),
    social_accounts: accounts.map((a) => ({ ...a }) as unknown as Doc),
  }
})

async function accountView(accountId: string) {
  const report = await buildWorkspacePerformance('ws', { from: FROM, to: TO, compare: true })
  const reportRows = rowsByAccount(report.rows).get(accountId) ?? []
  const listed = accountPosts(posts, 'ws', accountId, reportedPostIds(reportRows)).map((p) => ({ post: p }))
  return { reportRows, listed, sections: buildSections(listed, NOW) }
}

describe('Analytics → Posts', () => {
  it('lists only the posts the account published in the window', async () => {
    const { listed } = await accountView('acc-x')
    expect(listed.map((r) => r.post.id).sort()).toEqual(['pub-metrics-failed', 'pub-older', 'pub-recent'])
  })

  it('files them by publish date, newest first, with no Later or No date group', async () => {
    const { sections } = await accountView('acc-x')
    expect(sections.map((s) => [s.key, s.entries.map((e) => e.row.post.id)])).toEqual([
      ['published', ['pub-recent']],
      ['earlier', ['pub-metrics-failed', 'pub-older']],
    ])
  })

  it('counts what it lists, and the CSV exports the same posts', async () => {
    const { reportRows, listed, sections } = await accountView('acc-x')
    const total = sections.reduce((n, s) => n + s.total, 0)
    expect(total).toBe(listed.length)
    const csvLines = buildAnalyticsCsv(reportRows).trim().split('\n').slice(1)
    expect(csvLines).toHaveLength(listed.length)
  })

  it('is empty for an account with nothing published in the window', async () => {
    store.posts = store.posts.filter((p) => p.accountId !== 'acc-x' || p.status !== 'published')
    const { listed } = await accountView('acc-x')
    expect(listed).toEqual([])
  })

  it('leaves every status in place without a published list (the account page)', () => {
    expect(accountPosts(posts, 'ws', 'acc-x').map((p) => p.id)).toContain('draft-no-time')
    expect(accountPosts(posts, 'ws', 'acc-x')).toHaveLength(10)
  })
})
