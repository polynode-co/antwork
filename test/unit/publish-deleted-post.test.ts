/**
 * A post deleted around its own publish. The route reads the post, then writes
 * to it later, and the owner can delete it in between: Firestore then answers
 * the write with NOT_FOUND. Nothing is retried and nothing is filed as an
 * error, a copy that went out leaves a line naming it, and every other
 * Firestore failure is still an error.
 */
type Doc = Record<string, unknown>
const mockStore = new Map<string, Doc>()
const mockUpdate = jest.fn()

const mockNotFound = (path: string) =>
  Object.assign(
    new Error(`5 NOT_FOUND: No document to update: projects/test/databases/(default)/documents/${path}`),
    { code: 5 },
  )

jest.mock('@/lib/firebase-admin', () => {
  const ref = (path: string) => ({
    id: path.split('/')[1],
    path,
    get: async () => ({ id: path.split('/')[1], exists: mockStore.has(path), data: () => mockStore.get(path) }),
    update: async (patch: Doc) => {
      mockUpdate(path, patch)
      if (!mockStore.has(path)) throw mockNotFound(path)
      mockStore.set(path, { ...mockStore.get(path), ...patch })
    },
  })
  const db = {
    collection: (name: string) => ({
      doc: (id: string) => ref(`${name}/${id}`),
      where: () => ({ where: () => ({ count: () => ({ get: async () => ({ data: () => ({ count: 1 }) }) }) }) }),
    }),
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const writes: Array<() => Promise<void>> = []
      const out = await fn({
        get: (r: ReturnType<typeof ref>) => r.get(),
        update: (r: ReturnType<typeof ref>, patch: Doc) => void writes.push(() => r.update(patch)),
      })
      for (const write of writes) await write()
      return out
    },
  }
  return { getAdminDb: () => db }
})

const mockPublish = jest.fn()
jest.mock('@/lib/platforms', () => ({
  ...jest.requireActual('@/lib/platforms'),
  publishToBluesky: (...args: unknown[]) => mockPublish(...args),
  publishToTikTok: (...args: unknown[]) => mockPublish(...args),
}))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: async () => true }))
jest.mock('@/lib/cron-secret', () => ({ verifyCronSecretRequest: async () => false }))
const mockReport = jest.fn()
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: (...a: unknown[]) => mockReport(...a) }))
const mockLog = { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
jest.mock('@/lib/log', () => ({
  log: {
    info: (...a: unknown[]) => mockLog.info(...a),
    warn: (...a: unknown[]) => mockLog.warn(...a),
    error: (...a: unknown[]) => mockLog.error(...a),
  },
}))
const mockCapture = jest.fn()
jest.mock('@/lib/server-analytics', () => ({ captureServer: async (...a: unknown[]) => mockCapture(...a) }))
const mockAccountEvent = jest.fn()
jest.mock('@/lib/webhooks/emit', () => ({
  emitPostEvent: jest.fn(async () => undefined),
  emitAccountEvent: async (...a: unknown[]) => mockAccountEvent(...a),
}))
const mockRecent = jest.fn()
jest.mock('@/lib/posts/daily-cap', () => ({
  ...jest.requireActual('@/lib/posts/daily-cap'),
  countRecentPublishes: () => mockRecent(),
}))
const mockFirstComment = jest.fn()
jest.mock('@/lib/comments/first-comment', () => ({ postFirstComment: (...a: unknown[]) => mockFirstComment(...a) }))
jest.mock('@/lib/billing/analytics-access', () => ({ ownerHasComments: async () => true }))
const mockEarlyReads = jest.fn()
jest.mock('@/lib/metrics/early-reads', () => ({ queueEarlyReads: async (...a: unknown[]) => mockEarlyReads(...a) }))
jest.mock('@/lib/platforms/post-defaults', () => ({ rememberPostDefaults: jest.fn(async () => undefined) }))
const mockDropCache = jest.fn()
jest.mock('@/lib/platforms/common/fetch-platform-posts', () => ({
  dropDraftPostsCache: async (...a: unknown[]) => mockDropCache(...a),
}))

import { NextRequest } from 'next/server'
import { POST } from '@/app/api/posts/publish/[platform]/route'
import { isPostGoneError } from '@/lib/posts/post-gone'
import { PreflightRejectionError } from '@/lib/platforms/common/error-parser'
import { TIKTOK_PENDING_SHARE_LIMIT_MESSAGE, TikTokPendingShareHoldError } from '@/lib/platforms/tiktok/pending-share-hold'

const POST_PATH = 'posts/p1'
const deletePost = () => void mockStore.delete(POST_PATH)

async function deliver(platform = 'bluesky', attempt = 0) {
  const request = new NextRequest(`https://antwork.test/api/posts/publish/${platform}`, {
    method: 'POST',
    headers: { 'x-cloudtasks-taskretrycount': String(attempt), 'x-cloudtasks-taskname': 't' },
    body: JSON.stringify({ postId: 'p1' }),
  })
  const res = await POST(request, { params: Promise.resolve({ platform }) })
  return { status: res.status, body: await res.json() }
}

function seed(platform = 'bluesky') {
  mockStore.set(POST_PATH, {
    platform,
    accountId: 'a1',
    workspaceId: 'w1',
    ownerId: 'u1',
    status: 'scheduled',
    content: { text: 'Hello', mediaUrls: [] },
    platformMetadata: { a1: { firstComment: 'More here' } },
  })
  mockStore.set('social_accounts/a1', {
    platform, workspaceId: 'w1', isActive: true, tokenHealthStatus: 'healthy', accountName: 'Test',
  })
  mockStore.set('workspaces/w1', { ownerId: 'u1' })
  mockStore.set('users/u1', {})
}

const outcomes = () =>
  [...mockLog.info.mock.calls, ...mockLog.warn.mock.calls]
    .map(([, fields]) => fields as Doc)
    .filter((f) => f?.event === 'publish_completed')

function expectQuietSkip(res: { status: number; body: unknown }) {
  expect(res).toEqual({ status: 200, body: { skipped: true, reason: 'post_not_found' } })
  expect(outcomes()).toEqual([expect.objectContaining({ outcome: 'skipped', reason: 'post_not_found', postId: 'p1' })])
  expect(mockReport).not.toHaveBeenCalled()
  expect(mockCapture).not.toHaveBeenCalled()
}

beforeEach(() => {
  mockStore.clear()
  jest.clearAllMocks()
  mockPublish.mockReset().mockResolvedValue({ postId: 'live1', publishedUrl: 'https://social.test/live1' })
  mockRecent.mockReset().mockResolvedValue(0)
  mockFirstComment.mockReset().mockResolvedValue({ status: 'posted' })
  seed()
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
  jest.spyOn(console, 'warn').mockImplementation(() => undefined)
})
afterEach(() => jest.restoreAllMocks())

describe('a post deleted before anything went out', () => {
  it('has no document: skipped, the platform never called', async () => {
    deletePost()
    expectQuietSkip(await deliver())
    expect(mockPublish).not.toHaveBeenCalled()
  })

  it('goes between the read and the publish claim', async () => {
    mockRecent.mockImplementation(async () => { deletePost(); return 0 })
    expectQuietSkip(await deliver())
    expect(mockPublish).not.toHaveBeenCalled()
  })

  it('goes before a refusal is written on it', async () => {
    mockRecent.mockImplementation(async () => { deletePost(); return 100_000 })
    expectQuietSkip(await deliver())
    expect(mockPublish).not.toHaveBeenCalled()
  })
})

describe('a post deleted during the platform call', () => {
  it('went out: answers 200, names the live copy, and adds nothing to it', async () => {
    mockPublish.mockImplementation(async () => {
      deletePost()
      return { postId: 'live1', publishedUrl: 'https://social.test/live1' }
    })
    const res = await deliver()
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ status: 'success', reason: 'post_deleted_during_publish', publishedPostId: 'live1' })
    expect(outcomes()).toEqual([
      expect.objectContaining({
        outcome: 'published', reason: 'post_deleted_during_publish',
        platformPostId: 'live1', publishedUrl: 'https://social.test/live1',
      }),
    ])
    expect(mockReport).not.toHaveBeenCalled()
    expect(mockFirstComment).not.toHaveBeenCalled()
    expect(mockEarlyReads).not.toHaveBeenCalled()
    expect(mockCapture).not.toHaveBeenCalled()
    // The account's cached posts are stale either way.
    expect(mockDropCache).toHaveBeenCalledWith('a1', 'bluesky')
    expect(mockStore.has(POST_PATH)).toBe(false)

    // A second delivery of the same task sends nothing.
    await deliver('bluesky', 1)
    expect(mockPublish).toHaveBeenCalledTimes(1)
  })

  it('reached the TikTok app: answers 200 with the publish id in the line', async () => {
    seed('tiktok')
    mockPublish.mockImplementation(async () => { deletePost(); return { sentToApp: true, publishId: 'pub1' } })
    const res = await deliver('tiktok')
    expect(res.status).toBe(200)
    expect(outcomes()).toEqual([expect.objectContaining({ outcome: 'published', platformPostId: 'pub1' })])
    expect(mockReport).not.toHaveBeenCalled()
    expect(mockCapture).not.toHaveBeenCalled()
  })

  it('failed in a way worth retrying: not retried', async () => {
    mockPublish.mockImplementation(async () => { deletePost(); throw new Error('Bluesky API error (503): Service Unavailable') })
    expectQuietSkip(await deliver())
  })

  it('failed on a dead token: the account is still flagged', async () => {
    mockPublish.mockImplementation(async () => { deletePost(); throw new Error('Bluesky API error (401): invalid token') })
    expectQuietSkip(await deliver())
    expect(mockStore.get('social_accounts/a1')).toMatchObject({ tokenHealthStatus: 'needs_reconnection' })
    expect(mockAccountEvent).toHaveBeenCalledWith('account.needs_reconnect', 'a1', 'w1')
  })
})

describe('everything else is unchanged', () => {
  // The per-minute limit is worth another attempt; the cap on videos waiting in
  // the TikTok app is not, whichever attempt meets it first.
  it('TikTok\'s pending-video cap, met on the retry of a 429, ends the task there', async () => {
    seed('tiktok')
    mockPublish.mockRejectedValueOnce(new Error('TikTok API error (429): {"error":{"code":"rate_limit_exceeded"}}'))
    expect((await deliver('tiktok', 0)).status).toBe(500)
    expect(mockStore.get(POST_PATH)).toMatchObject({ status: 'scheduled' })

    mockPublish.mockRejectedValue(new PreflightRejectionError(TIKTOK_PENDING_SHARE_LIMIT_MESSAGE))
    expect((await deliver('tiktok', 1)).status).toBe(200)
    expect(mockStore.get(POST_PATH)).toMatchObject({
      status: 'failed',
      'platformStatus.tiktok': { actionableAdvice: TIKTOK_PENDING_SHARE_LIMIT_MESSAGE },
    })

    // Delivered again, it is neither sent nor counted a second time.
    await deliver('tiktok', 2)
    expect(mockPublish).toHaveBeenCalledTimes(2)
    expect(mockCapture.mock.calls.map(([, event, props]) => [event, (props as Doc).reason, (props as Doc).retryable])).toEqual([
      ['post_publish_failed', 'transient', true],
      ['post_publish_failed', 'platform_rejected', false],
    ])
  })

  // Stopped because TikTok had just refused another post of the account: failed
  // and shown like the refusal, but not counted as one.
  it('a post held for TikTok\'s pending-video cap is failed with the advice, as a hold', async () => {
    seed('tiktok')
    mockPublish.mockRejectedValue(new TikTokPendingShareHoldError())
    expect((await deliver('tiktok', 1)).status).toBe(200)
    expect(mockStore.get(POST_PATH)).toMatchObject({
      status: 'failed',
      'platformStatus.tiktok': { actionableAdvice: TIKTOK_PENDING_SHARE_LIMIT_MESSAGE },
    })
    expect(mockReport).not.toHaveBeenCalled()
    expect(mockCapture).toHaveBeenCalledTimes(1)
    expect(mockCapture).toHaveBeenCalledWith('u1', 'post_publish_failed', expect.objectContaining({
      reason: 'platform_hold', hold_kind: 'tiktok_pending_videos', retryable: false, failure_kind: 'retry',
    }))
  })

  it('a post still there is published and recorded', async () => {
    const res = await deliver()
    expect(res.body).toMatchObject({ status: 'success', publishedPostId: 'live1' })
    expect(mockStore.get(POST_PATH)).toMatchObject({ status: 'published' })
    expect(mockCapture).toHaveBeenCalledWith('u1', 'post_published', expect.anything(), expect.anything())
  })

  it('another Firestore failure on the status write is still reported, and answers 500', async () => {
    const denied = Object.assign(new Error('7 PERMISSION_DENIED: Missing permissions'), { code: 7 })
    mockUpdate.mockImplementation((path: string, patch: Doc) => {
      if (path === POST_PATH && patch.status === 'published') throw denied
    })
    const res = await deliver()
    mockUpdate.mockReset()
    expect(res.status).toBe(500)
    expect(mockReport).toHaveBeenCalledWith(denied, 'api.publish_post', expect.objectContaining({ postId: 'p1' }))
  })

  it('only NOT_FOUND on this very post counts as deleted', () => {
    expect(isPostGoneError(mockNotFound('posts/p1'), 'p1')).toBe(true)
    expect(isPostGoneError(mockNotFound('posts/p12'), 'p1')).toBe(false)
    expect(isPostGoneError(mockNotFound('social_accounts/p1'), 'p1')).toBe(false)
    expect(isPostGoneError(new Error('documents/posts/p1'), 'p1')).toBe(false)
    expect(isPostGoneError(Object.assign(new Error('5 NOT_FOUND: Requested entity was not found.'), { code: 5 }), 'p1')).toBe(false)
  })
})
