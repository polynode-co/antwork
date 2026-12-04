import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ScheduledPost } from '@/types/database'
import { daysUntil } from '@/components/posts/shared/post-groups'
import {
  buildSections,
  failedNeedsYou,
  firstCommentSkipped,
  formatWhen,
  goesOutAt,
  groupPlaces,
  limitSections,
  missingMedia,
  needsReconnect,
  needsYou,
  proposalOf,
  sectionFor,
} from '@/components/posts/shared/post-sections'

// Local constructor, not an ISO string: "today" and "this week" are calendar
// days in the reader's own zone, so the assertions are written in that zone.
const local = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min)

// Wednesday 11 November 2026, 10:00.
const NOW = local(2026, 11, 11, 10)

function post(over: Partial<ScheduledPost> & { id: string }): ScheduledPost {
  return {
    workspaceId: 'ws',
    userId: 'u',
    status: 'scheduled',
    platform: 'linkedin',
    accountId: 'acc',
    scheduledFor: local(2026, 11, 11, 12),
    createdAt: local(2026, 11, 1),
    updatedAt: local(2026, 11, 1),
    content: { text: 't' },
    ...over,
  } as ScheduledPost
}

const published = (id: string, at: Date, over: Partial<ScheduledPost> = {}) =>
  post({
    id,
    status: 'published',
    scheduledFor: at,
    publishedAt: at,
    platformStatus: { linkedin: { status: 'success', postId: 'x' } },
    ...over,
  } as Partial<ScheduledPost> & { id: string })

// A draft whose date is the creation stamp the web app writes: no time chosen.
const stamped = (id: string, over: Partial<ScheduledPost> = {}) =>
  post({ id, status: 'draft', createdAt: local(2026, 11, 1, 9), scheduledFor: local(2026, 11, 1, 9), ...over })

const ids = (sections: ReturnType<typeof buildSections<{ post: ScheduledPost }>>) =>
  sections.map((s) => [s.key, s.entries.map((e) => `${e.version ? '↳' : ''}${e.row.post.id}`)])

describe('daysUntil', () => {
  it('counts calendar days, not elapsed hours', () => {
    const now = local(2026, 5, 10, 23)
    expect(daysUntil(local(2026, 5, 11, 1), now)).toBe(1)
    expect(daysUntil(local(2026, 5, 10, 23), now)).toBe(0)
    expect(daysUntil(local(2026, 5, 8, 23), now)).toBe(-2)
  })
})

describe('sectionFor', () => {
  it('files scheduled posts under today, the rest of this week, or later', () => {
    expect(sectionFor(post({ id: 'a', scheduledFor: local(2026, 11, 11, 23) }), NOW)).toBe('today')
    // Friday and Sunday of this week; Monday is next week.
    expect(sectionFor(post({ id: 'b', scheduledFor: local(2026, 11, 13, 19) }), NOW)).toBe('thisWeek')
    expect(sectionFor(post({ id: 'c', scheduledFor: local(2026, 11, 15, 19) }), NOW)).toBe('thisWeek')
    expect(sectionFor(post({ id: 'd', scheduledFor: local(2026, 11, 16, 9) }), NOW)).toBe('later')
  })

  it('puts a draft with no chosen time (the creation stamp) under No date', () => {
    expect(sectionFor(stamped('d'), NOW)).toBe('noDate')
    expect(goesOutAt(stamped('d'))).toBeNull()
    expect(proposalOf(stamped('d'), NOW)).toBeNull()
    // Within a minute of creation is still the stamp, not a choice.
    const nearStamp = post({ id: 'n', status: 'draft', createdAt: local(2026, 11, 1, 9), scheduledFor: new Date(local(2026, 11, 1, 9).getTime() + 30_000) })
    expect(sectionFor(nearStamp, NOW)).toBe('noDate')
  })

  it('files a draft with a proposed time under its day, as a proposal', () => {
    // Created on 1 Nov, proposing Friday 13 Nov 19:00 and Saturday 19 Dec.
    const fri = post({ id: 'pf', status: 'draft', scheduledFor: local(2026, 11, 13, 19) })
    const dec = post({ id: 'pd', status: 'draft', scheduledFor: local(2026, 12, 19, 9) })
    const today = post({ id: 'pt', status: 'draft', scheduledFor: local(2026, 11, 11, 18) })
    expect(goesOutAt(dec)).toEqual(local(2026, 12, 19, 9))
    expect(sectionFor(fri, NOW)).toBe('thisWeek')
    expect(sectionFor(dec, NOW)).toBe('later')
    expect(sectionFor(today, NOW)).toBe('today')
    expect(proposalOf(dec, NOW)).toBe('proposed')
  })

  it('marks a draft whose proposed time passed, and files it behind you', () => {
    const passed = post({ id: 'pp', status: 'draft', scheduledFor: local(2026, 11, 9, 9) })
    expect(proposalOf(passed, NOW)).toBe('passed')
    expect(goesOutAt(passed)).toEqual(local(2026, 11, 9, 9))
    expect(sectionFor(passed, NOW)).toBe('earlier')
    // Earlier today it has passed but stays under today.
    const thisMorning = post({ id: 'pm', status: 'draft', scheduledFor: local(2026, 11, 11, 8) })
    expect(proposalOf(thisMorning, NOW)).toBe('passed')
    expect(sectionFor(thisMorning, NOW)).toBe('today')
  })

  it('never calls a scheduled or published time a proposal', () => {
    expect(proposalOf(post({ id: 's', scheduledFor: local(2026, 11, 13, 19) }), NOW)).toBeNull()
    expect(proposalOf(published('p', local(2026, 11, 10, 19)), NOW)).toBeNull()
  })

  it('splits published posts at seven days, by publishedAt', () => {
    expect(sectionFor(published('p1', local(2026, 11, 10, 19)), NOW)).toBe('published')
    expect(sectionFor(published('p2', local(2026, 11, 5, 9)), NOW)).toBe('published')
    expect(sectionFor(published('p3', local(2026, 11, 4, 9)), NOW)).toBe('earlier')
  })

  it('does not call a past failure "today"', () => {
    const failed = post({
      id: 'f',
      status: 'failed',
      scheduledFor: local(2026, 11, 2, 9),
      platformStatus: { linkedin: { status: 'failed', errorMessage: 'no', actionableAdvice: '' } },
    } as Partial<ScheduledPost> & { id: string })
    expect(sectionFor(failed, NOW)).toBe('earlier')
  })
})

describe('buildSections', () => {
  it('orders sections, soonest first ahead, most recent first behind', () => {
    const rows = [
      { post: published('old', local(2026, 10, 1)) },
      { post: post({ id: 'fri', scheduledFor: local(2026, 11, 13, 19) }) },
      { post: stamped('draft') },
      { post: post({ id: 'noon', scheduledFor: local(2026, 11, 11, 12) }) },
      { post: post({ id: 'nine', scheduledFor: local(2026, 11, 11, 9, 30) }) },
      { post: published('yday', local(2026, 11, 10, 19)) },
      { post: published('mon', local(2026, 11, 9, 12)) },
      { post: post({ id: 'dec', scheduledFor: local(2026, 12, 1) }) },
      { post: post({ id: 'proposed', status: 'draft', scheduledFor: local(2026, 12, 19, 9) }) },
    ]
    expect(ids(buildSections(rows, NOW))).toEqual([
      ['today', ['nine', 'noon']],
      ['thisWeek', ['fri']],
      ['later', ['dec', 'proposed']],
      ['noDate', ['draft']],
      ['published', ['yday', 'mon']],
      ['earlier', ['old']],
    ])
  })

  it('keeps the versions of one post together, led by the one that goes out first', () => {
    const v = (id: string, at: Date, createdMin: number) =>
      ({ post: post({ id, campaignId: 'c1', scheduledFor: at, createdAt: local(2026, 11, 1, 9, createdMin) }) })
    const rows = [
      v('threads', local(2026, 11, 11, 12, 5), 0),
      { post: post({ id: 'solo', scheduledFor: local(2026, 11, 11, 12, 1) }) },
      v('x', local(2026, 11, 11, 12), 2),
      v('ig', local(2026, 11, 11, 12), 1),
    ]
    // ig and x tie at 12:00; ig was written first. The group sorts at 12:00,
    // ahead of the solo post at 12:01, and keeps its 12:05 version inside it.
    expect(ids(buildSections(rows, NOW))).toEqual([['today', ['ig', '↳x', '↳threads', 'solo']]])
  })

  it('leads a published group by publishedAt', () => {
    const rows = [
      { post: published('late', local(2026, 11, 10, 19, 5), { campaignId: 'c' }) },
      { post: published('early', local(2026, 11, 10, 19), { campaignId: 'c' }) },
    ]
    expect(ids(buildSections(rows, NOW))).toEqual([['published', ['early', '↳late']]])
  })

  it('joins versions that go out within an hour of the first', () => {
    const rows = [
      { post: post({ id: 'a', campaignId: 'c', scheduledFor: local(2026, 11, 13, 12) }) },
      { post: post({ id: 'b', campaignId: 'c', scheduledFor: local(2026, 11, 13, 12) }) },
      { post: post({ id: 'c', campaignId: 'c', scheduledFor: local(2026, 11, 13, 13) }) },
    ]
    const [week] = buildSections(rows, NOW)
    expect(week.entries.map((e) => `${e.version ? '↳' : ''}${e.row.post.id}`)).toEqual(['a', '↳b', '↳c'])
    expect(groupPlaces(week.entries).map((p) => `${p.index}/${p.size}`)).toEqual(['1/3', '2/3', '3/3'])
  })

  it('splits versions more than an hour apart into rows at their own time, in time order', () => {
    const rows = [
      { post: post({ id: 'thu', campaignId: 'c', scheduledFor: local(2026, 11, 12, 12) }) },
      { post: post({ id: 'thu-late', campaignId: 'c', scheduledFor: local(2026, 11, 12, 13, 1) }) },
      { post: post({ id: 'fri', campaignId: 'c', scheduledFor: local(2026, 11, 13, 19) }) },
      { post: post({ id: 'solo', scheduledFor: local(2026, 11, 13, 9) }) },
      { post: post({ id: 'next-week', campaignId: 'c', scheduledFor: local(2026, 11, 20, 18) }) },
    ]
    const sections = buildSections(rows, NOW)
    expect(ids(sections)).toEqual([
      ['thisWeek', ['thu', 'thu-late', 'solo', 'fri']],
      ['later', ['next-week']],
    ])
    // Thursday 12:00 and 13:01 sit next to each other but are not drawn as one post.
    expect(groupPlaces(sections[0].entries).map((p) => p.edge)).toEqual(['single', 'single', 'single', 'single'])
  })

  it('keeps versions with no date joined with each other, apart from dated ones', () => {
    const rows = [
      { post: stamped('d1', { campaignId: 'c' }) },
      { post: stamped('d2', { campaignId: 'c' }) },
      { post: post({ id: 'dated', campaignId: 'c', scheduledFor: local(2026, 11, 13, 12) }) },
    ]
    expect(ids(buildSections(rows, NOW))).toEqual([
      ['thisWeek', ['dated']],
      ['noDate', ['d1', '↳d2']],
    ])
  })
})

describe('limitSections', () => {
  const rows = [
    { post: post({ id: 'a1', campaignId: 'a', scheduledFor: local(2026, 11, 11, 12) }) },
    { post: post({ id: 'a2', campaignId: 'a', scheduledFor: local(2026, 11, 11, 12, 5) }) },
    { post: post({ id: 'b', scheduledFor: local(2026, 11, 13, 12) }) },
    { post: post({ id: 'c', scheduledFor: local(2026, 11, 20, 12) }) },
  ]

  it('never cuts a post away from its versions, and keeps full section totals', () => {
    const page = limitSections(buildSections(rows, NOW), 1)
    expect(page.shown).toBe(2)
    expect(page.total).toBe(4)
    expect(page.sections.map((s) => [s.key, s.total, s.entries.length])).toEqual([['today', 2, 2]])
  })

  it('shows everything once the limit covers it', () => {
    expect(limitSections(buildSections(rows, NOW), 25).shown).toBe(4)
  })
})

describe('groupPlaces', () => {
  const entry = (id: string, groupKey: string) => ({ row: { post: post({ id }) }, version: false, groupKey })
  const edges = (keys: string[]) => groupPlaces(keys.map((k, i) => entry(`p${i}`, k))).map((p) => p.edge)

  it('gives the rows of one post a first, middles and a last', () => {
    expect(edges(['a', 'a', 'a', 'a'])).toEqual(['first', 'middle', 'middle', 'last'])
    expect(edges(['a', 'a'])).toEqual(['first', 'last'])
  })

  it('leaves a post on one account unmarked', () => {
    expect(edges(['a'])).toEqual(['single'])
    expect(edges(['a', 'b', 'c'])).toEqual(['single', 'single', 'single'])
    expect(edges([])).toEqual([])
  })

  it('ends one post and starts the next when two posts sit in a row', () => {
    expect(edges(['a', 'a', 'b', 'b', 'b', 'c'])).toEqual(['first', 'last', 'first', 'middle', 'last', 'single'])
  })

  it('joins only rows that are next to each other: a version sorted away is a single row', () => {
    // Sorted by views: two versions of `a` stay together, the third lands below another post.
    expect(edges(['a', 'a', 'b', 'a'])).toEqual(['first', 'last', 'single', 'single'])
    // Every version apart from the others.
    expect(edges(['a', 'b', 'a', 'b'])).toEqual(['single', 'single', 'single', 'single'])
  })

  it('counts each row inside its own run, for "version 2 of 4"', () => {
    expect(groupPlaces(['a', 'a', 'a', 'b', 'a'].map((k, i) => entry(`p${i}`, k))).map((p) => `${p.index}/${p.size}`)).toEqual([
      '1/3', '2/3', '3/3', '1/1', '1/1',
    ])
  })

  it('reads the places straight off built sections', () => {
    const rows = [
      { post: post({ id: 'ig', campaignId: 'c', scheduledFor: local(2026, 11, 11, 12) }) },
      { post: post({ id: 'x', campaignId: 'c', scheduledFor: local(2026, 11, 11, 12, 5) }) },
      { post: post({ id: 'solo', scheduledFor: local(2026, 11, 11, 13) }) },
    ]
    const [today] = buildSections(rows, NOW)
    expect(groupPlaces(today.entries).map((p) => p.edge)).toEqual(['first', 'last', 'single'])
  })
})

describe('needs you', () => {
  it('takes failures, held posts, and posts their network refuses without media', () => {
    const failed = post({
      id: 'f',
      status: 'failed',
      platformStatus: { linkedin: { status: 'failed', errorMessage: 'no', actionableAdvice: '' } },
    } as Partial<ScheduledPost> & { id: string })
    expect(needsYou(failed)).toBe(true)
    expect(needsYou(post({ id: 'h', status: 'pending_approval' }))).toBe(true)
    expect(needsYou(post({ id: 'tt', platform: 'tiktok' }))).toBe(true)
    expect(needsYou(post({ id: 'li' }))).toBe(false)
    expect(needsYou(post({ id: 'd', status: 'draft' }))).toBe(false)
  })

  it('counts in its red badge only the failures it lists, never a post held to go out on its own', () => {
    const failedAs = (id: string, ourSideFailure?: Record<string, unknown>) =>
      post({
        id,
        status: 'failed',
        platform: 'youtube',
        platformStatus: { youtube: { status: 'failed', errorMessage: 'no', actionableAdvice: '' } },
        ...(ourSideFailure ? { ourSideFailure } : {}),
      } as Partial<ScheduledPost> & { id: string })
    const soon = new Date(Date.now() + 3_600_000).toISOString()
    const waiting = [
      failedAs('y1', { kind: 'youtube_upload_quota', retryAfter: soon, firstAt: new Date().toISOString() }),
      failedAs('y2', { kind: 'youtube_upload_quota', retryAfter: soon }),
      failedAs('l1', { kind: 'linkedin_share_limit', retryAfter: soon }),
    ]
    const badge = (posts: ScheduledPost[]) => posts.filter(failedNeedsYou).length
    const listed = (posts: ScheduledPost[]) => posts.filter((p) => needsYou(p) && failedNeedsYou(p)).length

    expect(badge(waiting)).toBe(0)
    expect(listed(waiting)).toBe(0)
    const withOne = [...waiting, failedAs('f')]
    expect(badge(withOne)).toBe(1)
    expect(listed(withOne)).toBe(1)
    // A draft or a scheduled post is never a failure.
    expect(failedNeedsYou(post({ id: 'd', status: 'draft' }))).toBe(false)
    expect(failedNeedsYou(post({ id: 's' }))).toBe(false)

    const page = readFileSync(
      join(process.cwd(), 'src/app/[locale]/(app)/workspace/[workspaceId]/posts/page.tsx'),
      'utf8',
    )
    expect(page).toContain('rows.filter((r) => failedNeedsYou(r.post)).length')
  })

  it('takes a queued post whose first comment the network will refuse (#3402)', () => {
    const refused = { id: 'acc', platform: 'instagram' as const, tokenHealthStatus: 'healthy' as const, firstCommentNeedsReconnect: true }
    const granted = { ...refused, firstCommentNeedsReconnect: undefined }
    const queued = post({
      id: 'q',
      platform: 'instagram',
      content: { text: 't', mediaUrls: ['https://example.com/a.jpg'] },
      platformMetadata: { acc: { firstComment: 'Link: https://example.com' } },
    })
    expect(firstCommentSkipped(queued, refused)).toBe(true)
    expect(needsYou(queued, refused)).toBe(true)
    expect(firstCommentSkipped(queued, granted)).toBe(false)
    expect(needsYou(queued, granted)).toBe(false)
    // On Free no first comment posts, so there is nothing a reconnect fixes.
    expect(needsYou(queued, refused, { firstCommentLocked: true })).toBe(false)
    expect(firstCommentSkipped(post({ id: 'n', platform: 'instagram' }), refused)).toBe(false)
    expect(firstCommentSkipped(queued, null)).toBe(false)
  })

  it('takes a queued X post over 280 on an account X holds to 280 (#3492)', () => {
    const held = { id: 'acc', platform: 'x' as const, tokenHealthStatus: 'healthy' as const, xLongPostRefusedAt: new Date().toISOString() }
    const long = post({ id: 'l', platform: 'x', content: { text: 'word '.repeat(80).trim() } })
    expect(needsYou(long, held)).toBe(true)
    expect(needsYou(post({ id: 's', platform: 'x', content: { text: 'Fits.' } }), held)).toBe(false)
    expect(needsYou(long, { ...held, xLongPostRefusedAt: undefined })).toBe(false)
    expect(needsYou({ ...long, status: 'draft' }, held)).toBe(false)
  })

  it('takes a scheduled post whose account needs reconnecting, and only that (#3274)', () => {
    const broken = { tokenHealthStatus: 'needs_reconnection' as const }
    const expired = { tokenHealthStatus: 'expired' as const }
    const fine = { tokenHealthStatus: 'healthy' as const }
    const scheduled = post({ id: 's' })
    expect(needsReconnect(scheduled, broken)).toBe(true)
    expect(needsReconnect(scheduled, expired)).toBe(true)
    expect(needsYou(scheduled, broken)).toBe(true)
    expect(needsReconnect(scheduled, fine)).toBe(false)
    expect(needsReconnect(scheduled, { tokenHealthStatus: 'expiring_soon' as const })).toBe(false)
    expect(needsReconnect(scheduled, null)).toBe(false)
    expect(needsYou(scheduled, fine)).toBe(false)
    expect(needsReconnect(post({ id: 'd', status: 'draft' }), broken)).toBe(false)
    expect(needsReconnect(post({ id: 'x', deletedAt: NOW } as Partial<ScheduledPost> & { id: string }), broken)).toBe(false)
  })

  it('says whether a video or any media is missing', () => {
    expect(missingMedia(post({ id: 'tt', platform: 'tiktok', status: 'draft' }))).toBe('video')
    expect(missingMedia(post({ id: 'yt', platform: 'youtube' }))).toBe('video')
    expect(missingMedia(post({ id: 'ig', platform: 'instagram' }))).toBe('media')
    expect(missingMedia(post({ id: 'ok', platform: 'tiktok', content: { text: 't', mediaUrls: ['https://x/v.mp4'] } }))).toBeNull()
    // Already out: nothing left to add.
    expect(missingMedia(published('p', local(2026, 11, 10), {
      platform: 'tiktok',
      platformStatus: { tiktok: { status: 'success', postId: 'v' } },
    } as Partial<ScheduledPost>))).toBeNull()
  })
})

describe('formatWhen', () => {
  it('reads today, the week ahead, then the day of the month', () => {
    expect(formatWhen(local(2026, 11, 11, 12), NOW, 'en', 'Today')).toBe('Today 12:00')
    expect(formatWhen(local(2026, 11, 13, 19), NOW, 'en', 'Today')).toBe('Fri 19:00')
    expect(formatWhen(local(2026, 11, 10, 19), NOW, 'en', 'Today')).toBe('Tue 10 19:00')
    expect(formatWhen(local(2025, 3, 2, 8, 5), NOW, 'en', 'Today')).toBe('Mar 2, 2025 08:05')
  })
})
