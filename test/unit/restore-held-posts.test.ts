/**
 * An upgrade puts back what the drop to Free held: a held draft still ahead
 * is scheduled again at its own time; one whose time passed stays a draft;
 * one on an account the plan still pauses keeps its mark for a later upgrade;
 * a commit refusal is counted, not reported; drafts never held are untouched.
 */

class FakeTimestamp {
  constructor(private readonly ms: number) {}
  static fromMillis(ms: number) {
    return new FakeTimestamp(ms)
  }
  toMillis() {
    return this.ms
  }
}

const NOW = Date.parse('2026-11-13T10:00:00Z')
const at = (iso: string) => FakeTimestamp.fromMillis(Date.parse(iso))

type Draft = { id: string; accountId: string; scheduledFor: FakeTimestamp; trialHeldAt?: FakeTimestamp }
let drafts: Draft[] = []
let pausedAccounts = new Set<string>()
const scheduled: Array<{ postId: string; at: number; surface: string }> = []
const unmarked: string[] = []
const reports: unknown[] = []
const events: Array<{ event: string; props: Record<string, unknown> }> = []
let refuseIds = new Set<string>()

jest.mock('firebase-admin/firestore', () => ({
  get Timestamp() {
    return FakeTimestamp
  },
  FieldValue: { delete: () => '__delete__' },
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'social_accounts') {
        return {
          doc: (id: string) => ({
            get: async () => ({
              id,
              exists: true,
              data: () => ({ billingState: pausedAccounts.has(id) ? 'paused' : 'billable' }),
            }),
          }),
        }
      }
      const query = {
        where: () => query,
        get: async () => ({
          docs: drafts.map((d) => ({
            id: d.id,
            get: (f: string) => (d as unknown as Record<string, unknown>)[f],
            data: () => ({ ...d, workspaceId: 'ws', platform: 'instagram' }),
          })),
        }),
        doc: (id: string) => ({
          update: async (fields: Record<string, unknown>) => {
            if (fields.trialHeldAt === '__delete__') unmarked.push(id)
          },
        }),
      }
      return query
    },
  }),
}))
jest.mock('@/lib/server-analytics', () => ({
  captureServer: async (_id: string, event: string, props: Record<string, unknown>) => {
    events.push({ event, props })
  },
}))
jest.mock('@/lib/server-error-reporting', () => ({
  reportServerError: async (error: unknown) => {
    reports.push(error)
  },
}))
jest.mock('@/lib/posts/daily-cap', () => {
  class DailyCapRefusal extends Error {}
  return { DailyCapRefusal }
})
jest.mock('@/lib/posts/posting-guards', () => ({ PostingGuardRefusal: class extends Error {} }))
jest.mock('@/lib/posts/commit-post', () => ({ PostQuotaExceededError: class extends Error {} }))
jest.mock('@/lib/posts/schedule-post', () => ({
  schedulePostById: async (input: { postId: string; at: Date; surface: string }) => {
    if (refuseIds.has(input.postId)) {
      const { DailyCapRefusal } = jest.requireMock('@/lib/posts/daily-cap')
      throw new DailyCapRefusal('cap')
    }
    scheduled.push({ postId: input.postId, at: input.at.getTime(), surface: input.surface })
    return { cloudTaskName: 'task' }
  },
}))

import { restoreTrialHeldPosts } from '@/lib/billing/restore-held-posts'

beforeEach(() => {
  drafts = []
  pausedAccounts = new Set()
  scheduled.length = 0
  unmarked.length = 0
  reports.length = 0
  events.length = 0
  refuseIds = new Set()
})

const held = at('2026-11-13T09:00:00Z')

it('schedules held drafts still ahead, at their own time, and clears the mark', async () => {
  drafts = [
    { id: 'a', accountId: 'acc', scheduledFor: at('2026-11-20T12:00:00Z'), trialHeldAt: held },
    { id: 'b', accountId: 'acc', scheduledFor: at('2026-12-02T12:00:00Z'), trialHeldAt: held },
    { id: 'mine', accountId: 'acc', scheduledFor: at('2026-11-21T12:00:00Z') },
  ]
  const result = await restoreTrialHeldPosts('u', NOW)
  expect(result).toEqual({ restored: 2, past: 0, stillPaused: 0, refused: 0 })
  expect(scheduled).toEqual([
    { postId: 'a', at: Date.parse('2026-11-20T12:00:00Z'), surface: 'plan_restore' },
    { postId: 'b', at: Date.parse('2026-12-02T12:00:00Z'), surface: 'plan_restore' },
  ])
  expect(unmarked.sort()).toEqual(['a', 'b'])
  expect(events).toEqual([
    { event: 'trial_held_posts_restored', props: { restored: 2, past: 0, still_paused: 0, refused: 0 } },
  ])
})

it('leaves a post whose time passed as a draft', async () => {
  drafts = [{ id: 'old', accountId: 'acc', scheduledFor: at('2026-11-13T09:59:00Z'), trialHeldAt: held }]
  expect(await restoreTrialHeldPosts('u', NOW)).toMatchObject({ restored: 0, past: 1 })
  expect(scheduled).toEqual([])
  expect(unmarked).toEqual(['old'])
})

it('keeps the mark on a post whose account the plan still pauses', async () => {
  pausedAccounts = new Set(['p'])
  drafts = [{ id: 'x', accountId: 'p', scheduledFor: at('2026-11-20T12:00:00Z'), trialHeldAt: held }]
  expect(await restoreTrialHeldPosts('u', NOW)).toMatchObject({ restored: 0, stillPaused: 1 })
  expect(scheduled).toEqual([])
  expect(unmarked).toEqual([])
})

it('counts a commit refusal without reporting it', async () => {
  refuseIds = new Set(['capped'])
  drafts = [{ id: 'capped', accountId: 'acc', scheduledFor: at('2026-11-20T12:00:00Z'), trialHeldAt: held }]
  expect(await restoreTrialHeldPosts('u', NOW)).toMatchObject({ refused: 1 })
  expect(reports).toEqual([])
  expect(unmarked).toEqual(['capped'])
})

it('does nothing, and sends nothing, when no post was held', async () => {
  drafts = [{ id: 'mine', accountId: 'acc', scheduledFor: at('2026-11-21T12:00:00Z') }]
  expect(await restoreTrialHeldPosts('u', NOW)).toEqual({ restored: 0, past: 0, stillPaused: 0, refused: 0 })
  expect(events).toEqual([])
})
