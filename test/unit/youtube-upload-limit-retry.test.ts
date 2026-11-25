/**
 * A YouTube channel at its own daily upload limit (400 `uploadLimitExceeded`,
 * #3385). It used to classify as `fix` (the advice matched none of the `wait`
 * words, so the 400 fell to the generic rule) and stayed retryable: on
 * 2026-11-25 three videos of one channel were retried by hand within minutes
 * and failed again each time. Now it is a `wait`, and every retry surface
 * refuses it for 24 hours with the advice and the earliest time to schedule
 * for, without queueing anything that would call YouTube.
 */

import { POST as webRetry } from '@/app/api/posts/retry/route'
import { POST as agentRetry } from '@/app/api/internal/workspace/[workspaceId]/retry-post/route'
import { sendStoredPost } from '@/lib/api-v1/send'
import { CloudTasksService } from '@/services/cloud-tasks-service'
import { commitPost } from '@/lib/posts/commit-post'
import { failureKind } from '@/lib/posts/failure-kind'
import { parsePlatformError } from '@/lib/platforms/common/error-parser'
import {
  YOUTUBE_UPLOAD_LIMIT_HOLD_MS,
  youtubeUploadLimitHold,
  youtubeUploadLimitRefusal,
} from '@/lib/posts/youtube-upload-limit'

let stored: Record<string, unknown> | undefined
const update = jest.fn()
const get = jest.fn(async () => ({ id: 'post-1', exists: !!stored, data: () => stored, ref: { update } }))
const doc = jest.fn(() => ({ get, update }))

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({ collection: jest.fn(() => ({ doc })) })),
}))
jest.mock('firebase-admin/firestore', () => ({
  FieldValue: { delete: () => '__delete__' },
  Timestamp: { now: () => 'now', fromDate: (d: Date) => d },
}))
jest.mock('@/lib/api-auth', () => ({ verifyAuthAndSubscription: jest.fn(async () => ({ userId: 'user-1' })) }))
jest.mock('@/lib/workspace-access', () => ({
  workspaceBillingOwner: jest.fn(async (_w: string, actorId: string) => actorId),
  isWorkspaceMember: jest.fn(async () => true),
}))
jest.mock('@/lib/mcp/internal-actor', () => ({ internalActorRefusal: jest.fn(async () => null) }))
jest.mock('@/lib/posts/account-guard', () => ({
  accountDispatchRefusal: jest.fn(async () => null),
  accountIssues: jest.fn(async () => []),
  resumeCheckoutUrl: jest.fn(() => 'https://antwork.test/connections'),
  postAccountId: jest.fn(() => 'acc-1'),
}))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => 'agent') }))
// The platform rules have their own suites; a video post passes them here.
jest.mock('@/lib/posts/dispatch-guards', () => ({ dispatchRefusal: jest.fn(async () => null) }))
jest.mock('@/lib/posts/commit-post', () => ({
  commitPost: jest.fn(),
  PostQuotaExceededError: class extends Error {},
  quotaRefusalPayload: jest.fn(),
}))
jest.mock('@/services/cloud-tasks-service', () => ({
  CloudTasksService: { schedulePost: jest.fn(async () => 'task-2'), cancelScheduledPost: jest.fn() },
}))
jest.mock('@/lib/webhooks/emit', () => ({ emitPostEvent: jest.fn() }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })),
}))

const CHANNEL_LIMIT =
  'YouTube API error (400): {"error":{"code":400,"message":"The user has exceeded the number of videos they may upload.","errors":[{"domain":"youtube.video","reason":"uploadLimitExceeded","message":"The user has exceeded the number of videos they may upload."}]}}'
const PROJECT_QUOTA =
  "YouTube API error (429): Quota exceeded for quota metric 'Video Uploads' and limit 'Video Uploads per day' of service 'youtube.googleapis.com'"

const HOUR = 60 * 60 * 1000

/** A failed YouTube post whose last failure was `message`, `agoMs` ago. */
function failedPost(message: string, agoMs: number, now = Date.now()): Record<string, unknown> {
  const parsed = parsePlatformError(new Error(message), 'youtube')
  return {
    workspaceId: 'ws-1',
    ownerId: 'user-1',
    platform: 'youtube',
    accountId: 'acc-1',
    status: 'failed',
    content: { text: 'A video' },
    platformStatus: {
      youtube: {
        status: 'failed',
        statusCode: parsed.statusCode,
        errorMessage: parsed.errorMessage,
        actionableAdvice: parsed.actionableAdvice,
        failedAt: new Date(now - agoMs),
      },
    },
    updatedAt: new Date(now - agoMs),
  }
}

describe('failureKind for the channel upload limit', () => {
  it('is a wait, not a fix', () => {
    expect(failureKind('youtube', parsePlatformError(new Error(CHANNEL_LIMIT), 'youtube'))).toBe('wait')
  })

  it('does not depend on the advice wording', () => {
    expect(failureKind('youtube', { statusCode: 400, errorMessage: CHANNEL_LIMIT, actionableAdvice: 'Something else entirely.' })).toBe('wait')
  })

  it("leaves Antwork's project quota as ours", () => {
    expect(failureKind('youtube', parsePlatformError(new Error(PROJECT_QUOTA), 'youtube'))).toBe('ours')
  })
})

describe('youtubeUploadLimitHold', () => {
  const now = new Date('2026-11-25T12:00:00Z')

  it('holds a post that met the limit less than 24 hours ago, until 24 hours after', () => {
    const hold = youtubeUploadLimitHold(failedPost(CHANNEL_LIMIT, 2 * HOUR, now.getTime()), now)
    expect(hold).not.toBeNull()
    expect(hold!.earliestAt.toISOString()).toBe(new Date(now.getTime() - 2 * HOUR + YOUTUBE_UPLOAD_LIMIT_HOLD_MS).toISOString())
    expect(hold!.advice).toMatch(/limits how many videos a channel can upload/)
  })

  it('lets it through once 24 hours have passed', () => {
    expect(youtubeUploadLimitHold(failedPost(CHANNEL_LIMIT, 24 * HOUR + 1, now.getTime()), now)).toBeNull()
  })

  it("falls back to the post's updatedAt for a failure stored before failedAt existed", () => {
    const post = failedPost(CHANNEL_LIMIT, HOUR, now.getTime())
    delete ((post.platformStatus as Record<string, Record<string, unknown>>).youtube).failedAt
    expect(youtubeUploadLimitHold(post, now)).not.toBeNull()
  })

  it('reads a Firestore Timestamp', () => {
    const post = failedPost(CHANNEL_LIMIT, 0, now.getTime())
    ;(post.platformStatus as Record<string, Record<string, unknown>>).youtube.failedAt = { toDate: () => new Date(now.getTime() - HOUR) }
    expect(youtubeUploadLimitHold(post, now)?.failedAt.toISOString()).toBe(new Date(now.getTime() - HOUR).toISOString())
  })

  it('ignores other failures, other platforms and posts that are no longer failed', () => {
    expect(youtubeUploadLimitHold(failedPost(PROJECT_QUOTA, HOUR, now.getTime()), now)).toBeNull()
    expect(youtubeUploadLimitHold({ ...failedPost(CHANNEL_LIMIT, HOUR, now.getTime()), status: 'scheduled' }, now)).toBeNull()
    expect(youtubeUploadLimitHold({ ...failedPost(CHANNEL_LIMIT, HOUR, now.getTime()), platform: 'tiktok' }, now)).toBeNull()
  })

  it('names the earliest time in the refusal', () => {
    const hold = youtubeUploadLimitHold(failedPost(CHANNEL_LIMIT, 2 * HOUR, now.getTime()), now)!
    const body = youtubeUploadLimitRefusal(hold, 'post-1')
    expect(body.error).toBe('youtube_upload_limit')
    expect(body.earliestScheduledFor).toBe('2026-11-26T10:00:00.000Z')
    expect(body.message).toMatch(/2026-11-26 10:00 UTC/)
  })
})

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const fromWeb = () => webRetry({ json: async () => ({ postId: 'post-1' }) } as any)
const fromAgent = () =>
  agentRetry(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    { json: async () => ({ postId: 'post-1', actorId: 'user-1' }) } as any,
    { params: Promise.resolve({ workspaceId: 'ws-1' }) },
  )

describe.each([
  ['the web Retry (/api/posts/retry)', fromWeb, (b: Record<string, unknown>) => b.code],
  ["the agent's publish_post on a failed post (retry-post)", fromAgent, (b: Record<string, unknown>) => b.error],
])('%s', (_name, retry, codeOf) => {
  beforeEach(() => jest.clearAllMocks())

  it('refuses within 24 hours with the advice and queues nothing for YouTube', async () => {
    stored = failedPost(CHANNEL_LIMIT, 10 * 60 * 1000)

    const res = await retry()
    const body = await res.json()

    expect(res.status).toBe(409)
    expect(codeOf(body)).toBe('youtube_upload_limit')
    expect(new Date(body.earliestScheduledFor).getTime()).toBeGreaterThan(Date.now() + 23 * HOUR)
    expect(JSON.stringify(body)).toMatch(/limits how many videos a channel can upload/)
    expect(commitPost).not.toHaveBeenCalled()
    expect(CloudTasksService.schedulePost).not.toHaveBeenCalled()
  })

  it('goes through after 24 hours', async () => {
    stored = failedPost(CHANNEL_LIMIT, 25 * HOUR)

    const res = await retry()

    expect(res.status).toBe(200)
    expect(commitPost).toHaveBeenCalledWith(expect.objectContaining({ postId: 'post-1', toStatus: 'scheduled' }))
    expect(CloudTasksService.schedulePost).toHaveBeenCalledWith('post-1', expect.any(Date), 'youtube', false)
  })

  it("does not hold a post refused by Antwork's project quota", async () => {
    stored = failedPost(PROJECT_QUOTA, 10 * 60 * 1000)
    const res = await retry()
    expect(res.status).toBe(200)
    expect(CloudTasksService.schedulePost).toHaveBeenCalled()
  })
})

describe('the REST API (POST /api/v1/posts/{id}/publish on a failed post)', () => {
  beforeEach(() => jest.clearAllMocks())

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const snap = () => ({ id: 'post-1', exists: true, data: () => stored, ref: { update } }) as any

  it('refuses within 24 hours with youtube_upload_limit and earliestScheduledFor', async () => {
    stored = failedPost(CHANNEL_LIMIT, HOUR)
    const out = await sendStoredPost(snap(), { kind: 'publish', actorId: 'user-1' })
    expect(out.ok).toBe(false)
    if (out.ok) return
    expect(out.refusal).toMatchObject({ status: 409, code: 'youtube_upload_limit' })
    expect(out.refusal.details?.earliestScheduledFor).toEqual(expect.any(String))
    expect(CloudTasksService.schedulePost).not.toHaveBeenCalled()
  })

  it('retries after 24 hours', async () => {
    stored = failedPost(CHANNEL_LIMIT, 25 * HOUR)
    const out = await sendStoredPost(snap(), { kind: 'publish', actorId: 'user-1' })
    expect(out).toMatchObject({ ok: true, retried: true })
  })
})
