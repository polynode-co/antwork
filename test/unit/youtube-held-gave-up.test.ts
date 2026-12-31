/**
 * A YouTube post held for the daily upload limit that Antwork stops trying:
 * its owner was told it is waiting, so one event says it did not go out, and
 * nothing sends the post on its own after that.
 */
import type { MemoryFirestore } from '../utils/memory-firestore'

jest.mock('@/lib/firebase-admin', () => {
  const { MemoryFirestore: Store } = jest.requireActual('../utils/memory-firestore')
  const store = new Store()
  return { getAdminDb: () => store }
})
const mockPublish = jest.fn()
jest.mock('@/lib/platforms', () => ({
  ...jest.requireActual('@/lib/platforms'),
  publishToYouTube: (...a: unknown[]) => mockPublish(...a),
}))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: async () => true }))
jest.mock('@/lib/cron-secret', () => ({ verifyCronSecretRequest: async () => false }))
jest.mock('@/lib/cron-auth', () => ({ verifyCloudSchedulerRequest: async () => true }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/log', () => ({ log: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }))
const mockCapture = jest.fn()
jest.mock('@/lib/server-analytics', () => ({ captureServer: async (...a: unknown[]) => mockCapture(...a) }))
const mockEmit = jest.fn()
jest.mock('@/lib/webhooks/emit', () => ({
  emitPostEvent: async (...a: unknown[]) => mockEmit(...a),
  emitAccountEvent: jest.fn(async () => undefined),
}))
jest.mock('@/lib/posts/daily-cap', () => ({ ...jest.requireActual('@/lib/posts/daily-cap'), countRecentPublishes: async () => 0 }))
jest.mock('@/lib/platforms/youtube/consent', () => ({
  ...jest.requireActual('@/lib/platforms/youtube/consent'),
  hasValidYouTubeConsent: () => true,
}))
jest.mock('@/lib/youtube-uploads/store', () => ({ ...jest.requireActual('@/lib/youtube-uploads/store'), heldByUpload: async () => false }))
const mockSlot = jest.fn()
jest.mock('@/lib/posts/youtube-upload-allowance', () => ({
  ...jest.requireActual('@/lib/posts/youtube-upload-allowance'),
  takeYouTubeUploadSlot: async () => mockSlot(),
  returnYouTubeUploadSlot: async () => undefined,
}))
const mockRequeue = jest.fn()
jest.mock('@/lib/posts/retry-post', () => ({ requeueFailedPost: (...a: unknown[]) => mockRequeue(...a) }))
jest.mock('@/lib/posts/deferred-tasks', () => ({ mintDueDeferredTasks: async () => ({ minted: 0 }) }))
jest.mock('@/lib/routines/routines', () => ({ markMissedRoutineRuns: async () => ({ checked: 0, missed: 0 }) }))
jest.mock('@/lib/posts/recurrence/run', () => ({ runRecurrences: async () => ({ repeatPosts: 0, evergreenPosts: 0 }) }))

import { Timestamp } from 'firebase-admin/firestore'
import { NextRequest } from 'next/server'
import { GET } from '@/app/api/cron/retry-our-side-failures/route'
import { POST } from '@/app/api/posts/publish/[platform]/route'
import { PostingGuardRefusal } from '@/lib/posts/posting-guards'
import { waitingUntil } from '@/lib/posts/our-side-failure'

const db = (jest.requireMock('@/lib/firebase-admin') as { getAdminDb: () => MemoryFirestore }).getAdminDb()
const HOUR = 3_600_000
const at = (ms: number) => Timestamp.fromMillis(Date.now() + ms)
const QUOTA =
  'YouTube API error (429): {"error":{"code":429,"message":"Quota exceeded for quota metric \'Video Uploads\' and limit \'Video Uploads per day\' of service \'youtube.googleapis.com\'","status":"RESOURCE_EXHAUSTED"}}'

/** A post first held `hours` ago, whose reset has just passed. */
function held(hours: number, over: Record<string, unknown> = {}, mark: Record<string, unknown> = {}) {
  db.seed('posts', 'p1', {
    platform: 'youtube', accountId: 'a1', workspaceId: 'w1', ownerId: 'u1', status: 'failed',
    content: { text: 'Hello', mediaUrls: ['https://cdn.test/v.mp4'] },
    platformMetadata: { a1: { title: 'Hello' } },
    ourSideFailure: { firstAt: at(-hours * HOUR), attempts: 1, kind: 'youtube_upload_quota', retryAfter: at(-60_000), ...mark },
    ...over,
  })
}
const post = () => db.read('posts', 'p1')!
const failures = () => mockCapture.mock.calls.filter(([, event]) => event === 'post_publish_failed').map(([uid, , props]) => ({ uid, ...props }))

async function deliver(attempt = 0) {
  const res = await POST(
    new NextRequest('https://antwork.test/api/posts/publish/youtube', {
      method: 'POST',
      headers: { 'x-cloudtasks-taskretrycount': String(attempt), 'x-cloudtasks-taskname': 't' },
      body: JSON.stringify({ postId: 'p1' }),
    }),
    { params: Promise.resolve({ platform: 'youtube' }) },
  )
  return res.status
}
const cron = async () => (await GET()).json()

beforeEach(() => {
  jest.clearAllMocks()
  db.data.clear()
  mockPublish.mockReset()
  mockRequeue.mockReset().mockResolvedValue({})
  mockSlot.mockReset().mockReturnValue({ send: true, day: null })
  db.seed('social_accounts', 'a1', { platform: 'youtube', workspaceId: 'w1', isActive: true, tokenHealthStatus: 'healthy', accountName: 'Test' })
  db.seed('workspaces', 'w1', { ownerId: 'u1' })
  db.seed('users', 'u1', {})
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
  jest.spyOn(console, 'warn').mockImplementation(() => undefined)
})
afterEach(() => jest.restoreAllMocks())

const GAVE_UP = { uid: 'u1', post_id: 'p1', platform: 'youtube', retryable: false, held_gave_up: true, gave_up_post_id: 'p1' }

/** Told once, and no later run or delivery sends the post or tells it again. */
async function expectOver() {
  expect(post()).toMatchObject({ status: 'failed' })
  expect(post().ourSideFailure).toBeUndefined()
  expect(waitingUntil(post())).toBeNull()
  expect(failures()).toEqual([expect.objectContaining(GAVE_UP)])
  expect(mockEmit).toHaveBeenCalledTimes(1)
  expect(mockEmit).toHaveBeenCalledWith('post.failed', 'p1', 'w1')
  mockRequeue.mockClear()
  await cron()
  await deliver(1)
  expect(mockRequeue).not.toHaveBeenCalled()
  expect(failures()).toHaveLength(1)
}

describe('the hourly cron', () => {
  it('says so when its retry is refused for good', async () => {
    held(20)
    mockRequeue.mockRejectedValueOnce(new PostingGuardRefusal({ code: 'duplicate_post', platform: 'youtube', duplicateOf: 'b' }))
    expect(await cron()).toMatchObject({ gaveUp: 1 })
    expect(failures()[0]).toMatchObject({ reason: 'held_gave_up', failure_kind: 'ours', auto_retry: false, retry_after: null })
    await expectOver()
  })

  it('ends a hold whose window ran out unanswered', async () => {
    held(73)
    expect(await cron()).toMatchObject({ requeued: 0, gaveUp: 1 })
    expect(String(post().errorMessage)).toContain('three days running')
    await expectOver()
  })

  it('leaves alone a post that is waiting, rescheduled, long past, or held for another reason', async () => {
    for (const seed of [
      () => held(20, {}, { retryAfter: at(HOUR) }),
      () => held(73, { status: 'scheduled' }),
      () => held(24 * 10),
      () => held(73, { platform: 'linkedin' }, { kind: 'linkedin_share_limit' }),
    ]) {
      seed()
      expect(await cron()).toMatchObject({ requeued: 0, gaveUp: 0 })
    }
    expect(failures()).toEqual([])
    expect(mockEmit).not.toHaveBeenCalled()
  })
})

describe('the send after a hold', () => {
  const late = () => held(71, { status: 'scheduled' })

  it('past the window, with the shared allowance still used up', async () => {
    late()
    mockSlot.mockReturnValue({ send: false, retryAfter: new Date(Date.now() + 24 * HOUR) })
    expect(await deliver()).toBe(200)
    expect(failures()[0]).toMatchObject({ failure_kind: 'ours', auto_retry: false, retry_after: null })
    await expectOver()
  })

  it('past the window, refused by YouTube itself', async () => {
    late()
    mockPublish.mockRejectedValue(new Error(QUOTA))
    await deliver()
    expect(failures()[0]).toMatchObject({ failure_kind: 'ours', auto_retry: false, retry_after: null })
    const { youtube } = post().platformStatus as { youtube: { actionableAdvice: string } }
    expect(youtube.actionableAdvice).toContain('Schedule it again')
    await expectOver()
  })

  it('on a channel that needs a reconnect, with that reason, and never sent later on its own', async () => {
    held(20, { status: 'scheduled' })
    db.seed('social_accounts', 'a1', { platform: 'youtube', workspaceId: 'w1', isActive: true, tokenHealthStatus: 'needs_reconnection' })
    await deliver()
    expect(failures()[0]).toMatchObject({ reason: 'account_unhealthy' })
    await expectOver()
  })

  it('inside the window is still a wait, not a failure', async () => {
    held(20, { status: 'scheduled' })
    mockPublish.mockRejectedValue(new Error(QUOTA))
    await deliver()
    expect(failures()).toEqual([expect.objectContaining({ auto_retry: true, retry_after: expect.any(String), held_gave_up: false, gave_up_post_id: '' })])
    expect(waitingUntil(post())).not.toBeNull()
    expect(mockEmit).not.toHaveBeenCalled()
  })

  it('that goes out sends no failure', async () => {
    held(71, { status: 'scheduled' })
    mockPublish.mockResolvedValue({ postId: 'v1', publishedUrl: 'https://youtu.be/v1' })
    await deliver()
    expect(post()).toMatchObject({ status: 'published' })
    expect(failures()).toEqual([])
  })
})
