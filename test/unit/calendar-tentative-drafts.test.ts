/**
 * Drafts with a tentative date on the calendar (2026-11-19): a draft shows
 * only with a date somebody chose, keeps reading "draft", folds with its
 * versions like a scheduled post, and a drop moves only its date.
 */
import type { ScheduledPost } from '@/types/database'
import {
  calendarPosts,
  calendarStatus,
  campaignStatusOf,
  moveRequestBody,
  movedTo,
} from '@/components/calendar/calendar-posts'
import { groupPostsByCampaign } from '@/components/posts/shared/post-groups'
import { onCalendar } from '@/lib/posts/draft-proposal'

const created = new Date(2026, 10, 18, 9, 0)
const now = new Date(2026, 10, 19, 10, 0)

const post = (over: Partial<ScheduledPost>): ScheduledPost =>
  ({
    id: 'p',
    workspaceId: 'ws-1',
    platform: 'linkedin',
    status: 'scheduled',
    createdAt: created,
    scheduledFor: new Date(2026, 10, 21, 9, 30),
    content: { text: 'hello' },
    ...over,
  }) as ScheduledPost

describe('onCalendar', () => {
  it('keeps every post that is not a draft', () => {
    expect(onCalendar({ status: 'scheduled', scheduledFor: created, createdAt: created }, now)).toBe(true)
    expect(onCalendar({ status: 'published', scheduledFor: created, createdAt: created }, now)).toBe(true)
  })

  it('keeps a draft only with a date somebody chose, past or future', () => {
    expect(onCalendar({ status: 'draft', scheduledFor: new Date(2026, 10, 21, 9), createdAt: created }, now)).toBe(true)
    expect(onCalendar({ status: 'draft', scheduledFor: new Date(2026, 10, 18, 15), createdAt: created }, now)).toBe(true)
  })

  it('drops a draft with no date, or only its creation stamp', () => {
    expect(onCalendar({ status: 'draft', scheduledFor: null, createdAt: created }, now)).toBe(false)
    expect(onCalendar({ status: 'draft', scheduledFor: new Date(created.getTime() + 2_000), createdAt: created }, now)).toBe(false)
  })
})

describe('calendarPosts', () => {
  it("draws the workspace's dated drafts beside its scheduled posts, and nothing undated or elsewhere", () => {
    const posts = [
      post({ id: 'sched' }),
      post({ id: 'dated-draft', status: 'draft' }),
      post({ id: 'stamp-draft', status: 'draft', scheduledFor: new Date(created.getTime() + 500) }),
      post({ id: 'other-ws', workspaceId: 'ws-2' }),
    ]
    expect(calendarPosts(posts, 'ws-1', now).map((p) => p.id)).toEqual(['sched', 'dated-draft'])
  })

  it('keeps a draft reading draft, never scheduled', () => {
    expect(calendarStatus(post({ status: 'draft' }))).toBe('draft')
    expect(calendarStatus(post({ status: 'scheduled' }))).toBe('scheduled')
    expect(calendarStatus(post({ status: 'pending_approval' }))).toBe('pending_approval')
  })
})

describe('campaign drafts', () => {
  it('fold into one entry like a scheduled fan-out, and the entry reads draft', () => {
    const versions = [
      post({ id: 'a', status: 'draft', campaignId: 'c1', platform: 'linkedin' }),
      post({ id: 'b', status: 'draft', campaignId: 'c1', platform: 'x' }),
    ]
    const entries = groupPostsByCampaign(calendarPosts(versions, 'ws-1', now))
    expect(entries).toHaveLength(1)
    expect(entries[0].posts).toHaveLength(2)
    expect(campaignStatusOf(entries[0].posts.map(calendarStatus))).toBe('draft')
  })

  it('reads draft while any version is still one, and failed outranks it', () => {
    expect(campaignStatusOf(['scheduled', 'draft'])).toBe('draft')
    expect(campaignStatusOf(['draft', 'failed'])).toBe('failed')
    expect(campaignStatusOf(['scheduled', 'published'])).toBe('scheduled')
  })
})

describe('a drop', () => {
  it('moves the day and keeps the time', () => {
    const at = movedTo(post({}), new Date(2026, 10, 24))
    expect([at.getDate(), at.getHours(), at.getMinutes()]).toEqual([24, 9, 30])
  })

  it('sends only the time, so a draft stays a draft (updatePost commits only on a status)', () => {
    const body = moveRequestBody('p', new Date(2026, 10, 24, 9, 30), 'uid-1')
    expect(Object.keys(body).sort()).toEqual(['postId', 'scheduledFor', 'userId'])
    expect(body).not.toHaveProperty('status')
  })
})
