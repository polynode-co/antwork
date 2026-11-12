/**
 * The approvals UI's pure half (Agency): how a held post reads in every list,
 * how the "To approve" queue groups and orders, and how the browser reads the
 * decision route's answers, the "time has passed" refusal above all.
 */
import type { ScheduledPost } from '@/types/database'
import { getPostOverallStatus } from '@/components/posts/shared/table-utils'
import { isAwaitingApproval } from '@/components/posts/shared/post-groups'
import { buildSections, needsYou, sectionFor } from '@/components/posts/shared/post-sections'
import {
  approvalDate,
  heldForApproval,
  intentHasPassed,
  latestRequest,
  readDecisionResponse,
} from '@/components/posts/shared/approval'
import { accessFrom } from '@/hooks/use-workspace-access'

const NOW = new Date('2026-10-28T12:00:00Z')
const at = (iso: string) => new Date(iso)

function post(over: Partial<ScheduledPost> & { id: string }): ScheduledPost {
  return {
    workspaceId: 'ws',
    ownerId: 'owner',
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

const held = (id: string, intentAt: string | null, over: Partial<ScheduledPost> = {}) =>
  post({
    id,
    status: 'pending_approval',
    scheduledFor: intentAt ? at(intentAt) : NOW,
    approval: {
      state: 'pending',
      requestedAt: at('2026-10-28T10:00:00Z'),
      requestedBy: 'editor',
      intent: intentAt ? { kind: 'at', at: intentAt } : { kind: 'now' },
    },
    ...over,
  })

describe('status mapping', () => {
  it('reads a held post as pending_approval, never as scheduled', () => {
    expect(getPostOverallStatus(held('p', '2026-10-30T09:00:00Z'))).toBe('pending_approval')
  })

  it('reads a status it does not know as unknown, not scheduled', () => {
    const odd = post({ id: 'x', status: 'publishing' as ScheduledPost['status'] })
    expect(getPostOverallStatus(odd)).toBe('unknown')
  })

  it('keeps the platform result deciding the sent states', () => {
    expect(getPostOverallStatus(post({ id: 's' }))).toBe('scheduled')
    expect(getPostOverallStatus(post({ id: 'd', status: 'draft' }))).toBe('draft')
    expect(
      getPostOverallStatus(
        post({ id: 'f', status: 'failed', platformStatus: { linkedin: { status: 'failed', errorMessage: 'no' } } } as Partial<ScheduledPost> & { id: string })
      )
    ).toBe('failed')
  })

  it('reads a sent post with no platform by its own status', () => {
    expect(getPostOverallStatus(post({ id: 'p', status: 'published', platform: undefined }))).toBe('success')
    expect(getPostOverallStatus(post({ id: 'f', status: 'failed', platform: undefined }))).toBe('failed')
  })
})

describe('a held post in the Posts list', () => {
  it('lands in Needs you, and in its date section with its time', () => {
    expect(needsYou(held('p', '2026-12-30T09:00:00Z'))).toBe(true)
    expect(needsYou(post({ id: 's' }))).toBe(false)
    expect(sectionFor(held('p', '2026-12-30T09:00:00Z'), NOW)).toBe('later')
  })

  it('keeps a post together when one version waits for approval', () => {
    const rows = [
      { post: post({ id: 'm1', campaignId: 'c1', scheduledFor: at('2026-11-20T09:00:00Z') }) },
      { post: held('m2', '2026-11-20T09:00:00Z', { campaignId: 'c1' }) },
    ]
    const sections = buildSections(rows, NOW)
    expect(sections).toHaveLength(1)
    expect(sections[0].entries.map((e) => e.version)).toEqual([false, true])
  })

  it('reads held posts as awaiting approval, nothing else', () => {
    expect(isAwaitingApproval(held('a', '2026-10-29T09:00:00Z'))).toBe(true)
    expect(isAwaitingApproval(post({ id: 'sched' }))).toBe(false)
  })
})

describe('reading a held post', () => {
  it('knows when the asked-for time has passed, and that "now" never does', () => {
    expect(intentHasPassed(held('past', '2026-10-28T09:00:00Z'), NOW)).toBe(true)
    expect(intentHasPassed(held('future', '2026-10-29T09:00:00Z'), NOW)).toBe(false)
    expect(intentHasPassed(held('now', null), NOW)).toBe(false)
    // Only a held post asks: an approved one already went its way.
    expect(intentHasPassed({ ...held('done', '2026-10-28T09:00:00Z'), status: 'scheduled' }, NOW)).toBe(false)
  })

  it('reads approval dates in every shape the list hands over', () => {
    const iso = '2026-10-28T10:00:00.000Z'
    expect(approvalDate({ toDate: () => new Date(iso) })?.toISOString()).toBe(iso)
    expect(approvalDate({ seconds: Date.parse(iso) / 1000 })?.toISOString()).toBe(iso)
    expect(approvalDate({ _seconds: Date.parse(iso) / 1000 })?.toISOString()).toBe(iso)
    expect(approvalDate(iso)?.toISOString()).toBe(iso)
    expect(approvalDate('not a date')).toBeNull()
    expect(approvalDate(undefined)).toBeNull()
  })

  it('finds the latest request for the bar', () => {
    const a = held('a', null)
    const b = held('b', null, {
      approval: { state: 'pending', requestedAt: at('2026-10-28T11:30:00Z'), requestedBy: 'e', intent: { kind: 'now' } },
    })
    expect(latestRequest([a, b])?.toISOString()).toBe('2026-10-28T11:30:00.000Z')
    expect(latestRequest([])).toBeNull()
  })
})

describe('the decision route, as the browser reads it', () => {
  it('reads an approval that scheduled, and one that published', () => {
    expect(
      readDecisionResponse(200, { success: true, decision: 'approve', sent: 'scheduled', at: '2026-10-30T09:00:00.000Z' }, 'approve')
    ).toEqual({ kind: 'approved', sent: 'scheduled', at: at('2026-10-30T09:00:00.000Z') })
    expect(readDecisionResponse(200, { success: true, sent: 'published_now', at: '2026-10-28T12:00:00.000Z' }, 'approve')).toMatchObject({
      kind: 'approved',
      sent: 'published_now',
    })
    expect(readDecisionResponse(200, { success: true, decision: 'changes' }, 'changes')).toEqual({ kind: 'changes_sent' })
  })

  it('turns the "time has passed" refusal into the publish-now-or-pick-a-time choice', () => {
    expect(
      readDecisionResponse(400, { code: 'invalid_time', reason: 'past', error: 'Pick a time in the future, or publish it now.' }, 'approve')
    ).toEqual({ kind: 'needs_time' })
    expect(readDecisionResponse(400, { code: 'invalid_time', reason: 'too_far' }, 'approve')).toEqual({ kind: 'too_far' })
  })

  it('reads someone else answering first as a stale list', () => {
    expect(readDecisionResponse(409, { code: 'not_pending', status: 'scheduled' }, 'approve')).toEqual({ kind: 'stale' })
    expect(readDecisionResponse(404, { code: 'not_found' }, 'changes')).toEqual({ kind: 'stale' })
  })

  it('keeps the send refusal and its words, and reads a 403 as forbidden', () => {
    expect(readDecisionResponse(409, { code: 'daily_cap_reached', error: 'Daily cap reached.' }, 'approve')).toEqual({
      kind: 'refused',
      code: 'daily_cap_reached',
      message: 'Daily cap reached.',
    })
    expect(readDecisionResponse(403, { code: 'forbidden' }, 'approve')).toEqual({ kind: 'forbidden' })
    expect(readDecisionResponse(500, null, 'approve')).toEqual({ kind: 'refused', code: null, message: null })
  })

  it('tells a held update from a scheduled one', () => {
    expect(heldForApproval({ success: true, postId: 'p', status: 'pending_approval' })).toBe(true)
    expect(heldForApproval({ success: true, postId: 'p', cloudTaskName: 't' })).toBe(false)
    expect(heldForApproval(null)).toBe(false)
  })
})

describe('who is offered the review actions and the switch', () => {
  it('owners and admins decide on Agency; editors do not', () => {
    const agency = { rolesOn: true, approvalsOn: true }
    expect(accessFrom({ ...agency, viewerRole: 'owner' })).toMatchObject({ canDecide: true, canEditSettings: true })
    expect(accessFrom({ ...agency, viewerRole: 'admin' })).toMatchObject({ canDecide: true, canEditSettings: true })
    expect(accessFrom({ ...agency, viewerRole: 'editor' })).toMatchObject({ canDecide: false, canEditSettings: false })
  })

  it('nobody decides without approvals on the plan', () => {
    expect(accessFrom({ viewerRole: 'owner', rolesOn: false, approvalsOn: false })).toMatchObject({
      canDecide: false,
      canEditSettings: true,
    })
    expect(accessFrom(null)).toBeNull()
  })
})
