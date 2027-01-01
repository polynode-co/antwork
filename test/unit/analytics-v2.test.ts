import { measured, awaitingPermission, unsupported, type MetricCell } from '@/lib/metrics/metric-model'
import type { PerformanceAccount, PerformanceRow } from '@/lib/metrics/performance'
import type { AccountSeries } from '@/lib/metrics/account-series'
import type { FollowerAccountSeries } from '@/lib/metrics/follower-series'
import { assemblePerformance } from '@/lib/metrics/performance-core'
import { derivePostFormat, firstImageUrl, firstVideoUrl } from '@/lib/metrics/post-format'
import type { ScheduledPost, SocialAccount } from '@/types/database'
import {
  bucketPair,
  granularityFor,
  percentChange,
  postsPerBucket,
  sparkBuckets,
  sparkRanges,
  sumSeries,
} from '@/lib/metrics/analytics-buckets'
import {
  accountStatus,
  bestPosts,
  buildSummary,
  fieldBasis,
  formatFinding,
  notMeasured,
  outcomeTiles,
  SHOWN_TILES,
  whyVsOwnAverage,
} from '@/lib/metrics/analytics-overview'

/**
 * The analytics page's view model. Every sentence, tag and chip it shows is
 * derived here from the numbers beside it, so these pin what may be said.
 */

const cells = (values: Partial<Record<string, MetricCell>>) => values as PerformanceRow['metrics']

let seq = 0
const row = (over: Partial<PerformanceRow> = {}): PerformanceRow => ({
  postId: `p${++seq}`,
  platform: 'instagram',
  text: 'post',
  publishedAt: '2026-10-01T10:00:00.000Z',
  accountId: 'ig',
  metrics: cells({}),
  engagement: null,
  rate: null,
  degraded: [],
  ...over,
})

const pair = (current: (number | null)[], previous: (number | null)[] = current.map(() => null)) => ({ current, previous })

const series = (over: Partial<AccountSeries>): AccountSeries => ({
  accountId: 'a',
  platform: 'linkedin',
  followers: null,
  followerGains: pair([null, null]),
  metrics: {},
  exact: null,
  ...over,
})

/* ------------------------------------------------------------------------ */

describe('format derivation', () => {
  it('reads the format off the media list', () => {
    expect(derivePostFormat('linkedin', [])).toBe('text')
    expect(derivePostFormat('linkedin', undefined)).toBe('text')
    expect(derivePostFormat('instagram', ['https://x/a.jpg'])).toBe('image')
    expect(derivePostFormat('instagram', ['https://x/a.jpg', 'https://x/b.jpg'])).toBe('carousel')
    expect(
      derivePostFormat('instagram', ['https://firebasestorage.googleapis.com/v0/b/x/o/ws%2Fclip.mp4?alt=media']),
    ).toBe('video')
  })

  it('treats YouTube as video whatever the URL says', () => {
    expect(derivePostFormat('youtube', [])).toBe('video')
    expect(derivePostFormat('youtube', ['https://x/a.jpg'])).toBe('video')
  })

  it('reads a TikTok post as one photo, several photos or a video', () => {
    expect(derivePostFormat('tiktok', ['https://x/a.jpg'])).toBe('image')
    expect(derivePostFormat('tiktok', ['https://x/a.jpg', 'https://x/b.webp'])).toBe('carousel')
    expect(derivePostFormat('tiktok', ['https://x/a.jpg', 'https://signed/abc'])).toBe('carousel')
    expect(derivePostFormat('tiktok', ['https://firebasestorage.googleapis.com/v0/b/x/o/ws%2Fclip.mp4?alt=media'])).toBe('video')
  })

  it('reads a TikTok URL that shows no kind as video, unless the publish id is a photo post', () => {
    const signed = ['https://signed/abc']
    expect(derivePostFormat('tiktok', signed)).toBe('video')
    expect(derivePostFormat('tiktok', [])).toBe('video')
    expect(derivePostFormat('tiktok', signed, { status: 'success', postId: '7611', publishId: 'v_pub_file~v2-1.1' })).toBe('video')
    // `publishId` stays once `postId` is the public id; until then `postId` may be the only copy.
    expect(derivePostFormat('tiktok', signed, { status: 'success', postId: '7611', publishId: 'p_pub_url~v2.1' })).toBe('image')
    expect(derivePostFormat('tiktok', [...signed, 'https://signed/def'], { status: 'success', postId: 'p_pub_url~v2.1' })).toBe('carousel')
  })

  it('gives a TikTok photo post its thumbnail, in the report rows too', () => {
    const photo = { status: 'success', postId: '7611', publishId: 'p_pub_url~v2.1' }
    expect(firstImageUrl(['https://signed/abc'], photo)).toBe('https://signed/abc')
    expect(firstImageUrl(['https://signed/abc'])).toBeUndefined()

    const doc = (id: string, mediaUrls: string[], tiktok: unknown) =>
      ({ id, accountId: 'tt', platform: 'tiktok', status: 'published', publishedAt: '2026-12-10T10:00:00.000Z', content: { text: 'x', mediaUrls }, platformStatus: { tiktok } }) as unknown as ScheduledPost
    const { rows } = assemblePerformance(
      [doc('photo', ['https://signed/abc'], photo), doc('clip', ['https://x/a.mp4'], { status: 'success', publishId: 'v_pub_file~1' })],
      [{ id: 'tt', platform: 'tiktok' }] as unknown as SocialAccount[],
      { from: new Date(0), to: new Date(8.64e15) },
    )
    expect(rows.find((r) => r.postId === 'photo')).toMatchObject({ format: 'image', imageUrl: 'https://signed/abc', videoUrl: undefined })
    expect(rows.find((r) => r.postId === 'clip')).toMatchObject({ format: 'video', imageUrl: undefined, videoUrl: 'https://x/a.mp4' })
  })

  it('ignores blank entries', () => {
    expect(derivePostFormat('x', ['', '  '])).toBe('text')
  })

  it('offers a thumbnail only for an image', () => {
    expect(firstImageUrl(['https://x/a.png'])).toBe('https://x/a.png')
    expect(firstImageUrl(['https://x/a.mov'])).toBeUndefined()
    expect(firstVideoUrl(['https://x/a.mov'])).toBe('https://x/a.mov')
    expect(firstVideoUrl(['https://x/a.png'])).toBeUndefined()
  })
})

describe('the "why" tag, against the account\'s own average', () => {
  const rows = [10, 12, 8, 34].map((v) => row({ metrics: cells({ saves: measured(v) }) }))

  it('states a multiple when the post clears 1.5× its average', () => {
    const why = whyVsOwnAverage(rows[3], rows, 'saves')
    expect(why?.kind).toBe('multiple')
    // average = 16, 34 / 16 = 2.125
    expect(why && why.kind === 'multiple' && why.multiple).toBeCloseTo(2.125)
  })

  it('falls back to "most" below the bar or without enough posts', () => {
    expect(whyVsOwnAverage(rows[1], rows, 'saves')).toEqual({ kind: 'most', metric: 'saves' })
    expect(whyVsOwnAverage(rows[3], [rows[3]], 'saves')).toEqual({ kind: 'most', metric: 'saves' })
  })

  it('says nothing about a post whose metric was not measured', () => {
    expect(whyVsOwnAverage(row(), rows, 'saves')).toBeNull()
  })

  it('never compares one account with another', () => {
    const ig = [5, 5, 30].map((v) => row({ accountId: 'ig', metrics: cells({ saves: measured(v) }) }))
    const li = [100, 100, 120].map((v) =>
      row({ platform: 'linkedin', accountId: 'li', engagement: v, metrics: cells({}) }),
    )
    const picked = bestPosts([...ig, ...li], [
      { id: 'ig', platform: 'instagram' },
      { id: 'li', platform: 'linkedin' },
    ])
    // The Instagram post is 2.25× its own average; the LinkedIn one only 1.1×,
    // even though its raw number is four times larger.
    expect(picked[0].row.accountId).toBe('ig')
    expect(picked[0].why).toMatchObject({ kind: 'multiple', metric: 'saves' })
    expect(picked[1].row.accountId).toBe('li')
    expect(picked[1].why).toEqual({ kind: 'most', metric: 'engagement' })
  })
})

describe('summary sentence', () => {
  it('is thin when nothing cleared a floor', () => {
    expect(buildSummary({ followers: null, visits: 0, format: null })).toMatchObject({ thin: true, highlight: null })
    // No change in followers is not news either.
    expect(buildSummary({ followers: 0, visits: null, format: null }).thin).toBe(true)
  })

  it('carries followers, visits and the winning format', () => {
    const rows = [
      ...[40, 42].map((v) => row({ format: 'carousel', metrics: cells({ saves: measured(v) }) })),
      ...[12, 14].map((v) => row({ format: 'image', metrics: cells({ saves: measured(v) }) })),
    ]
    const format = formatFinding(rows, 'instagram', 'saves')
    expect(format).toMatchObject({ format: 'carousel', posts: 2 })
    expect(format?.multiple).toBeCloseTo(41 / 13)
    expect(buildSummary({ followers: 48, visits: 312, format })).toEqual({
      followers: 48,
      visits: 312,
      highlight: { kind: 'format', platform: 'instagram', format: 'carousel', metric: 'saves', multiple: format!.multiple },
      thin: false,
    })
  })

  it('keeps a loss as a negative, for "you lost"', () => {
    expect(buildSummary({ followers: -3, visits: null, format: null }).followers).toBe(-3)
  })

  it('needs two posts on each side before naming a format', () => {
    const rows = [
      row({ format: 'carousel', metrics: cells({ saves: measured(90) }) }),
      ...[10, 12].map((v) => row({ format: 'image', metrics: cells({ saves: measured(v) }) })),
    ]
    expect(formatFinding(rows, 'instagram', 'saves')).toBeNull()
  })

  it('mentions a key-metric trend only when it moved at least 20%', () => {
    expect(
      buildSummary({ followers: null, visits: null, format: null, trend: { metric: 'saves', current: 110, previous: 100 } })
        .highlight,
    ).toBeNull()
    expect(
      buildSummary({ followers: null, visits: null, format: null, trend: { metric: 'saves', current: 196, previous: 100 } })
        .highlight,
    ).toEqual({ kind: 'trend', metric: 'saves', change: 0.96 })
  })
})

describe('status chip', () => {
  const account: Pick<PerformanceAccount, 'isActive' | 'needsReconnect' | 'platform'> = {
    isActive: true,
    needsReconnect: false,
    platform: 'instagram',
  }
  const followers = (over: Partial<FollowerAccountSeries>): FollowerAccountSeries => ({
    accountId: 'a',
    platform: 'instagram',
    accountName: '',
    accountHandle: '',
    state: 'measured',
    current: 10,
    currentDate: null,
    start: null,
    startDate: null,
    change: null,
    collectingSince: null,
    approximate: false,
    points: [],
    ...over,
  })

  it('is live when every cell is measured', () => {
    expect(accountStatus(account, [row({ metrics: cells({ likes: measured(1) }) })], followers({}))).toBe('live')
  })

  it('names a pending permission from awaiting cells', () => {
    expect(accountStatus(account, [row({ metrics: cells({ impressions: awaitingPermission() }) })], followers({}))).toBe(
      'review',
    )
  })

  it('puts a reconnect before anything the reader can only wait out', () => {
    const rows = [row({ metrics: cells({ impressions: awaitingPermission() }) })]
    expect(accountStatus({ ...account, needsReconnect: true }, rows, followers({}))).toBe('reconnect')
    expect(accountStatus(account, rows, followers({ state: 'unavailable', reason: 'token_expired' } as never))).toBe(
      'reconnect',
    )
  })

  it('flags a TikTok token without the video scope', () => {
    const rows = [row({ platform: 'tiktok', metrics: cells({ likes: unsupported('requires_elevated_scope') }) })]
    expect(accountStatus({ ...account, platform: 'tiktok' }, rows, null)).toBe('scope')
  })

  it('is collecting, not waiting on access, before a YouTube post is first read', () => {
    // Before the first read watch time reads as its capability,
    // requires_elevated_scope, which said "Waiting on YouTube access" for a
    // channel connected an hour earlier (2026-11-09).
    const unread = row({
      platform: 'youtube',
      metrics: cells({ likes: { value: null, state: 'never_fetched' }, watchTimeSeconds: unsupported('requires_elevated_scope') }),
    })
    const youtube = { ...account, platform: 'youtube' }
    expect(accountStatus(youtube, [unread], followers({ state: 'not_collected', current: null }))).toBe('collecting')
    const read = row({
      platform: 'youtube',
      metrics: cells({ likes: measured(2), watchTimeSeconds: unsupported('requires_elevated_scope') }),
    })
    expect(accountStatus(youtube, [read], null)).toBe('scope')
  })

  it('says when a platform does not share followers', () => {
    expect(
      accountStatus(
        { ...account, platform: 'linkedin' },
        [row({ platform: 'linkedin', metrics: cells({ likes: measured(1) }) })],
        followers({ state: 'unavailable', reason: 'requires_scope', current: null } as never),
      ),
    ).toBe('followersUnsupported')
  })

  it('is collecting for a new account and disconnected for an inactive one', () => {
    expect(accountStatus(account, [], followers({ state: 'not_collected', current: null }))).toBe('collecting')
    expect(accountStatus({ ...account, isActive: false }, [], null)).toBe('disconnected')
  })
})

describe('not measured yet', () => {
  it('lists each gap once, from real states', () => {
    const gaps = notMeasured(
      [
        { id: 'ig', platform: 'instagram', isActive: true, needsReconnect: false },
        { id: 'tt', platform: 'tiktok', isActive: true, needsReconnect: false },
        { id: 'li', platform: 'linkedin', isActive: true, needsReconnect: false },
        { id: 'x', platform: 'x', isActive: true, needsReconnect: true },
      ],
      [
        row({ accountId: 'ig', metrics: cells({ impressions: awaitingPermission(), saves: awaitingPermission() }) }),
        row({ accountId: 'ig', metrics: cells({ impressions: awaitingPermission() }) }),
        row({ accountId: 'tt', platform: 'tiktok', metrics: cells({ likes: unsupported('requires_elevated_scope') }) }),
      ],
      new Map([['li', { state: 'unavailable', reason: 'requires_scope' } as unknown as FollowerAccountSeries]]),
    )
    expect(gaps.map((g) => [g.kind, g.accountId])).toEqual([
      ['metaReview', 'ig'],
      ['tiktokScope', 'tt'],
      ['followersUnsupported', 'li'],
      ['reconnect', 'x'],
    ])
    expect(gaps[0].fields).toEqual(['impressions', 'saves'])
  })

  it('asks a Facebook Page connected before the insights permission was requested to reconnect', () => {
    const gaps = notMeasured(
      [
        { id: 'old', platform: 'facebook', isActive: true, needsReconnect: false, connectedAt: '2026-10-01T00:00:00.000Z' },
        { id: 'new', platform: 'facebook', isActive: true, needsReconnect: false, connectedAt: '2026-10-22T09:00:00.000Z' },
      ],
      [],
      new Map(),
    )
    expect(gaps.map((g) => [g.kind, g.accountId])).toEqual([['facebookInsights', 'old']])
  })
})

describe('bucketing', () => {
  const days = Array.from({ length: 10 }, (_, i) => `2026-10-${String(i + 1).padStart(2, '0')}`)

  it('sums what was observed and keeps an all-null bucket null', () => {
    expect(sumSeries([null, null])).toBeNull()
    expect(sumSeries([null, 0, 3])).toBe(3)
  })

  it('weekly buckets count back from the last day, beside the previous window', () => {
    const current = [1, 1, 1, 2, 2, 2, 2, 2, 2, 2]
    const previous = [null, null, null, 1, 1, null, 1, 1, 1, 1]
    const buckets = bucketPair(days, current, previous, 'week')
    expect(buckets).toEqual([
      { start: '2026-10-01', end: '2026-10-03', value: 3, previous: null, partial: true },
      { start: '2026-10-04', end: '2026-10-10', value: 14, previous: 6, partial: false },
    ])
  })

  it('daily buckets are the days themselves', () => {
    const buckets = bucketPair(days.slice(0, 3), [1, null, 3], [null, 2, null], 'day')
    expect(buckets.map((b) => [b.value, b.previous, b.partial])).toEqual([
      [1, null, false],
      [null, 2, false],
      [3, null, false],
    ])
  })

  it('counts posts into the bucket their publish day falls in', () => {
    const buckets = bucketPair(days, days.map(() => 1), days.map(() => null), 'week')
    expect(postsPerBucket(buckets, ['2026-10-02', '2026-10-09', '2026-10-10'])).toEqual([1, 2])
  })

  it('chooses daily bars up to a fortnight', () => {
    expect(granularityFor(7)).toBe('day')
    expect(granularityFor(14)).toBe('day')
    expect(granularityFor(30)).toBe('week')
  })

  it('sparkbars split the window evenly into 14, or one per day when shorter', () => {
    const thirty = Array.from({ length: 30 }, () => 1)
    const bars = sparkBuckets(thirty)
    expect(bars).toHaveLength(14)
    expect(bars.reduce((a, b) => (a ?? 0) + (b ?? 0), 0)).toBe(30)
    expect(sparkBuckets([1, null, 2])).toEqual([1, null, 2])
    expect(sparkBuckets([])).toEqual([])
  })

  it('names the days under each sparkbar, split exactly as the bars are', () => {
    const days = Array.from({ length: 30 }, (_, i) => `2026-10-${String(i + 1).padStart(2, '0')}`)
    const ranges = sparkRanges(days)
    expect(ranges).toHaveLength(14)
    expect(ranges[0]).toEqual({ start: '2026-10-01', end: '2026-10-02' })
    expect(ranges[13].end).toBe('2026-10-30')
    // Contiguous: every day lands in exactly one bar.
    for (let i = 1; i < ranges.length; i++) {
      expect(days.indexOf(ranges[i].start)).toBe(days.indexOf(ranges[i - 1].end) + 1)
    }
    expect(sparkRanges(['2026-10-01', '2026-10-02'])).toEqual([
      { start: '2026-10-01', end: '2026-10-01' },
      { start: '2026-10-02', end: '2026-10-02' },
    ])
  })

  it('has no percentage without a positive baseline', () => {
    expect(percentChange(10, 0)).toBeNull()
    expect(percentChange(10, null)).toBeNull()
    expect(percentChange(15, 10)).toBeCloseTo(0.5)
  })
})

describe('outcome tiles', () => {
  const length = { current: 2, previous: 2 }

  it('adds followers, link clicks, saves and shares across networks', () => {
    const tiles = outcomeTiles(
      [
        series({
          accountId: 'ig',
          platform: 'instagram',
          followerGains: pair([3, 2], [1, 1]),
          metrics: { saves: pair([4, null]), shares: pair([1, 1]) },
        }),
        series({ accountId: 'x', platform: 'x', followerGains: pair([1, null]), metrics: { linkClicks: pair([5, 5], [5, null]) } }),
      ],
      length,
    )
    const byKey = Object.fromEntries(tiles.map((t) => [t.key, t]))
    expect(byKey.followers).toMatchObject({ value: 6, previous: 2, change: 2, networks: ['instagram', 'x'] })
    expect(byKey.visits).toMatchObject({ value: 10, previous: 5, change: 1, networks: ['x'] })
    expect(byKey.savesShares).toMatchObject({ value: 6, networks: ['instagram'] })
  })

  it('never adds reach across bases: counts the largest and names the rest', () => {
    const tiles = outcomeTiles(
      [
        series({ accountId: 'li', platform: 'linkedin', metrics: { impressions: pair([500, 500]) } }),
        series({ accountId: 'x', platform: 'x', metrics: { impressions: pair([100, 100]) } }),
        series({ accountId: 'tt', platform: 'tiktok', metrics: { impressions: pair([300, 300]) } }),
      ],
      length,
    )
    const reach = tiles.find((t) => t.key === 'reach')!
    // LinkedIn + X impressions (1,200) outweigh TikTok views (600); the views
    // are named, not added.
    expect(reach).toMatchObject({ value: 1200, basis: 'impressions', networks: ['linkedin', 'x'], excluded: ['tiktok'] })
  })

  it('keeps each account it added up, for the by-account list', () => {
    const tiles = outcomeTiles(
      [
        series({ accountId: 'li', platform: 'linkedin', metrics: { likes: pair([2, 3]) } }),
        series({ accountId: 'x', platform: 'x', metrics: { shares: pair([4, 0]) } }),
      ],
      length,
    )
    const engagement = tiles.find((t) => t.key === 'engagement')!
    expect(engagement.parts.map((p) => p.accountId)).toEqual(['li', 'x'])
    expect(engagement.parts[0].pair.current).toEqual([2, 3])
  });

  it('adds likes, comments and shares into one engagement tile', () => {
    const tiles = outcomeTiles(
      [
        series({ accountId: 'li', platform: 'linkedin', metrics: { likes: pair([2, 3]), comments: pair([1, null]) } }),
        series({ accountId: 'x', platform: 'x', metrics: { shares: pair([4, 0]) } }),
        series({ accountId: 'ig', platform: 'instagram', metrics: { saves: pair([9, 9]) } }),
      ],
      length,
    )
    expect(tiles.find((t) => t.key === 'engagement')).toMatchObject({ value: 10, networks: ['linkedin', 'x'] })
  });

  it('draws followers, reach, engagement, then saves and shares; link clicks stay computed', () => {
    const tiles = outcomeTiles([series({})], length)
    expect(SHOWN_TILES).toEqual(['followers', 'reach', 'engagement', 'savesShares'])
    expect(tiles.map((t) => t.key)).toEqual(expect.arrayContaining([...SHOWN_TILES, 'visits']))
  });

  it('is a dash, not zero, when nothing was measured', () => {
    const tiles = outcomeTiles([series({})], length)
    expect(tiles.every((t) => t.value === null && t.change === null)).toBe(true)
  })
})

describe('fieldBasis', () => {
  it("names a Facebook Page's daily views as views, not a second reach", () => {
    // Page posts have reach only; `impressions` on a Facebook account is the
    // Page's own `page_media_view`. It read "Reach" twice (2026-10-23).
    expect(fieldBasis('facebook', 'impressions', undefined)).toBe('views')
    expect(fieldBasis('facebook', 'reach', undefined)).toBe('reach')
  })

  it('leaves platforms whose posts report impressions as they were', () => {
    expect(fieldBasis('instagram', 'impressions', undefined)).toBe('views')
    expect(fieldBasis('x', 'impressions', undefined)).toBe('impressions')
  })
})
