/**
 * The pure rules of the post details page (`src/components/posts/details/`).
 *
 * Two of these were pinned against the old details modal's source:
 * the timestamp coercion that must never invent "now", and which platform a
 * page is about when an analytics row asks for one the post is no longer
 * bound to. They now run against the real functions.
 */
import type { ScheduledPost, SocialAccount } from '@/types/database'
import {
  countdown,
  mediaExtension,
  mediaSummary,
  detailsStatus,
  metricsFor,
  platformError,
  postKind,
  postTitle,
  relativeDay,
  resolvePlatform,
  revivePost,
  toDate,
  versionsOf,
} from '@/components/posts/details/post-view'
import { readinessRows } from '@/components/posts/details/readiness'

const post = (over: Partial<ScheduledPost>): ScheduledPost =>
  ({
    id: 'p1',
    workspaceId: 'w1',
    ownerId: 'u1',
    content: { text: 'Hello' },
    scheduledFor: new Date('2026-11-11T12:00:00Z'),
    status: 'scheduled',
    createdAt: new Date('2026-11-11T09:00:00Z'),
    updatedAt: new Date('2026-11-11T09:00:00Z'),
    createdBy: 'u1',
    updatedBy: 'u1',
    ...over,
  }) as ScheduledPost

describe('toDate never invents a time', () => {
  it('returns null for missing and unreadable values, never now', () => {
    // "We have no reading" and "we read it this second" are opposite facts;
    // the old fallback to `new Date()` made every post look freshly synced.
    expect(toDate(undefined)).toBeNull()
    expect(toDate(null)).toBeNull()
    expect(toDate('not a date')).toBeNull()
    expect(toDate({ nanoseconds: 1 })).toBeNull()
    expect(toDate(new Date('nope'))).toBeNull()
  })

  it('reads the JSON-serialised Admin SDK shape', () => {
    expect(toDate({ _seconds: 1_700_000_000, _nanoseconds: 0 })?.getTime()).toBe(1_700_000_000_000)
  })

  it('reads the shapes it always did', () => {
    const d = new Date('2026-11-10T19:00:00Z')
    expect(toDate(d)).toBe(d)
    expect(toDate(d.toISOString())?.getTime()).toBe(d.getTime())
    expect(toDate({ seconds: 1_700_000_000 })?.getTime()).toBe(1_700_000_000_000)
    expect(toDate({ toDate: () => d })).toBe(d)
  })

  it('revives a post read from the API without turning a bad date into now', () => {
    const revived = revivePost(post({ scheduledFor: '2026-11-11T12:00:00Z' as unknown as Date, publishedAt: 'x' as unknown as Date }))
    expect(revived.scheduledFor).toBeInstanceOf(Date)
    expect(revived.publishedAt).toBeUndefined()
  })
})

describe('a failure left over from an earlier send', () => {
  const HOUR = 60 * 60 * 1000
  const refusal = { status: 'failed' as const, errorMessage: 'Refused', actionableAdvice: 'Wait' }
  const failedBefore = (over: Partial<ScheduledPost>) =>
    post({ platform: 'youtube', platformStatus: { youtube: refusal }, ...over })

  it('is not shown on a post scheduled for later, which reads scheduled', () => {
    const p = failedBefore({ status: 'scheduled', scheduledFor: new Date(Date.now() + HOUR) })
    expect(platformError(p, 'youtube')).toBeNull()
    expect(detailsStatus(p)).toBe('scheduled')
  })

  it('is not shown on a draft or a post held for approval', () => {
    expect(platformError(failedBefore({ status: 'draft' }), 'youtube')).toBeNull()
    expect(platformError(failedBefore({ status: 'pending_approval' }), 'youtube')).toBeNull()
  })

  it('is shown while the post is failed', () => {
    const p = failedBefore({ status: 'failed', scheduledFor: new Date(Date.now() - HOUR) })
    expect(platformError(p, 'youtube')).toEqual(refusal)
    expect(detailsStatus(p)).toBe('failed')
  })
})

describe('which platform the page is about', () => {
  // Reported from production: a LinkedIn analytics row opened an X post. The
  // post is bound to X now but still carries LinkedIn's metrics from before
  // the single-account migration.
  const account = { id: 'a1', platform: 'x' } as SocialAccount
  const legacy = post({
    accountId: 'a1',
    platform: 'x',
    platformMetrics: {
      x: { metrics: { impressions: 37 } },
      linkedin: { metrics: { impressions: 987 } },
    } as unknown as ScheduledPost['platformMetrics'],
  })

  it('opens the platform that was asked for, with its own numbers', () => {
    const view = resolvePlatform(legacy, [account], 'linkedin')
    expect(view.platform).toBe('linkedin')
    expect(view.isBoundPlatform).toBe(false)
    expect(view.account).toBeNull()
    expect(metricsFor(legacy, view.platform, 'linkedin')?.metrics.impressions).toBe(987)
  })

  it('never falls back to another platform when one was asked for', () => {
    expect(metricsFor(legacy, 'threads', 'threads')).toBeUndefined()
  })

  it('uses the bound account without an override, or with a matching one', () => {
    expect(resolvePlatform(legacy, [account]).isBoundPlatform).toBe(true)
    expect(resolvePlatform(legacy, [account], 'x').account).toBe(account)
    expect(metricsFor(legacy, 'x')?.metrics.impressions).toBe(37)
  })
})

describe('the post as the header names it', () => {
  it('takes the first non-empty line as the title', () => {
    expect(postTitle('\n  Wednesday is pepperoni day\nmore')).toBe('Wednesday is pepperoni day')
    expect(postTitle('')).toBeNull()
  })

  it('names the kind of post from its media', () => {
    expect(postKind([])).toBe('text')
    expect(postKind(['a.jpg', 'b.jpg'])).toBe('carousel')
    expect(postKind(['https://x/clip.mp4?alt=media'])).toBe('video')
    expect(postKind(['a.png'])).toBe('image')
  })

  it('summarises the files and reads their extension', () => {
    expect(mediaSummary(['a.jpg', 'b.jpg'])).toEqual({ kind: 'images', count: 2 })
    expect(mediaSummary(['a.mp4'])).toEqual({ kind: 'videos', count: 1 })
    expect(mediaSummary([])).toBeNull()
    expect(mediaExtension('https://firebasestorage.googleapis.com/v0/b/x/o/media%2Fpizza.jpeg?alt=media')).toBe('JPG')
    expect(mediaExtension('https://cdn.example.com/abc')).toBeNull()
  })
})

describe('versions strip', () => {
  it('holds the post and its other accounts, in the order they go out', () => {
    const ig = post({ id: 'ig', campaignId: 'c', platform: 'instagram', scheduledFor: new Date('2026-11-11T12:00:00Z') })
    const x = post({ id: 'x', campaignId: 'c', platform: 'x', scheduledFor: new Date('2026-11-11T12:05:00Z') })
    const threads = post({ id: 'th', campaignId: 'c', platform: 'threads', scheduledFor: new Date('2026-11-11T12:00:00Z') })
    const other = post({ id: 'o', campaignId: 'd' })
    expect(versionsOf(x, [x, other, threads, ig]).map((p) => p.id)).toEqual(['ig', 'th', 'x'])
  })

  it('is just the post when it has no other versions', () => {
    const lone = post({ id: 'lone' })
    expect(versionsOf(lone, [lone, post({ id: 'b' })])).toEqual([lone])
  })
})

describe('time left and the day', () => {
  const now = new Date(2026, 10, 11, 9, 46)
  it('counts down to the send', () => {
    expect(countdown(new Date(2026, 10, 11, 12, 0), now)).toEqual({ days: 0, hours: 2, minutes: 14 })
    expect(countdown(new Date(2026, 10, 11, 9, 0), now)).toBeNull()
  })

  it('names today, tomorrow and yesterday in the reader zone', () => {
    expect(relativeDay(new Date(2026, 10, 11, 23, 59), now)).toBe('today')
    expect(relativeDay(new Date(2026, 10, 12, 0, 1), now)).toBe('tomorrow')
    expect(relativeDay(new Date(2026, 10, 10, 12, 0), now)).toBe('yesterday')
    expect(relativeDay(new Date(2026, 10, 14, 12, 0), now)).toBeNull()
  })
})

describe('Ready to go out', () => {
  const account = { id: 'a1', platform: 'instagram', isActive: true } as SocialAccount
  const base = {
    platform: 'instagram',
    account,
    mediaUrls: ['a.jpg', 'b.jpg', 'c.jpg'],
    chars: { characterCount: 214, characterLimit: 2200 },
    firstComment: 'The dip is smoked garlic.',
    readiness: null,
    verdict: null,
    blockers: [] as string[],
  }

  it('judges what the browser can before the server answers', () => {
    const rows = readinessRows(base)
    expect(rows.map((r) => [r.key, r.ok])).toEqual([
      ['account', true],
      ['media', null],
      ['caption', true],
      ['firstComment', true],
    ])
  })

  it('takes the media verdict from the server', () => {
    const answered = readinessRows({
      ...base,
      readiness: { chars: base.chars, mediaRequired: null, settingsRequired: null, platformMediaRules: null, derivedTitle: null, mentions: null, blocked: false },
    })
    expect(answered.find((r) => r.key === 'media')?.ok).toBe(true)
    const refused = readinessRows({ ...base, blockers: ['image_aspect_ratio'] })
    expect(refused.find((r) => r.key === 'media')?.ok).toBe(false)
  })

  it('flags an account to reconnect, an over-long caption and other blockers', () => {
    const rows = readinessRows({
      ...base,
      account: { ...account, tokenHealthStatus: 'needs_reconnection' } as SocialAccount,
      chars: { characterCount: 2300, characterLimit: 2200, overLimit: true },
      firstComment: undefined,
      blockers: ['pinterest_board_required'],
    })
    expect(rows.map((r) => [r.key, r.ok])).toEqual([
      ['account', false],
      ['media', null],
      ['caption', false],
      ['other', false],
    ])
  })
})
