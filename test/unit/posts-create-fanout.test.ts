/**
 * `/api/posts/create` fanning out to several accounts.
 *
 * Two things are being pinned here, and the second is the reason the first
 * matters.
 *
 * **Fan-out writes N independent documents.** One request targeting three
 * accounts produces three post docs, each with its own flat `accountId` +
 * `platform` and its own Cloud Task, sharing nothing but a `campaignId`. This
 * is not the pre-2026-05-20 multi-platform document coming back: no
 * `platforms[]`, no `platformTexts`, no `cloudTaskNames` map. If a future
 * change collapses them into one doc again, the first test here fails.
 *
 * **A target fails alone.** The whole point of per-target validation is that
 * X refusing a 500-character body cannot cancel the LinkedIn post beside it,
 * and one expired token cannot cancel the three healthy accounts beside it.
 * Before this, both of those 400'd the entire request.
 *
 * And the parity tests: a single-target request must still get byte-for-byte
 * the response it got before — same status, same error copy — because the
 * compose page reads specific fields out of those bodies (`failedAccounts`,
 * `code: 'post_quota_exceeded'`) and the MCP `create_post` tool dispatches on
 * them.
 */

import { POST } from '@/app/api/posts/create/route'
import { CloudTasksService } from '@/services/cloud-tasks-service'
import { commitPost, PostQuotaExceededError } from '@/lib/posts/commit-post'
import { validateTokensForScheduledDate } from '@/lib/services/token-validation-service'
import { captureServer } from '@/lib/server-analytics'
import { EVENTS } from '@/lib/events'
import { isWorkspaceMember, workspaceBillingOwner } from '@/lib/workspace-access'

const ACCOUNTS: Record<string, { platform: string; accountName: string; workspaceId: string }> = {
  'acc-li': { platform: 'linkedin', accountName: 'Iker on LinkedIn', workspaceId: 'ws-1' },
  'acc-x': { platform: 'x', accountName: '@antwork', workspaceId: 'ws-1' },
  'acc-th': { platform: 'threads', accountName: '@antwork.io', workspaceId: 'ws-1' },
  'acc-other-ws': { platform: 'x', accountName: 'Someone else', workspaceId: 'ws-2' },
  'acc-tt': { platform: 'tiktok', accountName: '@antwork', workspaceId: 'ws-1' },
}

/** Every doc `commitPost` was asked to write, in order. */
let committed: Array<Record<string, unknown>> = []
let addedDrafts: Array<Record<string, unknown>> = []
let postSeq = 0

// These tests are about Free's window: the owner's plan schedules up to 30 days ahead.
jest.mock('@/lib/billing/analytics-access', () => ({
  ...jest.requireActual('@/lib/billing/analytics-access'),
  ownerScheduleAheadDays: jest.fn(async () => 30),
}))
jest.mock('firebase-admin/firestore', () => ({ Timestamp: { now: () => ({ __ts: 'now' }), fromDate: (d: Date) => ({ __ts: d.toISOString() }), } }))
jest.mock('@/lib/firebase-admin', () => {
  const adminDb = {
    collection: (name: string) => ({
      doc: (id: string) => ({
        id,
        collection: name,
        update: jest.fn(async () => undefined),
        get: jest.fn(async () => ({ id, exists: false, data: () => undefined })),
      }),
      add: jest.fn(async (data: Record<string, unknown>) => {
        addedDrafts.push(data)
        return { id: `draft-${++postSeq}` }
      }),
    }),
    getAll: jest.fn(async (...refs: Array<{ id: string }>) =>
      refs.map(ref => {
        const data = ACCOUNTS[ref.id]
        return { id: ref.id, exists: !!data, data: () => data }
      }),
    ),
  }
  return {
    getAdminDb: () => adminDb,
    adminDb,
  }
})

jest.mock('@/lib/api-auth', () => ({
  verifyAuthAndSubscription: jest.fn(async () => ({ userId: 'user-1' })),
}))

jest.mock('@/lib/workspace-access', () => ({
  workspaceBillingOwner: jest.fn(async (_workspaceId: string, actorId: string) => actorId),
  isWorkspaceMember: jest.fn(async () => true),
}))

jest.mock('@/lib/posts/commit-post', () => {
  class PostQuotaExceededError extends Error {
    quota: unknown
    constructor(quota: unknown) {
      super('quota')
      this.name = 'PostQuotaExceededError'
      this.quota = quota
    }
  }
  return {
    PostQuotaExceededError,
    commitPost: jest.fn(async ({ fields }: { fields: Record<string, unknown> }) => {
      committed.push(fields)
      return { postId: `post-${++postSeq}`, quota: {} }
    }),
  }
})

jest.mock('@/services/cloud-tasks-service', () => ({
  CloudTasksService: { schedulePost: jest.fn(async () => 'projects/p/locations/l/queues/q/tasks/t') },
}))

jest.mock('@/lib/services/token-validation-service', () => ({
  validateTokensForScheduledDate: jest.fn(async () => ({ errors: [], warnings: [], results: [] })),
  ensureTokensValidForScheduledDate: jest.fn(async () => ({ refreshed: 0, failed: 0, results: [] })),
}))

jest.mock('@/lib/media/media-durations', () => ({
  getMediaDurationsByUrl: jest.fn(async () => new Map()),
}))

jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(
    async (_e: unknown, _s: string, o: { body?: unknown } = {}) =>
      new Response(JSON.stringify(o.body ?? {}), { status: 500 }),
  ),
}))

const schedulePost = CloudTasksService.schedulePost as jest.Mock
const tokenCheck = validateTokensForScheduledDate as jest.Mock
const capture = captureServer as jest.Mock

const SOON = () => new Date(Date.now() + 60 * 60 * 1000).toISOString()

const post = (body: Record<string, unknown>) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  POST({ json: async () => body, headers: new Headers() } as any)

const base = (over: Record<string, unknown> = {}) => ({
  userId: 'user-1',
  workspaceId: 'ws-1',
  content: { text: 'Shipped multi-account sending today.' },
  scheduledFor: SOON(),
  status: 'scheduled',
  ...over,
})

beforeEach(() => {
  jest.clearAllMocks()
  committed = []
  addedDrafts = []
  postSeq = 0
  tokenCheck.mockResolvedValue({ errors: [], warnings: [], results: [] })
  schedulePost.mockResolvedValue('projects/p/locations/l/queues/q/tasks/t')
})

describe('workspace membership', () => {
  it('403s, writing nothing, when the caller is not a member of the workspace', async () => {
    ;(isWorkspaceMember as jest.Mock).mockResolvedValueOnce(false)
    const res = await post(base({ accountId: 'acc-li' }))
    expect(res.status).toBe(403)
    expect(isWorkspaceMember).toHaveBeenCalledWith('user-1', expect.any(String))
    expect(committed).toHaveLength(0)
    expect(schedulePost).not.toHaveBeenCalled()
  })
})

describe('single account — the contract that already existed', () => {
  it('writes one post, binds it flat, and reports no campaign', async () => {
    const res = await post(base({ accountId: 'acc-li' }))
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(json.success).toBe(true)
    expect(json.postId).toBe('post-1')
    expect(json.campaignId).toBeUndefined()
    expect(committed).toHaveLength(1)
    expect(committed[0]).toMatchObject({ accountId: 'acc-li', platform: 'linkedin' })
    expect(committed[0].campaignId).toBeUndefined()
    expect(schedulePost).toHaveBeenCalledTimes(1)
  })

  it('still accepts the single-element platforms[] shape', async () => {
    const res = await post(base({ platforms: ['acc-x'] }))
    expect((await res.json()).success).toBe(true)
    expect(committed[0]).toMatchObject({ accountId: 'acc-x', platform: 'x' })
  })

  it('400s with the original copy when its only target is over the limit', async () => {
    const res = await post(base({ accountId: 'acc-x', content: { text: 'x'.repeat(400) } }))
    const json = await res.json()

    expect(res.status).toBe(400)
    expect(json.error).toContain('@antwork')
    // A machine code beside the prose, so the composer's client_flow_failed
    // says which refusal it was (2026-10-31: none named).
    expect(json.code).toBe('text_too_long')
    expect(committed).toHaveLength(0)
    expect(schedulePost).not.toHaveBeenCalled()
  })

  it('400s with failedAccounts when its only token is dead', async () => {
    tokenCheck.mockResolvedValue({
      errors: ['LinkedIn needs reconnecting'],
      warnings: [],
      results: [{ accountId: 'acc-li', accountName: 'Iker on LinkedIn', platform: 'linkedin', isValid: false, error: 'expired' }],
    })

    const res = await post(base({ accountId: 'acc-li' }))
    const json = await res.json()

    expect(res.status).toBe(400)
    expect(json.error).toBe('One or more social accounts need to be reconnected')
    expect(json.failedAccounts).toEqual([
      expect.objectContaining({ accountId: 'acc-li', platform: 'linkedin' }),
    ])
    expect(committed).toHaveLength(0)
  })
})

describe('fan-out', () => {
  it('writes one independent document per account under a shared campaign', async () => {
    const res = await post(base({ accountIds: ['acc-li', 'acc-x', 'acc-th'] }))
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(json.success).toBe(true)
    expect(committed).toHaveLength(3)
    expect(schedulePost).toHaveBeenCalledTimes(3)

    // One campaign, shared by all three.
    expect(typeof json.campaignId).toBe('string')
    expect(new Set(committed.map(c => c.campaignId))).toEqual(new Set([json.campaignId]))

    // Each doc is bound to exactly one account. This is the assertion that
    // fails if anyone reintroduces a multi-platform document.
    expect(committed.map(c => [c.accountId, c.platform])).toEqual([
      ['acc-li', 'linkedin'],
      ['acc-x', 'x'],
      ['acc-th', 'threads'],
    ])
    for (const doc of committed) {
      expect(doc).not.toHaveProperty('platforms')
      expect(doc).not.toHaveProperty('platformTexts')
      expect(doc).not.toHaveProperty('cloudTaskNames')
    }

    // Results come back in the order the caller sent them.
    expect(json.posts.map((p: { ref: string; status: string }) => [p.ref, p.status])).toEqual([
      ['acc-li', 'queued'],
      ['acc-x', 'queued'],
      ['acc-th', 'queued'],
    ])
  })

  it('gives each account its own copy when one is tailored', async () => {
    await post(
      base({
        accountIds: ['acc-li', 'acc-x'],
        content: { text: 'The long version, written for LinkedIn.' },
        texts: { 'acc-x': 'The punchy version.' },
      }),
    )

    expect(committed).toHaveLength(2)
    expect((committed[0].content as { text: string }).text).toBe('The long version, written for LinkedIn.')
    expect((committed[1].content as { text: string }).text).toBe('The punchy version.')
  })

  it('lets one account fail without taking the others down', async () => {
    const res = await post(
      base({ accountIds: ['acc-li', 'acc-x', 'acc-th'], content: { text: 'x'.repeat(400) } }),
    )
    const json = await res.json()

    // 400 characters is fine on LinkedIn and Threads, over the limit on X.
    expect(res.status).toBe(200)
    expect(json.success).toBe(true)
    expect(committed.map(c => c.accountId)).toEqual(['acc-li', 'acc-th'])
    expect(schedulePost).toHaveBeenCalledTimes(2)

    const rejected = json.posts.find((p: { ref: string }) => p.ref === 'acc-x')
    expect(rejected).toMatchObject({ status: 'rejected', reason: 'text_too_long' })
    expect(rejected.error).toContain('@antwork')
  })

  it('keeps the healthy accounts when one token is dead', async () => {
    tokenCheck.mockResolvedValue({
      errors: ['LinkedIn needs reconnecting'],
      warnings: [],
      results: [
        { accountId: 'acc-li', accountName: 'Iker on LinkedIn', platform: 'linkedin', isValid: false, error: 'expired' },
        { accountId: 'acc-x', accountName: '@antwork', platform: 'x', isValid: true },
      ],
    })

    const res = await post(base({ accountIds: ['acc-li', 'acc-x'] }))
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(committed.map(c => c.accountId)).toEqual(['acc-x'])
    expect(json.posts.find((p: { ref: string }) => p.ref === 'acc-li')).toMatchObject({
      status: 'rejected',
      reason: 'token_invalid',
    })
  })

  it('rejects an account belonging to another workspace instead of writing an unbound post', async () => {
    const res = await post(base({ accountIds: ['acc-li', 'acc-other-ws'] }))
    const json = await res.json()

    expect(committed.map(c => c.accountId)).toEqual(['acc-li'])
    expect(json.posts.find((p: { ref: string }) => p.ref === 'acc-other-ws')).toMatchObject({
      status: 'rejected',
      reason: 'account_unresolved',
    })
  })

  it('400s when every target fails, in the shape a single target would have', async () => {
    const res = await post(
      base({ accountIds: ['acc-x'], content: { text: 'x'.repeat(400) } }),
    )
    expect(res.status).toBe(400)
    expect(committed).toHaveLength(0)
  })

  it('gives each post only its own platformMetadata', async () => {
    await post(
      base({
        accountIds: ['acc-li', 'acc-x'],
        platformMetadata: { 'acc-li': { foo: 1 }, 'acc-x': { bar: 2 } },
      }),
    )

    expect(committed[0].platformMetadata).toEqual({ 'acc-li': { foo: 1 } })
    expect(committed[1].platformMetadata).toEqual({ 'acc-x': { bar: 2 } })
  })

  it("gives each post only its own platform's userTags", async () => {
    const liMention = { username: 'Acme', platform: 'linkedin', platformId: 'urn:li:organization:1', type: 'mention' }
    const anywhere = { username: 'everyone' }
    await post(
      base({
        accountIds: ['acc-li', 'acc-x'],
        content: { text: 'Hi @Acme', userTags: [liMention, anywhere] },
      }),
    )

    expect((committed[0].content as { userTags?: unknown }).userTags).toEqual([liMention, anywhere])
    expect((committed[1].content as { userTags?: unknown }).userTags).toEqual([anywhere])
  })

  it('drops userTags entirely from a target none of them apply to', async () => {
    const liMention = { username: 'Acme', platform: 'linkedin', platformId: 'urn:li:organization:1', type: 'mention' }
    await post(base({ accountIds: ['acc-li', 'acc-x'], status: 'draft', content: { text: 'Hi @Acme', userTags: [liMention] } }))

    expect((addedDrafts[0].content as { userTags?: unknown }).userTags).toEqual([liMention])
    expect(addedDrafts[1].content).not.toHaveProperty('userTags')
  })

  it('emits post_scheduled once per post, each carrying the campaign', async () => {
    const res = await post(base({ accountIds: ['acc-li', 'acc-x'] }))
    const { campaignId } = await res.json()

    const scheduled = capture.mock.calls.filter(c => c[1] === EVENTS.POST_SCHEDULED)
    expect(scheduled).toHaveLength(2)
    expect(scheduled.map(c => c[2].platform)).toEqual(['linkedin', 'x'])
    for (const call of scheduled) {
      expect(call[2].campaign_id).toBe(campaignId)
    }
  })

  it('writes one draft document per account and never touches the quota', async () => {
    const res = await post(base({ accountIds: ['acc-li', 'acc-x'], status: 'draft' }))
    const json = await res.json()

    expect(json.success).toBe(true)
    expect(addedDrafts).toHaveLength(2)
    expect(committed).toHaveLength(0)
    expect(schedulePost).not.toHaveBeenCalled()
  })
})

/**
 * The four single-target responses the compose page and the MCP tool dispatch
 * on, none of which were pinned before. They are characterised here ahead of
 * the `create-posts.ts` extraction so the refactor has something to be checked
 * against: each one is a specific status and body shape that a caller reads
 * fields out of, and each is produced by a mid-write failure rather than by
 * validation, which is the part of the route hardest to move safely.
 */
describe('fan-out where every target is refused after validation', () => {
  it('stays 200 with per-target posts, and says why at the top', async () => {
    const quotaError = () =>
      new (PostQuotaExceededError as new (q: unknown) => Error)({
        plan: 'free',
        used: 30,
        limit: 30,
        cycle: { start: new Date('2026-09-01'), end: new Date('2026-10-01') },
      })
    ;(commitPost as jest.Mock).mockRejectedValueOnce(quotaError()).mockRejectedValueOnce(quotaError())

    const res = await post(base({ accountIds: ['acc-li', 'acc-x'] }))
    const json = await res.json()

    // 2026-10-17: the composer got `success: false` with no `error`, showed
    // "Failed to create post" and filed it as a defect.
    expect(res.status).toBe(200)
    expect(json.success).toBe(false)
    expect(json.posts.every((p: { status: string }) => p.status !== 'queued')).toBe(true)
    // Two identical refusals read as one sentence, not the same one twice.
    expect(json.error).toBe(
      "You've used all 30 posts on the free plan for this cycle. Upgrade, or delete a scheduled post to free a slot.",
    )
    // One shared reason is the code; mixed reasons would be no_targets_accepted.
    expect(json.code).toBe('quota_exceeded')
  })
})

describe('single-target failure shapes', () => {
  it('429s with the quota code, counts and cycle end when the plan is spent', async () => {
    ;(commitPost as jest.Mock).mockRejectedValueOnce(
      new (PostQuotaExceededError as new (q: unknown) => Error)({
        plan: 'free',
        used: 30,
        limit: 30,
        cycle: { start: new Date('2026-09-01'), end: new Date('2026-10-01') },
      }),
    )

    const res = await post(base({ accountId: 'acc-li' }))
    const json = await res.json()

    expect(res.status).toBe(429)
    expect(json.code).toBe('post_quota_exceeded')
    expect(json.used).toBe(30)
    expect(json.limit).toBe(30)
    expect(json.cycleEnd).toBe(new Date('2026-10-01').toISOString())
    expect(schedulePost).not.toHaveBeenCalled()
  })

  it('500s with the post id when Cloud Tasks refuses its only target', async () => {
    schedulePost.mockRejectedValueOnce(new Error('queue unavailable'))

    const res = await post(base({ accountId: 'acc-li' }))
    const json = await res.json()

    // The post exists and is permanently dead — the caller needs the id to
    // show it, which is why this is not a bare 500.
    expect(res.status).toBe(500)
    expect(json.error).toBe('Post created but failed to schedule task')
    expect(json.postId).toBe('post-1')
    expect(json.details).toBe('queue unavailable')
    expect(committed).toHaveLength(1)
  })

  it('400s before writing anything when the schedule is past the 30-day horizon', async () => {
    const res = await post(
      base({
        accountId: 'acc-li',
        scheduledFor: new Date(Date.now() + 40 * 24 * 60 * 60 * 1000).toISOString(),
      }),
    )
    const json = await res.json()

    expect(res.status).toBe(400)
    expect(json.error).toBe('On Free, posts can be scheduled up to 30 days ahead. Upgrade to schedule any time.')
    expect(json.code).toBe('scheduled_for_too_far')
    expect(committed).toHaveLength(0)
  })

  it('400s when its only target is a bare platform name with no account behind it', async () => {
    // `platforms: ['linkedin']` is the legacy shape: it passes validation but
    // binds to nothing, so the post is written and then cannot be dispatched.
    const res = await post(base({ platforms: ['linkedin'] }))
    const json = await res.json()

    expect(res.status).toBe(400)
    expect(json.error).toBe('Cannot schedule: post is not bound to a connected social account.')
    expect(committed).toHaveLength(1)
    expect(committed[0].accountId).toBeUndefined()
    expect(schedulePost).not.toHaveBeenCalled()
  })
})

describe('the dispatch guards (dispatch-guards.ts), after the checks above', () => {
  const VIDEO = 'https://firebasestorage.googleapis.com/v0/b/bkt/o/workspaces%2Fws-1%2Fmedia%2Fclip.mp4?alt=media'

  it('refuses a TikTok post with no audience chosen, alone, and keeps the LinkedIn one', async () => {
    const res = await post(base({ accountIds: ['acc-tt', 'acc-li'], content: { text: 'Launch clip', mediaUrls: [VIDEO] } }))
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(committed.map(c => c.accountId)).toEqual(['acc-li'])
    expect(json.posts.find((p: { ref: string }) => p.ref === 'acc-tt')).toMatchObject({
      status: 'rejected',
      reason: 'tiktok_privacy_required',
    })
  })

  it('lets it through once the audience is set', async () => {
    const res = await post(
      base({
        accountIds: ['acc-tt'],
        content: { text: 'Launch clip', mediaUrls: [VIDEO] },
        platformMetadata: { 'acc-tt': { privacyLevel: 'PUBLIC_TO_EVERYONE' } },
      }),
    )
    expect(res.status).toBe(200)
    expect(committed.map(c => c.accountId)).toEqual(['acc-tt'])
  })

  it('counts hashtags the publisher folds in against the limit', async () => {
    // 270 characters pass X's own check; the tags make it 280+ once folded.
    const res = await post(
      base({ accountIds: ['acc-x', 'acc-li'], content: { text: 'x'.repeat(270), hashtags: ['launch', 'shipping'] } }),
    )
    const json = await res.json()
    expect(committed.map(c => c.accountId)).toEqual(['acc-li'])
    expect(json.posts.find((p: { ref: string }) => p.ref === 'acc-x')).toMatchObject({
      status: 'rejected',
      reason: 'text_too_long',
    })
  })

  it('does not run for drafts', async () => {
    const res = await post(
      base({ accountIds: ['acc-tt'], content: { text: 'Launch clip', mediaUrls: [VIDEO] }, status: 'draft', isDraft: true }),
    )
    expect(res.status).toBe(200)
  })
})

describe('a member posting in a workspace someone else owns', () => {
  it('bills the workspace owner and records the member as the author', async () => {
    // Members are free: the post carries the owner's quota, and `createdBy`
    // says who wrote it.
    ;(workspaceBillingOwner as jest.Mock).mockResolvedValueOnce('owner-1')
    const res = await post(base({ accountId: 'acc-li' }))

    expect(res.status).toBe(200)
    expect(commitPost).toHaveBeenCalledWith(expect.objectContaining({ ownerId: 'owner-1' }))
    expect(committed[0]).toMatchObject({ ownerId: 'owner-1', createdBy: 'user-1', updatedBy: 'user-1' })
  })
})
