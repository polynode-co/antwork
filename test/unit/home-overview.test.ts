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

  describe('scheduled posts whose first comment the network will refuse (#3402)', () => {
    const refused = account('ig', {
      platform: 'instagram',
      accountName: 'Bakery IG',
      tokenHealthStatus: 'healthy',
      firstCommentNeedsReconnect: true,
    } as Partial<SocialAccount>)
    const granted = account('ig2', { platform: 'instagram', tokenHealthStatus: 'healthy' } as Partial<SocialAccount>)
    const queued = (id: string, accountId: string, extra: Partial<ScheduledPost> = {}) =>
      post(id, {
        status: 'scheduled',
        accountId,
        platform: 'instagram',
        scheduledFor: new Date(NOW + DAY),
        content: { text: id, mediaUrls: ['https://example.com/a.jpg'] },
        platformMetadata: { [accountId]: { firstComment: 'Link: https://example.com' } },
        ...extra,
      } as Partial<ScheduledPost>)

    it('counts the queued posts with a first comment on that account, and names it', () => {
      const needs = buildNeeds(
        [refused, granted],
        [
          queued('s1', 'ig'),
          queued('s2', 'ig'),
          queued('ok', 'ig2'),
          queued('none', 'ig', { platformMetadata: {} } as Partial<ScheduledPost>),
          queued('story', 'ig', { platformMetadata: { ig: { firstComment: 'Hi', publishType: 'story' } } } as Partial<ScheduledPost>),
          queued('draft', 'ig', { status: 'draft' }),
          queued('gone', 'ig', { deletedAt: new Date(NOW) }),
        ],
        NOW,
        { emptyWeek: false }
      )
      expect(needs.map(n => n.kind)).toEqual(['firstCommentSkipped'])
      expect(needs[0]).toMatchObject({ count: 2, names: ['Bakery IG'] })
    })

    it('says nothing on Free, nor for an account that needs reconnecting anyway', () => {
      expect(buildNeeds([refused], [queued('s1', 'ig')], NOW, { emptyWeek: false, firstCommentLocked: true })).toEqual([])
      const broken = { ...refused, tokenHealthStatus: 'needs_reconnection' } as SocialAccount
      expect(buildNeeds([broken], [queued('s1', 'ig')], NOW, { emptyWeek: false }).map(n => n.kind)).toEqual(['willFail'])
    })
  })

  describe('scheduled X posts over 280 on an account X holds to 280 (#3492)', () => {
    const LONG = 'word '.repeat(80).trim()
    const held = account('x1', {
      platform: 'x',
      accountName: 'Acme X',
      tokenHealthStatus: 'healthy',
      xSubscriptionType: 'Premium',
      xLongPostRefusedAt: new Date(NOW - DAY).toISOString(),
    } as Partial<SocialAccount>)
    const queued = (id: string, text: string, extra: Partial<ScheduledPost> = {}) =>
      post(id, { status: 'scheduled', accountId: 'x1', platform: 'x', scheduledFor: new Date(NOW + DAY), content: { text }, ...extra })

    it('counts them as "Will fail" right under failed posts, and opens the one post', () => {
      const one = buildNeeds([held], [post('f', { status: 'failed' }), queued('l1', LONG), queued('s', 'Fits.')], NOW, { emptyWeek: false })
      expect(one.map(n => n.kind)).toEqual(['failed', 'xTooLong'])
      expect(one[1]).toMatchObject({ count: 1, names: ['Acme X'], path: '/compose?postId=l1' })

      const two = buildNeeds([held], [queued('l1', LONG), queued('l2', LONG)], NOW, { emptyWeek: false })
      expect(two[0]).toMatchObject({ kind: 'xTooLong', count: 2 })
      expect(two[0].path).toBeUndefined()
    })

    it('says nothing for a subscriber X has not refused, nor a draft', () => {
      const free = { ...held, xLongPostRefusedAt: undefined } as SocialAccount
      expect(buildNeeds([free], [queued('l1', LONG)], NOW, { emptyWeek: false })).toEqual([])
      expect(buildNeeds([held], [queued('d', LONG, { status: 'draft' })], NOW, { emptyWeek: false }).map(n => n.kind)).not.toContain('xTooLong')
    })
  })

  describe('scheduled posts on an account that needs reconnecting (#3274)', () => {
    const broken = account('li', { accountName: 'Pizza LinkedIn', tokenHealthStatus: 'needs_reconnection' } as Partial<SocialAccount>)
    const expired = account('ig', { accountName: 'Pizza IG', tokenHealthStatus: 'expired' } as Partial<SocialAccount>)
    const healthy = account('x', { tokenHealthStatus: 'healthy' } as Partial<SocialAccount>)
    const at = (id: string, accountId: string, extra: Partial<ScheduledPost> = {}) =>
      post(id, { status: 'scheduled', accountId, scheduledFor: new Date(NOW + DAY), ...extra })

    it('counts them in "Will fail", right under failed posts, and names their account once', () => {
      const needs = buildNeeds(
        [broken, expired, healthy],
        [
          post('f', { status: 'failed' }),
          at('s1', 'li'),
          at('s2', 'li'),
          at('s3', 'x'),
          at('gone', 'li', { deletedAt: new Date(NOW) }),
          post('d', { status: 'draft', accountId: 'li' }),
        ],
        NOW,
        { emptyWeek: false }
      )
      expect(needs.map(n => n.kind)).toEqual(['failed', 'willFail', 'reconnect'])
      expect(needs[1]).toMatchObject({ count: 2, names: ['Pizza LinkedIn'] })
      // The LinkedIn account is in "Will fail"; "can't publish" keeps the other.
      expect(needs[2]).toMatchObject({ count: 1, names: ['Pizza IG'] })
    })

    it('leaves "Will fail" out when nothing is scheduled on a broken account', () => {
      const needs = buildNeeds([broken, healthy], [at('s3', 'x')], NOW, { emptyWeek: false })
      expect(needs.map(n => n.kind)).toEqual(['reconnect'])
    })
  })

  it('puts a ChatGPT routine that will not run right under failed posts, opening its setup when it is the only one', () => {
    const healthy = [account('a', { tokenHealthStatus: 'healthy' } as Partial<SocialAccount>)]
    const posts = [post('f', { status: 'failed' }), post('s', { status: 'scheduled', scheduledFor: new Date(NOW + DAY) })]
    const one = buildNeeds(healthy, posts, NOW, { routineWarnings: [{ id: 'r1', name: 'Daily X post' }] })
    expect(one.map(n => n.kind)).toEqual(['failed', 'routineNotListening'])
    expect(one[1]).toMatchObject({ count: 1, names: ['Daily X post'], path: '/routines/r1?setup=1' })

    const two = buildNeeds(healthy, posts, NOW, { routineWarnings: [{ id: 'r1', name: 'A' }, { id: 'r2', name: 'B' }] })
    expect(two[1]).toMatchObject({ kind: 'routineNotListening', count: 2, names: ['A', 'B'] })
    expect(two[1].path).toBeUndefined()

    expect(buildNeeds(healthy, posts, NOW, { routineWarnings: [] }).map(n => n.kind)).toEqual(['failed'])
  })

  describe('drafts that cannot publish without media', () => {
    const healthy = [account('a', { tokenHealthStatus: 'healthy' } as Partial<SocialAccount>)]
    const queued = post('s', { status: 'scheduled', scheduledFor: new Date(NOW + 2 * DAY) })

    it('names the platforms of caption-only TikTok, YouTube, Instagram and Pinterest drafts', () => {
      const needs = buildNeeds(
        healthy,
        [
          queued,
          post('t1', { platform: 'tiktok' }),
          post('t2', { platform: 'tiktok' }),
          post('y', { platform: 'youtube' }),
          post('l', { platform: 'linkedin' }),
        ],
        NOW
      )
      const item = needs.find(n => n.kind === 'needsMedia')
      expect(item?.count).toBe(3)
      expect(item?.names).toEqual(['TikTok', 'YouTube'])
      // Several posts: the action is the posts list, not one composer.
      expect(item?.path).toBeUndefined()
    })

    it('opens the one post with its media picker when there is only one', () => {
      const needs = buildNeeds(healthy, [queued, post('t1', { platform: 'tiktok' })], NOW)
      expect(needs.find(n => n.kind === 'needsMedia')?.path).toBe('/compose?postId=t1&focus=media')
    })

    it('leaves out drafts that have media, and posts that are not drafts', () => {
      const needs = buildNeeds(
        healthy,
        [
          queued,
          post('t1', { platform: 'tiktok', content: { text: 't1', mediaUrls: ['https://x/v.mp4'] } }),
          post('t2', { platform: 'tiktok', status: 'failed' }),
          post('t3', { platform: 'tiktok', deletedAt: new Date(NOW) }),
        ],
        NOW
      )
      expect(needs.map(n => n.kind)).toEqual(['failed'])
    })

    it('counts an old caption-only draft once, as missing media rather than stale', () => {
      const needs = buildNeeds(
        healthy,
        [queued, post('t1', { platform: 'tiktok', createdAt: new Date(NOW - 10 * DAY) })],
        NOW
      )
      expect(needs.map(n => n.kind)).toEqual(['needsMedia'])
    })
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

  it('puts setup first, then failures', () => {
    const needs = buildNeeds([], [post('f', { status: 'failed' })], NOW, { aiSettled: false })
    expect(needs.map(n => n.kind)).toEqual(['connectAccount', 'connectAi', 'failed'])
  })

  it('counts any old draft as stale, whatever campaign it belongs to', () => {
    const needs = buildNeeds(
      [account('a')],
      [
        post('m1', { status: 'draft', campaignId: 'manager-2026-09-01', createdAt: new Date(NOW - 30 * DAY) }),
        post('old', { status: 'draft', createdAt: new Date(NOW - 10 * DAY) }),
        post('fresh', { status: 'draft' }),
      ],
      NOW,
      { emptyWeek: false }
    )
    expect(needs.find(n => n.kind === 'staleDrafts')?.count).toBe(2)
  })

  it('leaves the empty week to the caller when asked', () => {
    expect(buildNeeds([account('a')], [], NOW, { emptyWeek: false })).toEqual([])
    expect(buildNeeds([account('a')], [], NOW).map(n => n.kind)).toEqual(['emptyWeek'])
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
