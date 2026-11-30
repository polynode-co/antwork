/**
 * Which quick actions a Posts row offers (`src/components/posts/shared/quick-actions.ts`):
 * by status, for a post alone, and for a lead whose actions cover its versions.
 */
import type { ScheduledPost } from '@/types/database'
import { postQuickActions, proposedTime, rowMenu, rowQuickActions } from '@/components/posts/shared/quick-actions'

const NOW = new Date('2026-11-19T10:00:00Z')

const post = (over: Partial<ScheduledPost>): ScheduledPost =>
  ({
    id: 'p1',
    workspaceId: 'w1',
    ownerId: 'u1',
    content: { text: 'Hello' },
    scheduledFor: new Date('2026-11-20T12:00:00Z'),
    status: 'draft',
    createdAt: new Date('2026-11-18T09:00:00Z'),
    updatedAt: new Date('2026-11-18T09:00:00Z'),
    createdBy: 'u1',
    updatedBy: 'u1',
    ...over,
  }) as ScheduledPost

describe('postQuickActions by status', () => {
  it('a draft can be edited, scheduled, published now, duplicated and deleted', () => {
    expect(postQuickActions(post({ status: 'draft' }))).toEqual(['edit', 'schedule', 'publishNow', 'duplicate', 'delete'])
  })

  it('a scheduled post unschedules instead of scheduling', () => {
    expect(postQuickActions(post({ status: 'scheduled' }))).toEqual([
      'edit',
      'unschedule',
      'publishNow',
      'duplicate',
      'delete',
    ])
  })

  it('a failed post offers Retry in place of Publish now', () => {
    const keys = postQuickActions(post({ status: 'failed' }))
    expect(keys).toEqual(['edit', 'retry', 'duplicate', 'delete'])
    expect(keys).not.toContain('publishNow')
  })

  it('a YouTube upload waiting for the daily reset offers neither Retry nor Schedule (#3623)', () => {
    const waiting = post({
      status: 'failed',
      platform: 'youtube',
      platformStatus: { youtube: { status: 'failed', errorMessage: 'uploadLimitExceeded', actionableAdvice: '' } },
      ourSideFailure: {
        kind: 'youtube_upload_quota',
        firstAt: new Date(Date.now() - 60 * 60 * 1000),
        retryAfter: new Date(Date.now() + 6 * 60 * 60 * 1000),
      },
    } as unknown as Partial<ScheduledPost>)
    expect(postQuickActions(waiting)).toEqual(['edit', 'duplicate', 'delete'])
    expect(rowMenu(waiting)).toMatchObject({ retry: false, edit: true, postNow: false, schedule: null })
  })

  it('a failure the platform asks to wait out offers Schedule, not Retry', () => {
    const limited = post({
      status: 'failed',
      platform: 'linkedin',
      platformStatus: { linkedin: { status: 'failed', statusCode: 429, errorMessage: 'rate limit', actionableAdvice: '' } },
    } as Partial<ScheduledPost>)
    expect(postQuickActions(limited)).toEqual(['edit', 'schedule', 'duplicate', 'delete'])
    // No time of its own to propose: Schedule opens the composer's date picker.
    expect(rowQuickActions([limited], NOW).find((a) => a.key === 'schedule')?.scheduleMode).toBe('composer')
  })

  it("schedules a YouTube channel's upload-limit failure for when the hold ends, in one click", () => {
    const failedAt = new Date('2026-11-19T08:00:00Z')
    const held = post({
      status: 'failed',
      platform: 'youtube',
      platformStatus: {
        youtube: {
          status: 'failed',
          statusCode: 400,
          errorMessage: 'YouTube API error (400): {"errors":[{"reason":"uploadLimitExceeded"}]}',
          actionableAdvice: 'YouTube limits how many videos a channel can upload in a day.',
          failedAt,
        },
      },
    } as Partial<ScheduledPost>)
    expect(postQuickActions(held)).toEqual(['edit', 'schedule', 'duplicate', 'delete'])
    expect(proposedTime(held, NOW)?.toISOString()).toBe('2026-11-20T08:01:00.000Z')
    expect(rowQuickActions([held], NOW).find((a) => a.key === 'schedule')?.scheduleMode).toBe('direct')
  })

  it('a published post offers only Duplicate, plus View when it has a link', () => {
    expect(postQuickActions(post({ status: 'published' }))).toEqual(['duplicate'])
    expect(postQuickActions(post({ status: 'published' }), { hasLink: true })).toEqual(['view', 'duplicate'])
  })

  it('a post held for approval can be edited, duplicated or deleted, never sent from the row', () => {
    expect(postQuickActions(post({ status: 'pending_approval' }))).toEqual(['edit', 'duplicate', 'delete'])
  })

  it('a status the app cannot place offers only Duplicate', () => {
    expect(postQuickActions(post({ status: 'archived' as ScheduledPost['status'] }))).toEqual(['duplicate'])
  })

  it('reads the platform result: a scheduled post its network published counts as published', () => {
    const sent = post({
      status: 'scheduled',
      platform: 'linkedin',
      platformStatus: { linkedin: { status: 'success' } } as unknown as ScheduledPost['platformStatus'],
    })
    expect(postQuickActions(sent)).toEqual(['duplicate'])
  })
})

describe('proposedTime', () => {
  it('is a draft’s own time while it is still ahead', () => {
    expect(proposedTime(post({}), NOW)?.toISOString()).toBe('2026-11-20T12:00:00.000Z')
  })

  it('is null once that time has passed, or for a post that is not a draft', () => {
    expect(proposedTime(post({ scheduledFor: new Date('2026-11-01T00:00:00Z') }), NOW)).toBeNull()
    expect(proposedTime(post({ status: 'scheduled' }), NOW)).toBeNull()
  })
})

describe('rowQuickActions', () => {
  it('schedules a draft directly at its proposed time', () => {
    const schedule = rowQuickActions([post({})], NOW).find((a) => a.key === 'schedule')
    expect(schedule).toEqual({ key: 'schedule', postIds: ['p1'], scheduleMode: 'direct' })
  })

  it('sends a draft with no time ahead to the composer’s date picker', () => {
    const past = post({ scheduledFor: new Date('2026-11-01T00:00:00Z') })
    expect(rowQuickActions([past], NOW).find((a) => a.key === 'schedule')?.scheduleMode).toBe('composer')
  })

  it('a lead acts on every version: send actions list them all, the composer opens the lead', () => {
    const lead = post({ id: 'a', campaignId: 'c1' })
    const other = post({ id: 'b', campaignId: 'c1' })
    const actions = rowQuickActions([lead, other], NOW)
    expect(actions.map((a) => a.key)).toEqual(['edit', 'schedule', 'publishNow', 'duplicate', 'delete'])
    expect(actions.find((a) => a.key === 'publishNow')?.postIds).toEqual(['a', 'b'])
    expect(actions.find((a) => a.key === 'delete')?.postIds).toEqual(['a', 'b'])
    expect(actions.find((a) => a.key === 'edit')?.postIds).toEqual(['a'])
    expect(actions.find((a) => a.key === 'duplicate')?.postIds).toEqual(['a'])
  })

  it('Publish now on a lead leaves a version already going out alone, as the post page does', () => {
    const lead = post({ id: 'a', status: 'scheduled' })
    const draft = post({ id: 'b' })
    const goingOut = post({ id: 'c', status: 'scheduled', scheduledFor: new Date('2026-11-19T09:59:00Z') })
    expect(rowQuickActions([lead, draft, goingOut], NOW).find((a) => a.key === 'publishNow')?.postIds).toEqual(['a', 'b'])
    // A row alone keeps its Publish now, whatever its time.
    expect(rowQuickActions([goingOut], NOW).find((a) => a.key === 'publishNow')?.postIds).toEqual(['c'])
  })

  it('in a mixed group each action covers only the versions it fits', () => {
    const lead = post({ id: 'a', status: 'scheduled' })
    const failed = post({ id: 'b', status: 'failed' })
    const live = post({ id: 'c', status: 'published' })
    const actions = rowQuickActions([lead, failed, live], NOW)
    expect(actions.find((a) => a.key === 'unschedule')?.postIds).toEqual(['a'])
    expect(actions.find((a) => a.key === 'retry')?.postIds).toEqual(['b'])
    // A published version is never deleted from the row.
    expect(actions.find((a) => a.key === 'delete')?.postIds).toEqual(['a', 'b'])
  })

  it('a group with one draft lacking a future time schedules through the composer', () => {
    const ahead = post({ id: 'a' })
    const past = post({ id: 'b', scheduledFor: new Date('2026-11-01T00:00:00Z') })
    expect(rowQuickActions([ahead, past], NOW).find((a) => a.key === 'schedule')?.scheduleMode).toBe('composer')
  })

  it('offers View for a single published post only', () => {
    const live = post({ id: 'a', status: 'published' })
    expect(rowQuickActions([live], NOW, { hasLink: true }).map((a) => a.key)).toEqual(['view', 'duplicate'])
    expect(rowQuickActions([live, post({ id: 'b', status: 'published' })], NOW, { hasLink: true }).map((a) => a.key)).toEqual([
      'duplicate',
    ])
  })

  it('has nothing for an empty row', () => {
    expect(rowQuickActions([], NOW)).toEqual([])
  })
})

describe('rowMenu: the "…" menu reads the row status', () => {
  it('offers Schedule on a draft and Reschedule on a scheduled post', () => {
    expect(rowMenu(post({ status: 'draft' })).schedule).toBe('schedule')
    expect(rowMenu(post({ status: 'scheduled' })).schedule).toBe('reschedule')
  })

  it('moves only a scheduled post back to drafts', () => {
    expect(rowMenu(post({ status: 'scheduled' })).moveToDraft).toBe(true)
    expect(rowMenu(post({ status: 'draft' })).moveToDraft).toBe(false)
  })

  it('offers Retry, not Schedule or Post now, on a failure', () => {
    expect(rowMenu(post({ status: 'failed' }))).toEqual({
      schedule: null,
      postNow: false,
      moveToDraft: false,
      retry: true,
      edit: true,
    })
  })

  it('never offers to schedule or send a post held for approval', () => {
    const menu = rowMenu(post({ status: 'pending_approval' }))
    expect(menu.schedule).toBeNull()
    expect(menu.postNow).toBe(false)
  })

  it('treats a scheduled post its network published as published: nothing to schedule or edit', () => {
    const sent = post({
      status: 'scheduled',
      platform: 'linkedin',
      platformStatus: { linkedin: { status: 'success' } } as unknown as ScheduledPost['platformStatus'],
    })
    expect(rowMenu(sent)).toEqual({ schedule: null, postNow: false, moveToDraft: false, retry: false, edit: false })
  })
})
