import { accountRows, buildNeeds, upcomingPosts } from '@/lib/home/overview'
import type { ScheduledPost, SocialAccount } from '@/types/database'

const NOW = new Date('2026-10-09T08:00:00Z').getTime()
const DAY = 86_400_000

const account = (id: string, extra: Partial<SocialAccount> = {}): SocialAccount =>
  ({ id, platform: 'linkedin', accountName: id, accountHandle: id, isActive: true, ...extra }) as SocialAccount

const post = (id: string, extra: Partial<ScheduledPost>): ScheduledPost =>
  ({ id, content: { text: id }, status: 'draft', scheduledFor: new Date(NOW), createdAt: new Date(NOW), ...extra }) as ScheduledPost

describe('buildNeeds', () => {
  it('ranks failed posts, broken accounts, expiring accounts, empty week, stale drafts', () => {
    const needs = buildNeeds(
      [
        account('a', { tokenHealthStatus: 'expiring_soon', expiresAt: new Date(NOW + 21 * DAY) } as Partial<SocialAccount>),
        account('b', { tokenHealthStatus: 'needs_reconnection' } as Partial<SocialAccount>),
      ],
      [
        post('f', { status: 'failed' }),
        post('d', { status: 'draft', createdAt: new Date(NOW - 10 * DAY) }),
      ],
      NOW
    )
    expect(needs.map(n => n.kind)).toEqual(['failed', 'reconnect', 'expiring', 'emptyWeek', 'staleDrafts'])
    expect(needs.find(n => n.kind === 'expiring')?.days).toBe(21)
    expect(needs.find(n => n.kind === 'staleDrafts')?.days).toBe(10)
  })

  it('is empty for a healthy, queued workspace', () => {
    const needs = buildNeeds(
      [account('a', { tokenHealthStatus: 'healthy' } as Partial<SocialAccount>)],
      [post('s', { status: 'scheduled', scheduledFor: new Date(NOW + 2 * DAY) }), post('d', { status: 'draft' })],
      NOW
    )
    expect(needs).toEqual([])
  })

  it('does not nag about an empty week before any account is connected', () => {
    expect(buildNeeds([], [], NOW)).toEqual([])
  })

  it('ignores soft-deleted failures', () => {
    const needs = buildNeeds([], [post('f', { status: 'failed', deletedAt: new Date(NOW) })], NOW)
    expect(needs).toEqual([])
  })
})

describe('upcomingPosts', () => {
  it('returns future scheduled posts, soonest first', () => {
    const list = upcomingPosts(
      [
        post('late', { status: 'scheduled', scheduledFor: new Date(NOW + 3 * DAY) }),
        post('past', { status: 'scheduled', scheduledFor: new Date(NOW - DAY) }),
        post('soon', { status: 'scheduled', scheduledFor: new Date(NOW + DAY) }),
        post('draft', { status: 'draft', scheduledFor: new Date(NOW + DAY) }),
      ],
      NOW
    )
    expect(list.map(p => p.id)).toEqual(['soon', 'late'])
  })
})

describe('accountRows', () => {
  it('sums 30-day impressions, finds the last post and ranks the worst first', () => {
    const rows = accountRows(
      [account('quiet'), account('ok'), account('dead', { tokenHealthStatus: 'expired' } as Partial<SocialAccount>)],
      [
        post('p1', {
          status: 'published',
          accountId: 'ok',
          publishedAt: new Date(NOW - 2 * DAY),
          platformMetrics: { linkedin: { metrics: { likes: 0, comments: 0, shares: 0, impressions: 300 }, fetchedAt: new Date(NOW), platformPostId: 'x' } },
        }),
        post('p2', {
          status: 'published',
          accountId: 'ok',
          publishedAt: new Date(NOW - 40 * DAY),
          platformMetrics: { linkedin: { metrics: { likes: 0, comments: 0, shares: 0, impressions: 999 }, fetchedAt: new Date(NOW), platformPostId: 'y' } },
        }),
        post('p3', { status: 'published', accountId: 'quiet', publishedAt: new Date(NOW - 20 * DAY) }),
      ],
      NOW
    )
    expect(rows.map(r => [r.account.id, r.state])).toEqual([
      ['dead', 'cannotPublish'],
      ['quiet', 'quiet'],
      ['ok', 'healthy'],
    ])
    const ok = rows.find(r => r.account.id === 'ok')!
    expect(ok.reach30d).toBe(300)
    expect(ok.lastPublishedAt?.getTime()).toBe(NOW - 2 * DAY)
    expect(rows.find(r => r.account.id === 'quiet')?.days).toBe(20)
  })
})
