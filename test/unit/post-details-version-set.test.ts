/**
 * One post with a version per network acts as one post on its details page:
 * Schedule, Reschedule and Move to draft move every version in the same state
 * (`versionsToSend`), and two accounts on one network get tabs that read
 * differently (`versionLabels`). Prd 2026-11-20: two Slack drafts in one
 * campaign, Schedule on one, the other stayed a draft, and both tabs read
 * "Slack DRAFT".
 */
import type { ScheduledPost, SocialAccount } from '@/types/database'
import {
  readBatchAnswer,
  readBatchByVersion,
  versionLabels,
  versionsToPublish,
  versionsToSend,
} from '@/components/posts/details/version-set'

const post = (over: Partial<ScheduledPost>): ScheduledPost =>
  ({
    id: 'p1',
    workspaceId: 'w1',
    ownerId: 'u1',
    campaignId: 'c1',
    content: { text: 'Hello' },
    scheduledFor: new Date('2026-11-21T12:00:00Z'),
    status: 'draft',
    createdAt: new Date('2026-11-20T09:00:00Z'),
    updatedAt: new Date('2026-11-20T09:00:00Z'),
    createdBy: 'u1',
    updatedBy: 'u1',
    ...over,
  }) as ScheduledPost

const account = (id: string, platform: SocialAccount['platform'], accountName: string): SocialAccount =>
  ({ id, workspaceId: 'w1', ownerId: 'u1', platform, accountId: id, accountName, accountHandle: '' }) as SocialAccount

describe('versionsToSend', () => {
  it('schedules every draft version, the one on screen first', () => {
    const a = post({ id: 'a', platform: 'slack', accountId: 's1' })
    const b = post({ id: 'b', platform: 'slack', accountId: 's2' })
    expect(versionsToSend(b, [a, b]).map((v) => v.id)).toEqual(['b', 'a'])
  })

  it('leaves versions already scheduled, published or failed alone', () => {
    const draft = post({ id: 'a', platform: 'x' })
    const scheduled = post({ id: 'b', platform: 'linkedin', status: 'scheduled' })
    const published = post({ id: 'c', platform: 'threads', status: 'published', platformStatus: { threads: 'success' } } as Partial<ScheduledPost>)
    const failed = post({ id: 'd', platform: 'bluesky', status: 'failed', platformStatus: { bluesky: 'failed' } } as Partial<ScheduledPost>)
    const versions = [draft, scheduled, published, failed]
    expect(versionsToSend(draft, versions).map((v) => v.id)).toEqual(['a'])
    // Reschedule and Move to draft take only the scheduled ones.
    const scheduled2 = post({ id: 'e', platform: 'slack', status: 'scheduled' })
    expect(versionsToSend(scheduled, [...versions, scheduled2]).map((v) => v.id)).toEqual(['b', 'e'])
  })

  it('is the post alone when it has no other versions', () => {
    const only = post({ id: 'a' })
    expect(versionsToSend(only, []).map((v) => v.id)).toEqual(['a'])
    expect(versionsToSend(only, [only]).map((v) => v.id)).toEqual(['a'])
  })

  it('moves nothing from a published or failed version', () => {
    const published = post({ id: 'a', status: 'published', platform: 'x', platformStatus: { x: 'success' } } as Partial<ScheduledPost>)
    expect(versionsToSend(published, [published, post({ id: 'b' })])).toEqual([])
  })
})

describe('versionLabels', () => {
  const accounts = [account('s1', 'slack', 'test'), account('s2', 'slack', 'Polynode'), account('x1', 'x', 'iker')]

  it('names the account when a network repeats', () => {
    const labels = versionLabels(
      [post({ id: 'a', platform: 'slack', accountId: 's1' }), post({ id: 'b', platform: 'slack', accountId: 's2' })],
      accounts,
    )
    expect(labels).toEqual({ a: 'Slack · test', b: 'Slack · Polynode' })
  })

  it('keeps the network alone when it appears once', () => {
    const labels = versionLabels(
      [post({ id: 'a', platform: 'slack', accountId: 's1' }), post({ id: 'b', platform: 'x', accountId: 'x1' })],
      accounts,
    )
    expect(labels.a).toBe('Slack')
    expect(labels.b).toMatch(/^X/)
    expect(labels.b).not.toContain('·')
  })

  it('falls back to the network for an account it cannot name', () => {
    const labels = versionLabels(
      [post({ id: 'a', platform: 'slack', accountId: 's1' }), post({ id: 'b', platform: 'slack', accountId: 'gone' })],
      accounts,
    )
    expect(labels).toEqual({ a: 'Slack · test', b: 'Slack' })
  })
})

describe('readBatchAnswer', () => {
  it('counts moved, held and refused posts with the first reason', () => {
    expect(
      readBatchAnswer({
        success: true,
        results: [
          { postId: 'a', success: true },
          { postId: 'b', success: true, status: 'pending_approval' },
          { postId: 'c', success: false, error: 'Slack is not connected' },
          { postId: 'd', success: false },
        ],
      }),
    ).toEqual({ done: 1, held: 1, failed: 2, reason: 'Slack is not connected' })
  })

  it('reads a body with no results as nothing done', () => {
    expect(readBatchAnswer({ error: 'nope' })).toEqual({ done: 0, held: 0, failed: 0, reason: null })
    expect(readBatchAnswer(null)).toEqual({ done: 0, held: 0, failed: 0, reason: null })
  })
})

/**
 * Publish now on the details page sends every version still to go out, as
 * Schedule does (#3353): before, it sent only the version on screen and a post
 * for several networks went out half published.
 */
describe('versionsToPublish', () => {
  const NOW = new Date('2026-11-25T10:00:00Z')
  const ahead = new Date('2026-11-26T12:00:00Z')

  it('sends every version, draft or scheduled, the one on screen first', () => {
    const shown = post({ id: 'a', platform: 'linkedin', status: 'scheduled', scheduledFor: ahead })
    const draft = post({ id: 'b', platform: 'x' })
    const scheduled = post({ id: 'c', platform: 'threads', status: 'scheduled', scheduledFor: ahead })
    expect(versionsToPublish(shown, [draft, shown, scheduled], NOW).map((v) => v.id)).toEqual(['a', 'b', 'c'])
  })

  it('skips a version already published, failed, held for approval or publishing', () => {
    const shown = post({ id: 'a', platform: 'linkedin', status: 'scheduled', scheduledFor: ahead })
    const published = post({ id: 'b', platform: 'threads', status: 'published', platformStatus: { threads: 'success' } } as Partial<ScheduledPost>)
    const failed = post({ id: 'c', platform: 'bluesky', status: 'failed', platformStatus: { bluesky: 'failed' } } as Partial<ScheduledPost>)
    const held = post({ id: 'd', platform: 'x', status: 'pending_approval' } as Partial<ScheduledPost>)
    const goingOut = post({ id: 'e', platform: 'slack', status: 'scheduled', scheduledFor: new Date('2026-11-25T09:59:00Z') })
    const draft = post({ id: 'f', platform: 'mastodon' })
    expect(versionsToPublish(shown, [shown, published, failed, held, goingOut, draft], NOW).map((v) => v.id)).toEqual(['a', 'f'])
  })

  it('is the post alone without other versions, and nothing from a published one', () => {
    const only = post({ id: 'a' })
    expect(versionsToPublish(only, [only], NOW).map((v) => v.id)).toEqual(['a'])
    const published = post({ id: 'b', status: 'published', platform: 'x', platformStatus: { x: 'success' } } as Partial<ScheduledPost>)
    expect(versionsToPublish(published, [published, only], NOW)).toEqual([])
  })
})

describe('readBatchByVersion', () => {
  const labels = { a: 'LinkedIn', b: 'Slack · test', c: 'Slack · Polynode', d: 'X' }

  it('names each version sent, held and refused with its own reason', () => {
    const answer = readBatchByVersion(
      {
        success: true,
        results: [
          { postId: 'a', success: true },
          { postId: 'b', success: false, error: 'Over the 4000-character limit', code: 'over_character_limit' },
          { postId: 'c', success: true },
          { postId: 'd', success: true, status: 'pending_approval' },
        ],
      },
      ['a', 'b', 'c', 'd'],
      labels,
    )
    expect(answer).toEqual({
      sent: ['LinkedIn', 'Slack · Polynode'],
      sentIds: ['a', 'c'],
      held: ['X'],
      refused: [{ label: 'Slack · test', reason: 'Over the 4000-character limit' }],
    })
  })

  it('counts a version the answer leaves out, or a whole refused call, as refused', () => {
    expect(readBatchByVersion({ success: true, results: [{ postId: 'a', success: true }] }, ['a', 'b'], labels).refused).toEqual([
      { label: 'Slack · test', reason: null },
    ])
    expect(readBatchByVersion({ error: 'Unauthorized' }, ['a'], labels)).toEqual({
      sent: [],
      sentIds: [],
      held: [],
      refused: [{ label: 'LinkedIn', reason: null }],
    })
  })
})
