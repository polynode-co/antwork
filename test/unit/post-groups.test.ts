import type { ScheduledPost } from '@/types/database'
import {
  GROUP_ORDER,
  NEXT_UP_DAYS,
  daysUntil,
  groupKeyFor,
  hasDate,
  orderRows,
  showsRelativeTime,
} from '@/components/posts/shared/post-groups'

const NOW = new Date('2026-05-10T12:00:00Z')

function post(over: Partial<ScheduledPost> & { id: string }): ScheduledPost {
  return {
    workspaceId: 'ws',
    userId: 'u',
    status: 'scheduled',
    platform: 'linkedin',
    accountId: 'acc',
    scheduledFor: NOW,
    createdAt: NOW,
    updatedAt: NOW,
    content: { text: 't' },
    ...over,
  } as ScheduledPost
}

const at = (iso: string) => new Date(iso)

describe('groupKeyFor', () => {
  it('sends a draft to DRAFTS whatever date it carries', () => {
    // Drafts do keep a scheduledFor in Firestore; it is meaningless until the
    // post is approved, so it must not decide the group.
    const p = post({ id: 'd', status: 'draft', scheduledFor: at('2026-05-11T09:00:00Z') })
    expect(groupKeyFor(p, NOW)).toBe('drafts')
  })

  it('splits scheduled posts at the NEXT_UP_DAYS boundary', () => {
    const inside = post({ id: 'a', scheduledFor: at('2026-05-24T09:00:00Z') }) // +14
    const outside = post({ id: 'b', scheduledFor: at('2026-05-25T09:00:00Z') }) // +15
    expect(daysUntil(inside.scheduledFor, NOW)).toBe(NEXT_UP_DAYS)
    expect(groupKeyFor(inside, NOW)).toBe('nextUp')
    expect(groupKeyFor(outside, NOW)).toBe('later')
  })

  it('keeps an overdue scheduled post in NEXT UP rather than LATER', () => {
    // The regression this guards: a plain "days from now <= 14" test passes for
    // negatives too, but a naive ">= 0 && <= 14" would drop an overdue post
    // into LATER, i.e. the bottom of the list, which is the one place a post
    // that failed to go out must never be.
    const overdue = post({ id: 'o', scheduledFor: at('2026-04-01T09:00:00Z') })
    expect(daysUntil(overdue.scheduledFor, NOW)).toBeLessThan(0)
    expect(groupKeyFor(overdue, NOW)).toBe('nextUp')
  })

  it('routes a failed post to NEEDS ATTENTION ahead of everything else', () => {
    const failed = post({
      id: 'f',
      status: 'published',
      platformStatus: { linkedin: { status: 'failed', errorMessage: 'nope' } },
    } as Partial<ScheduledPost> & { id: string })
    expect(groupKeyFor(failed, NOW)).toBe('attention')
    expect(GROUP_ORDER.indexOf('attention')).toBe(0)
  })
})

describe('daysUntil', () => {
  // Local constructor, not an ISO string: the reader's "tomorrow" is a
  // calendar day in their own zone, so the assertions have to be written in
  // that zone or they only pass where the CI box happens to sit.
  const local = (y: number, m: number, d: number, h: number) => new Date(y, m - 1, d, h)

  it('counts calendar days, not elapsed hours', () => {
    // 11pm tonight and 1am tomorrow are two hours apart and belong to
    // different days; an hours-based diff calls both "0".
    const now = local(2026, 5, 10, 23)
    expect(daysUntil(local(2026, 5, 11, 1), now)).toBe(1)
    expect(daysUntil(local(2026, 5, 10, 23), now)).toBe(0)
  })

  it('is symmetric about the past', () => {
    const now = local(2026, 5, 10, 12)
    expect(daysUntil(local(2026, 5, 8, 23), now)).toBe(-2)
  })
})

describe('orderRows', () => {
  it('orders by group first, then by the comparator that group deserves', () => {
    const rows = [
      { post: post({ id: 'later-b', scheduledFor: at('2026-07-01T09:00:00Z') }) },
      { post: post({ id: 'draft-old', status: 'draft', updatedAt: at('2026-05-01T09:00:00Z') }) },
      { post: post({ id: 'next-b', scheduledFor: at('2026-05-14T09:00:00Z') }) },
      { post: post({ id: 'draft-new', status: 'draft', updatedAt: at('2026-05-09T09:00:00Z') }) },
      { post: post({ id: 'next-a', scheduledFor: at('2026-05-11T09:00:00Z') }) },
      { post: post({ id: 'later-a', scheduledFor: at('2026-06-01T09:00:00Z') }) },
    ]

    expect(orderRows(rows, NOW).map((r) => r.post.id)).toEqual([
      // ahead of you: soonest first
      'next-a',
      'next-b',
      'later-a',
      'later-b',
      // drafts: most recently touched first
      'draft-new',
      'draft-old',
    ])
  })

  it('puts published posts most-recent-first, behind everything pending', () => {
    // `status: 'published'` alone is not enough — getPostOverallStatus defers
    // to the bound platform's own result, and a post with no platformStatus is
    // still in flight however long ago it was due.
    const published = (id: string, iso: string) =>
      post({
        id,
        status: 'published',
        scheduledFor: at(iso),
        platformStatus: { linkedin: { status: 'success', publishedUrl: 'https://x' } },
      } as Partial<ScheduledPost> & { id: string })

    const rows = [
      { post: published('pub-old', '2026-01-01T09:00:00Z') },
      { post: post({ id: 'sched', scheduledFor: at('2026-05-12T09:00:00Z') }) },
      { post: published('pub-new', '2026-05-01T09:00:00Z') },
    ]
    expect(orderRows(rows, NOW).map((r) => r.post.id)).toEqual(['sched', 'pub-new', 'pub-old'])
  })

  it('does not mutate the array it is given', () => {
    const rows = [
      { post: post({ id: 'b', scheduledFor: at('2026-06-01T09:00:00Z') }) },
      { post: post({ id: 'a', scheduledFor: at('2026-05-11T09:00:00Z') }) },
    ]
    orderRows(rows, NOW)
    expect(rows.map((r) => r.post.id)).toEqual(['b', 'a'])
  })
})

describe('row presentation rules', () => {
  it('shows the relative line only where the reader is being asked to act', () => {
    expect(showsRelativeTime('nextUp')).toBe(true)
    expect(showsRelativeTime('attention')).toBe(true)
    expect(showsRelativeTime('later')).toBe(false)
    expect(showsRelativeTime('published')).toBe(false)
    expect(showsRelativeTime('drafts')).toBe(false)
  })

  it('treats only drafts as dateless', () => {
    expect(hasDate(post({ id: 'd', status: 'draft' }))).toBe(false)
    expect(hasDate(post({ id: 's' }))).toBe(true)
  })
})
