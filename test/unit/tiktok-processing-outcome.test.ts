/**
 * A TikTok post is written as published when the publish worker stops polling,
 * whatever TikTok said last. What TikTok answers afterwards settles it: a
 * video id (published, with its link), `FAILED` (failed, with TikTok's
 * reason), or an upload TikTok never finishes (failed, to be published
 * again). It used to wait for a video id for good.
 */
import { Timestamp } from 'firebase-admin/firestore'

type Doc = Record<string, unknown>
interface Store {
  post: Doc
  updates: Doc[]
}
// Built inside the factory: modules on the import path take a db handle at load.
jest.mock('@/lib/firebase-admin', () => {
  const store: Store = { post: {}, updates: [] }
  const postRef = {
    id: 'p1',
    get: async () => ({ exists: true, data: () => store.post }),
    update: async (u: Doc) => {
      store.updates.push(u)
    },
  }
  const accounts = {
    where: () => ({
      where: () => ({
        get: async () => ({ docs: [{ id: 'acc', data: () => ({ platform: 'tiktok', isActive: true, accessToken: 't' }) }] }),
      }),
    }),
  }
  const db = {
    collection: (name: string) => (name === 'posts' ? { doc: () => postRef } : accounts),
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: async () => ({ data: () => store.post }),
        update: (_ref: unknown, u: Doc) => {
          store.updates.push(u)
        },
      }),
  }
  return { getAdminDb: () => db, getAdminStorage: () => ({ bucket: () => ({}) }), __store: store }
})
jest.mock('@/lib/platforms/tiktok/publish-status', () => ({ fetchTikTokPublishStatus: jest.fn() }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/webhooks/emit', () => ({ emitPostEvent: jest.fn(async () => undefined) }))

import {
  TIKTOK_MODERATION_GIVE_UP_MS,
  TIKTOK_NEVER_PROCESSED_ADVICE,
  TIKTOK_NEVER_PROCESSED_MESSAGE,
  TIKTOK_NOT_MADE_PUBLIC_ADVICE,
  TIKTOK_NOT_MADE_PUBLIC_MESSAGE,
  TIKTOK_PROCESSING_GIVE_UP_MS,
  tiktokProcessingOutcome,
} from '@/lib/platforms/tiktok/processing-outcome'
import { fetchTikTokPublishStatus } from '@/lib/platforms/tiktok/publish-status'
import { earlyReadNow, shouldResolveTikTokVideo } from '@/lib/services/metrics-refresh-service'
import { captureServer } from '@/lib/server-analytics'
import { emitPostEvent } from '@/lib/webhooks/emit'
import { failureKind } from '@/lib/posts/failure-kind'
import type { ScheduledPost } from '@/types/database'

const store = (jest.requireMock('@/lib/firebase-admin') as { __store: Store }).__store

const PUBLISH_ID = 'v_pub_file~v2-1.7644444444444444286'
const HOUR = 60 * 60 * 1000
const now = Date.now()
const at = (status: string | null, extra: { videoId?: string; failReason?: string } = {}) => ({
  status,
  videoId: extra.videoId ?? null,
  failReason: extra.failReason ?? null,
})
const opts = (ageMs: number | null, isPublic = true) => ({
  isPublic,
  publishedAtMs: ageMs === null ? null : now - ageMs,
  nowMs: now,
})

describe('tiktokProcessingOutcome', () => {
  it('resolves once TikTok gives the video id', () => {
    expect(tiktokProcessingOutcome(at('PUBLISH_COMPLETE', { videoId: '7644444444444444286' }), opts(HOUR))).toEqual({
      kind: 'resolved',
      videoId: '7644444444444444286',
    })
  })

  it('keeps a public video TikTok took waiting for its id while moderation may still run', () => {
    expect(tiktokProcessingOutcome(at('PUBLISH_COMPLETE'), opts(TIKTOK_MODERATION_GIVE_UP_MS - 1)).kind).toBe('waiting')
    expect(tiktokProcessingOutcome(at('PUBLISH_COMPLETE'), opts(null)).kind).toBe('waiting')
  })

  it('fails a public video TikTok took but never made public, saying where to look before sending it again', () => {
    expect(tiktokProcessingOutcome(at('PUBLISH_COMPLETE'), opts(TIKTOK_MODERATION_GIVE_UP_MS))).toEqual({
      kind: 'failed',
      reason: 'not_made_public',
      errorMessage: TIKTOK_NOT_MADE_PUBLIC_MESSAGE,
      actionableAdvice: TIKTOK_NOT_MADE_PUBLIC_ADVICE,
    })
    // A non-public audience never gets an id, so it is done, not failed, however old.
    expect(tiktokProcessingOutcome(at('PUBLISH_COMPLETE'), opts(30 * 24 * HOUR, false)).kind).toBe('settled')
    expect(TIKTOK_NOT_MADE_PUBLIC_ADVICE).toMatch(/TikTok app/)
    expect(failureKind('tiktok', { errorMessage: TIKTOK_NOT_MADE_PUBLIC_MESSAGE, actionableAdvice: TIKTOK_NOT_MADE_PUBLIC_ADVICE })).toBe('retry')
  })

  it('is done with a non-public video TikTok took: that audience never gets an id', () => {
    expect(tiktokProcessingOutcome(at('PUBLISH_COMPLETE'), opts(HOUR, false)).kind).toBe('settled')
  })

  it('fails with TikTok\'s reason and the advice a refusal seen at publish gets', () => {
    const outcome = tiktokProcessingOutcome(at('FAILED', { failReason: 'frame_rate_check_failed' }), opts(10 * 60 * 1000))
    expect(outcome).toMatchObject({ kind: 'failed', reason: 'refused', errorMessage: 'TikTok upload failed: frame_rate_check_failed' })
    expect(outcome.kind === 'failed' && outcome.actionableAdvice).toMatch(/frame rate/)
  })

  it('fails an upload TikTok still has not finished past the give-up time, as one to publish again', () => {
    for (const status of ['PROCESSING_UPLOAD', 'PROCESSING_DOWNLOAD']) {
      expect(tiktokProcessingOutcome(at(status), opts(TIKTOK_PROCESSING_GIVE_UP_MS - 1)).kind).toBe('waiting')
      expect(tiktokProcessingOutcome(at(status), opts(TIKTOK_PROCESSING_GIVE_UP_MS))).toEqual({
        kind: 'failed',
        reason: 'never_processed',
        errorMessage: TIKTOK_NEVER_PROCESSED_MESSAGE,
        actionableAdvice: TIKTOK_NEVER_PROCESSED_ADVICE,
      })
    }
    expect(TIKTOK_NEVER_PROCESSED_ADVICE).toMatch(/publish it again/)
    // Nothing for the user to fix or reconnect: sending it again is the step.
    expect(failureKind('tiktok', { errorMessage: TIKTOK_NEVER_PROCESSED_MESSAGE, actionableAdvice: TIKTOK_NEVER_PROCESSED_ADVICE })).toBe('retry')
  })

  it('never gives up without a publish time, or on an answer it does not know', () => {
    expect(tiktokProcessingOutcome(at('PROCESSING_UPLOAD'), opts(null)).kind).toBe('waiting')
    expect(tiktokProcessingOutcome(at('SEND_TO_USER_INBOX'), opts(48 * HOUR)).kind).toBe('waiting')
    expect(tiktokProcessingOutcome(at(null), opts(48 * HOUR)).kind).toBe('waiting')
  })
})

describe('shouldResolveTikTokVideo', () => {
  const post = (privacyLevel: string) =>
    ({ accountId: 'acc', platformMetadata: { acc: { privacyLevel } } }) as unknown as ScheduledPost

  it('asks about a non-public post only while TikTok had not finished taking it', () => {
    expect(shouldResolveTikTokVideo(post('SELF_ONLY'), {})).toBe(false)
    expect(shouldResolveTikTokVideo(post('SELF_ONLY'), { processing: true })).toBe(true)
    expect(shouldResolveTikTokVideo(post('PUBLIC_TO_EVERYONE'), {})).toBe(true)
  })
})

describe('the refresh settles a post still holding its publish id', () => {
  const status = fetchTikTokPublishStatus as jest.Mock
  const published = (ageMs: number, privacyLevel = 'PUBLIC_TO_EVERYONE', entry: Doc = {}): Doc => ({
    workspaceId: 'ws',
    ownerId: 'owner',
    status: 'published',
    platform: 'tiktok',
    accountId: 'acc',
    createdVia: 'mcp',
    publishedAt: Timestamp.fromMillis(Date.now() - ageMs),
    scheduledFor: Timestamp.fromMillis(Date.now() - ageMs),
    createdAt: Timestamp.fromMillis(Date.now() - ageMs),
    updatedAt: Timestamp.fromMillis(Date.now() - ageMs),
    content: { text: 'Hi' },
    platformMetadata: { acc: { privacyLevel } },
    platformStatus: { tiktok: { status: 'success', postId: PUBLISH_ID, publishId: PUBLISH_ID, processing: true, ...entry } },
  })

  beforeEach(() => {
    store.updates = []
    jest.clearAllMocks()
  })

  it('fails it with TikTok\'s reason when TikTok refused the video after the publish', async () => {
    store.post = published(20 * 60 * 1000)
    status.mockResolvedValue(at('FAILED', { failReason: 'file_format_check_failed' }))
    await earlyReadNow('p1')
    expect(store.updates).toHaveLength(1)
    const [update] = store.updates
    expect(update.status).toBe('failed')
    expect(update.errorMessage).toBe('TikTok upload failed: file_format_check_failed')
    expect(update['platformStatus.tiktok']).toMatchObject({
      status: 'failed',
      errorMessage: 'TikTok upload failed: file_format_check_failed',
      publishId: PUBLISH_ID,
    })
    expect(update).toHaveProperty(['publishClaims.tiktok'])
    expect(captureServer).toHaveBeenCalledWith(
      'owner',
      'post_publish_failed',
      expect.objectContaining({ platform: 'tiktok', post_id: 'p1', retryable: false, after_publish: true, tiktok_outcome: 'refused' }),
    )
    expect(emitPostEvent).toHaveBeenCalledWith('post.failed', 'p1', 'ws')
  })

  it('fails it when TikTok still reports the upload as processing hours later', async () => {
    store.post = published(3 * HOUR)
    status.mockResolvedValue(at('PROCESSING_UPLOAD'))
    await earlyReadNow('p1')
    expect(store.updates[0]).toMatchObject({ status: 'failed', errorMessage: TIKTOK_NEVER_PROCESSED_MESSAGE })
    expect(captureServer).toHaveBeenCalledWith(
      'owner',
      'post_publish_failed',
      expect.objectContaining({ tiktok_status: 'PROCESSING_UPLOAD', tiktok_outcome: 'never_processed', failure_kind: 'retry' }),
    )
  })

  it('fails a public post TikTok took but has not made public a day later', async () => {
    store.post = published(25 * HOUR)
    status.mockResolvedValue(at('PUBLISH_COMPLETE'))
    await earlyReadNow('p1')
    expect(store.updates[0]).toMatchObject({ status: 'failed', errorMessage: TIKTOK_NOT_MADE_PUBLIC_MESSAGE })
    expect(captureServer).toHaveBeenCalledWith(
      'owner',
      'post_publish_failed',
      expect.objectContaining({ tiktok_status: 'PUBLISH_COMPLETE', tiktok_outcome: 'not_made_public', failure_kind: 'retry' }),
    )
    expect(emitPostEvent).toHaveBeenCalledWith('post.failed', 'p1', 'ws')
  })

  it('leaves it processing while TikTok may still finish the upload', async () => {
    store.post = published(20 * 60 * 1000)
    status.mockResolvedValue(at('PROCESSING_UPLOAD'))
    await earlyReadNow('p1')
    expect(store.updates).toEqual([])
    expect(captureServer).not.toHaveBeenCalled()
  })

  it('reports nothing when the post moved on between the read and the write', async () => {
    store.post = published(3 * HOUR)
    status.mockImplementation(async () => {
      // Published again meanwhile: another publish id is on the post now.
      store.post = published(0, 'PUBLIC_TO_EVERYONE', { postId: 'v_pub_file~v2-1.2', publishId: 'v_pub_file~v2-1.2' })
      return at('PROCESSING_UPLOAD')
    })
    await earlyReadNow('p1')
    expect(store.updates).toEqual([])
    expect(captureServer).not.toHaveBeenCalled()
    expect(emitPostEvent).not.toHaveBeenCalled()
  })

  it('clears the flag on a non-public post once TikTok has taken it', async () => {
    store.post = published(20 * 60 * 1000, 'SELF_ONLY')
    status.mockResolvedValue(at('PUBLISH_COMPLETE'))
    await earlyReadNow('p1')
    expect(store.updates).toHaveLength(1)
    expect(Object.keys(store.updates[0])).toEqual(['platformStatus.tiktok.processing'])
  })
})

describe('the publisher', () => {
  it('flags a post of any audience processing when TikTok had not taken the video by the end of the polling', () => {
    const { readFileSync } = jest.requireActual('fs') as typeof import('fs')
    const { join } = jest.requireActual('path') as typeof import('path')
    const source = readFileSync(join(__dirname, '..', '..', 'src/lib/platforms/tiktok/publisher.ts'), 'utf8')
    expect(source).toMatch(/const tiktokTookIt = uploadStatus === 'PUBLISH_COMPLETE'/)
    expect(source).toMatch(/tiktokTookIt && TIKTOK_NON_PUBLIC_PRIVACY\.has\(privacyLevel\) \? \{\} : \{ processing: true/)
  })
})
