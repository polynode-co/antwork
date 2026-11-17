import type { PostRow } from '@/components/posts/tables/posts-table'
import { nextSort, sortPostSections } from '@/components/posts/shared/post-sort'
import { buildSections } from '@/components/posts/shared/post-sections'
import type { ScheduledPost } from '@/types/database'

const NOW = new Date('2026-11-17T12:00:00Z')

function row(id: string, opts: { views?: number; campaignId?: string; status?: 'success' | 'draft'; at?: string; platform?: string }): PostRow {
  const status = opts.status ?? 'success'
  const platform = opts.platform ?? 'x'
  const at = new Date(opts.at ?? '2026-11-01T10:00:00Z')
  const post = {
    id,
    workspaceId: 'w',
    accountId: `acc-${platform}`,
    platform,
    campaignId: opts.campaignId,
    status: status === 'success' ? 'published' : 'draft',
    scheduledFor: at,
    publishedAt: status === 'success' ? at : undefined,
    createdAt: at,
    updatedAt: at,
    content: { text: id, mediaUrls: [] },
    platformStatus: status === 'success' ? { [platform]: { status: 'success' } } : {},
    platformMetrics: opts.views !== undefined ? { [platform]: { metrics: { impressions: opts.views } } } : undefined,
  } as unknown as ScheduledPost
  return { post, platform, account: null, platformStatus: status, platformAccounts: [{ platform, account: null }] } as PostRow
}

const ids = (rows: PostRow[], sort: Parameters<typeof sortPostSections>[1]) =>
  sortPostSections(buildSections(rows, NOW), sort).flatMap((s) => s.entries.map((e) => e.row.post.id))

describe('posts table sorting', () => {
  it('cycles a metric column: high first, low first, then off', () => {
    const first = nextSort(null, 'views')
    expect(first).toEqual({ key: 'views', dir: 'desc' })
    const second = nextSort(first, 'views')
    expect(second).toEqual({ key: 'views', dir: 'asc' })
    expect(nextSort(second, 'views')).toBeNull()
    expect(nextSort(null, 'post')).toEqual({ key: 'post', dir: 'asc' })
  })

  it('keeps the date sections when nothing is sorted', () => {
    const rows = [row('a', { views: 1 }), row('b', { views: 5 })]
    expect(sortPostSections(buildSections(rows, NOW), null)).toEqual(buildSections(rows, NOW))
  })

  it('orders by the column in one list, posts without the value last either way', () => {
    const rows = [row('low', { views: 10 }), row('none', { status: 'draft' }), row('high', { views: 900 })]
    expect(ids(rows, { key: 'views', dir: 'desc' })).toEqual(['high', 'low', 'none'])
    expect(ids(rows, { key: 'views', dir: 'asc' })).toEqual(['low', 'high', 'none'])
    expect(sortPostSections(buildSections(rows, NOW), { key: 'views', dir: 'desc' })[0].key).toBe('sorted')
  })

  it('moves a post with its other versions together', () => {
    const rows = [
      row('solo', { views: 500 }),
      row('lead', { views: 100, campaignId: 'c', platform: 'x', at: '2026-11-01T10:00:00Z' }),
      row('version', { views: 9000, campaignId: 'c', platform: 'linkedin', at: '2026-11-01T11:00:00Z' }),
    ]
    const order = ids(rows, { key: 'views', dir: 'asc' })
    expect(order.indexOf('version')).toBe(order.indexOf('lead') + 1)
  })
})
