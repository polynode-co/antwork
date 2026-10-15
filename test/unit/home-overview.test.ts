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

  it('asks for an account, not about an empty week, before any account is connected', () => {
    expect(buildNeeds([], [], NOW).map(n => n.kind)).toEqual(['connectAccount'])
  })

  it('ignores soft-deleted failures', () => {
    const needs = buildNeeds([account('a')], [post('f', { status: 'failed', deletedAt: new Date(NOW) })], NOW, { emptyWeek: false })
    expect(needs).toEqual([])
  })

  it('asks for an AI only once the poll says none is connected', () => {
    const a = [account('a')]
    expect(buildNeeds(a, [], NOW, { emptyWeek: false }).map(n => n.kind)).toEqual([])
    expect(buildNeeds(a, [], NOW, { emptyWeek: false, aiSettled: true }).map(n => n.kind)).toEqual([])
    expect(buildNeeds(a, [], NOW, { emptyWeek: false, aiSettled: false }).map(n => n.kind)).toEqual(['connectAi'])
  })

  it('puts setup first, then failures, broken accounts, then manager drafts', () => {
    const needs = buildNeeds(
      [],
      [post('f', { status: 'failed' }), post('m', { status: 'draft', campaignId: 'manager-2026-10-09' })],
      NOW,
      { aiSettled: false }
    )
    expect(needs.map(n => n.kind)).toEqual(['connectAccount', 'connectAi', 'failed', 'managerDrafts'])
  })

  it('counts manager drafts apart from stale drafts, and never as stale', () => {
    const needs = buildNeeds(
      [account('a')],
      [
        post('m1', { status: 'draft', campaignId: 'manager-2026-09-01', createdAt: new Date(NOW - 30 * DAY) }),
        post('m2', { status: 'draft', campaignId: 'manager-2026-10-09' }),
        post('old', { status: 'draft', createdAt: new Date(NOW - 10 * DAY) }),
        post('done', { status: 'scheduled', campaignId: 'manager-2026-10-09', scheduledFor: new Date(NOW + DAY) }),
      ],
      NOW,
      { emptyWeek: false }
    )
    expect(needs.find(n => n.kind === 'managerDrafts')?.count).toBe(2)
    expect(needs.find(n => n.kind === 'staleDrafts')?.count).toBe(1)
  })

  it('leaves the empty week to the caller when asked', () => {
    expect(buildNeeds([account('a')], [], NOW, { emptyWeek: false })).toEqual([])
    expect(buildNeeds([account('a')], [], NOW).map(n => n.kind)).toEqual(['emptyWeek'])
  })

  it('hands over the manager prompt on a reminder day, next to the manager drafts', () => {
    const needs = buildNeeds([account('a')], [], NOW, { emptyWeek: false, managerRun: { emptyDays: 4, client: 'Codex' } })
    expect(needs).toEqual([{ kind: 'managerRun', count: 4, names: ['Codex'], days: null }])
  })

  it('asks for a first post, naming the account, only when the caller says so', () => {
    const needs = buildNeeds([account('a')], [], NOW, { aiSettled: true, emptyWeek: false, firstPost: 'Acme' })
    expect(needs).toEqual([{ kind: 'firstPost', count: 0, names: ['Acme'], days: null }])
    expect(buildNeeds([account('a')], [], NOW, { aiSettled: true, emptyWeek: false, firstPost: null })).toEqual([])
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
