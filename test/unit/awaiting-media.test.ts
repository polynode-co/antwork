/**
 * A ChatGPT send that waits for its image (#3555, `src/lib/posts/awaiting-media.ts`).
 *
 * The send is the approval: held when the image is missing, sent with every
 * check once media arrives, never sent for a draft nobody sent, and never
 * after the approval's validity.
 */
import { FieldValue } from 'firebase-admin/firestore'

type Doc = Record<string, unknown>
const store: Record<string, Record<string, Doc>> = {}
const put = (col: string, id: string, d: Doc) => ((store[col] ??= {})[id] = d)

function applyPatch(prev: Doc, patch: Doc): Doc {
  const next = { ...prev }
  for (const [k, v] of Object.entries(patch)) {
    if (v instanceof FieldValue && v.isEqual(FieldValue.delete())) delete next[k]
    else next[k] = v
  }
  return next
}

function docRef(col: string, id: string) {
  return {
    id,
    col,
    get: async () => ({ exists: !!store[col]?.[id], id, data: () => store[col]?.[id] }),
    update: async (patch: Doc) => void put(col, id, applyPatch(store[col][id], patch)),
  }
}
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (col: string) => ({
      doc: (id: string) => docRef(col, id),
      where: (field: string, op: string, value: unknown) => ({
        get: async () => {
          if (op !== 'array-contains') throw new Error(`unexpected ${op}`)
          const docs = Object.entries(store[col] ?? {})
            .filter(([, d]) => Array.isArray(d[field]) && (d[field] as unknown[]).includes(value))
            .map(([docId, d]) => ({ id: docId, data: () => d }))
          return { docs }
        },
      }),
    }),
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: (r: ReturnType<typeof docRef>) => r.get(),
        update: (r: ReturnType<typeof docRef>, d: Doc) => void put(r.col, r.id, applyPatch(store[r.col][r.id], d)),
      }),
  }),
}))

const capture = jest.fn(async () => {})
jest.mock('@/lib/server-analytics', () => ({ captureServer: (...a: unknown[]) => capture(...(a as [])) }))
const queueCheck = jest.fn(async () => {})
jest.mock('@/lib/media/upload-miss', () => ({ queueUploadMissCheck: (...a: unknown[]) => queueCheck(...(a as [])) }))
const accountRefusal = jest.fn(async (): Promise<Doc | null> => null)
jest.mock('@/lib/posts/account-guard', () => ({
  accountDispatchRefusal: (...a: unknown[]) => accountRefusal(...(a as [])),
  postAccountId: (p: Doc) => p.accountId ?? null,
}))
const canSend = jest.fn(async () => true)
jest.mock('@/lib/workspace-access', () => ({ canInWorkspace: (...a: unknown[]) => canSend(...(a as [])) }))
jest.mock('@/lib/posts/schedule-horizon', () => ({ isBeyondOwnerHorizon: async () => false }))
const guard = jest.fn(async (): Promise<Doc | null> => null)
jest.mock('@/lib/posts/dispatch-guards', () => ({ dispatchRefusal: (...a: unknown[]) => guard(...(a as [])) }))
const publish = jest.fn()
const schedule = jest.fn()
jest.mock('@/lib/posts/publish-post', () => ({
  publishPostById: (...a: unknown[]) => publish(...a),
  scheduleStoredPost: (...a: unknown[]) => schedule(...a),
}))
jest.mock('@/lib/posts/send-refusal-payload', () => ({
  agentSendRefusal: async (r: { kind: string; refusal?: Doc }) => ({
    json: async () => (r.kind === 'dispatch' ? r.refusal : { error: r.kind }),
  }),
}))

import {
  AWAITING_MEDIA_APPROVAL_VALIDITY_MS,
  holdBeforeSend,
  holdOnRefusal,
  readAwaitingMedia,
  releaseAwaitingMedia,
  TEXT_ONLY_NOTE,
} from '@/lib/posts/awaiting-media'

const NOW = new Date('2026-11-28T10:00:00Z')
const LATER = new Date(NOW.getTime() + 30 * 60_000)
const IMAGE = 'https://firebasestorage.googleapis.com/v0/b/x/o/workspaces%2Fw1%2Fa.png?alt=media'
const mediaRequired = { kind: 'dispatch' as const, refusal: { error: 'media_required', message: 'Instagram needs an image or a video.' } }

const draft = (over: Doc = {}): Doc => ({
  workspaceId: 'w1',
  ownerId: 'u1',
  accountId: 'a1',
  platform: 'instagram',
  status: 'draft',
  content: { text: 'hi', mediaUrls: [] },
  ...over,
})
const hold = (postId: string, over: Doc = {}) => ({
  postId,
  post: store.posts[postId],
  workspaceId: 'w1',
  action: 'publish' as const,
  actorId: 'u1',
  now: NOW,
  ...over,
})
const addImage = (postId: string) => {
  const post = store.posts[postId]
  put('posts', postId, { ...post, content: { ...(post.content as Doc), mediaUrls: [IMAGE] } })
}

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k]
  for (const fn of [capture, queueCheck, accountRefusal, canSend, guard, publish, schedule]) fn.mockClear()
  accountRefusal.mockResolvedValue(null)
  canSend.mockResolvedValue(true)
  guard.mockResolvedValue(null)
  publish.mockResolvedValue({ ok: true, platform: 'instagram', at: LATER, cloudTaskName: 't' })
  schedule.mockImplementation(async (input: { at: Date }) => ({ ok: true, platform: 'instagram', at: input.at, cloudTaskName: 't' }))
})

describe('holding a ChatGPT send', () => {
  it('keeps the approval of a draft refused for its missing media, with the link that sends it', async () => {
    put('posts', 'p1', draft())
    const body = await holdOnRefusal(mediaRequired, hold('p1'))
    expect(body).toMatchObject({
      error: 'media_required',
      postId: 'p1',
      mediaUrl: expect.stringContaining('/workspace/w1/compose?postId=p1&focus=media'),
      awaitingMedia: { status: 'waiting_for_media', action: 'publish', validUntil: new Date(NOW.getTime() + AWAITING_MEDIA_APPROVAL_VALIDITY_MS).toISOString() },
    })
    expect(readAwaitingMedia(store.posts.p1)).toMatchObject({ action: 'publish', actorId: 'u1', approvedAt: NOW })
    // The email with the draft's link, once the image has had time to arrive.
    expect(queueCheck).toHaveBeenCalledWith({ awaitingSend: true, userId: 'u1', workspaceId: 'w1', postIds: ['p1'] })
  })

  it('holds nothing for any other refusal', async () => {
    put('posts', 'p1', draft())
    const over = { kind: 'dispatch' as const, refusal: { error: 'over_character_limit', message: 'Too long.' } }
    expect(await holdOnRefusal(over, hold('p1'))).toBeNull()
    expect(store.posts.p1.awaitingMedia).toBeUndefined()
  })

  it('holds a text-allowed post only when the upload made for it never arrived', async () => {
    put('posts', 'p1', draft({ platform: 'facebook' }))
    expect(await holdBeforeSend(hold('p1'))).toBeNull()

    put('upload_tickets', 't1', { post_ids: ['p1'], used: false, createdAt: new Date(NOW.getTime() - 60_000) })
    const body = await holdBeforeSend(hold('p1', { post: store.posts.p1 }))
    expect(body).toMatchObject({ error: 'awaiting_media', postId: 'p1', awaitingMedia: { status: 'waiting_for_media' } })
    expect(store.posts.p1.awaitingMedia).toBeDefined()
  })

  it('says how a text-allowed post goes out as text only, when the user wants that (#3599)', async () => {
    put('posts', 'p1', draft({ platform: 'facebook' }))
    put('upload_tickets', 't1', { post_ids: ['p1'], used: false, createdAt: new Date(NOW.getTime() - 60_000) })
    const body = await holdBeforeSend(hold('p1', { action: 'schedule', at: new Date(NOW.getTime() + 3_600_000) }))
    for (const message of [body?.message, (body?.awaitingMedia as Doc).message]) {
      expect(message).toContain(TEXT_ONLY_NOTE)
      expect(message).toEqual(expect.stringContaining('create_post'))
      expect(message).toEqual(expect.stringContaining('delete_post'))
    }

    // The new text draft, in the same routine run, on the same account: no
    // upload was asked for it, so its send goes ahead (the route schedules
    // it, awaiting-media-routes.test.ts) while the held draft keeps its hold.
    put('posts', 'p2', draft({ platform: 'facebook' }))
    expect(await holdBeforeSend(hold('p2', { action: 'schedule', at: new Date(NOW.getTime() + 3_600_000) }))).toBeNull()
    expect(store.posts.p2.awaitingMedia).toBeUndefined()
    expect(store.posts.p1.awaitingMedia).toBeDefined()
  })

  it('does not offer text only where the platform needs media', async () => {
    put('posts', 'p1', draft())
    const body = await holdOnRefusal(mediaRequired, hold('p1'))
    expect(body?.message).not.toContain(TEXT_ONLY_NOTE)
    expect(body?.message).not.toEqual(expect.stringContaining('text only'))
  })

  it('does not hold a text-allowed post whose upload arrived, or that the send would refuse anyway', async () => {
    put('posts', 'p1', draft({ platform: 'facebook' }))
    put('upload_tickets', 't1', { post_ids: ['p1'], used: true, createdAt: NOW })
    expect(await holdBeforeSend(hold('p1'))).toBeNull()

    put('upload_tickets', 't1', { post_ids: ['p1'], used: false, createdAt: NOW })
    guard.mockResolvedValueOnce({ error: 'over_character_limit' })
    expect(await holdBeforeSend(hold('p1'))).toBeNull()
    expect(store.posts.p1.awaitingMedia).toBeUndefined()
  })
})

describe('releasing it when the image arrives', () => {
  it('publishes an approved ChatGPT draft once its image is added', async () => {
    put('posts', 'p1', draft())
    await holdOnRefusal(mediaRequired, hold('p1'))
    addImage('p1')

    const outcome = await releaseAwaitingMedia({ postId: 'p1', workspaceId: 'w1', now: LATER })
    expect(outcome).toMatchObject({ postId: 'p1', sent: true, status: 'publishing' })
    expect(publish).toHaveBeenCalledWith(expect.objectContaining({ postId: 'p1', workspaceId: 'w1', actorId: 'u1', surface: 'internal_publish' }))
    // Spent: a second image does not send it again.
    expect(store.posts.p1.awaitingMedia).toBeUndefined()
    expect(await releaseAwaitingMedia({ postId: 'p1', workspaceId: 'w1', now: LATER })).toBeNull()
    expect(publish).toHaveBeenCalledTimes(1)
  })

  it('keeps the scheduled time it was approved for', async () => {
    const at = new Date(NOW.getTime() + 2 * 3_600_000)
    put('posts', 'p1', draft())
    await holdOnRefusal(mediaRequired, hold('p1', { action: 'schedule', at }))
    addImage('p1')

    const outcome = await releaseAwaitingMedia({ postId: 'p1', workspaceId: 'w1', now: LATER })
    expect(outcome).toMatchObject({ sent: true, status: 'scheduled', scheduledFor: at.toISOString() })
    expect(schedule).toHaveBeenCalledWith(expect.objectContaining({ postId: 'p1', at, surface: 'internal_schedule' }))
    expect(publish).not.toHaveBeenCalled()
  })

  it('publishes now when the approved time passed while it waited', async () => {
    const at = new Date(NOW.getTime() + 10 * 60_000)
    put('posts', 'p1', draft())
    await holdOnRefusal(mediaRequired, hold('p1', { action: 'schedule', at }))
    addImage('p1')
    expect(await releaseAwaitingMedia({ postId: 'p1', workspaceId: 'w1', now: LATER })).toMatchObject({ sent: true, status: 'publishing' })
    expect(schedule).not.toHaveBeenCalled()
  })

  it('leaves a draft nobody sent as a draft', async () => {
    put('posts', 'p1', draft())
    addImage('p1')
    expect(await releaseAwaitingMedia({ postId: 'p1', workspaceId: 'w1', now: LATER })).toBeNull()
    expect(publish).not.toHaveBeenCalled()
    expect(store.posts.p1.status).toBe('draft')
  })

  it('waits while the post still has no media', async () => {
    put('posts', 'p1', draft())
    await holdOnRefusal(mediaRequired, hold('p1'))
    expect(await releaseAwaitingMedia({ postId: 'p1', workspaceId: 'w1', now: LATER })).toBeNull()
    expect(store.posts.p1.awaitingMedia).toBeDefined()
  })

  it('says why when the send is refused after the image arrives', async () => {
    put('posts', 'p1', draft())
    await holdOnRefusal(mediaRequired, hold('p1'))
    addImage('p1')
    publish.mockResolvedValueOnce({
      ok: false,
      refusal: { kind: 'dispatch', refusal: { error: 'image_aspect_ratio', message: 'Instagram does not take this aspect ratio.' } },
    })

    const outcome = await releaseAwaitingMedia({ postId: 'p1', workspaceId: 'w1', now: LATER })
    expect(outcome).toMatchObject({
      sent: false,
      reason: 'refused',
      refusal: { error: 'image_aspect_ratio' },
      message: expect.stringContaining('Instagram does not take this aspect ratio.'),
    })
    expect(capture).toHaveBeenCalledWith(
      'u1',
      'post_awaiting_media_released',
      expect.objectContaining({ post_id: 'p1', sent: false, outcome: 'refused', refusal_code: 'image_aspect_ratio' }),
      undefined,
      { surface: 'mcp' }
    )
  })

  it('runs the account check first, as every send does', async () => {
    put('posts', 'p1', draft())
    await holdOnRefusal(mediaRequired, hold('p1'))
    addImage('p1')
    accountRefusal.mockResolvedValueOnce({ error: 'account_needs_reconnect', message: 'Reconnect Instagram.' })
    expect(await releaseAwaitingMedia({ postId: 'p1', workspaceId: 'w1', now: LATER })).toMatchObject({
      sent: false,
      refusal: { error: 'account_needs_reconnect' },
    })
    expect(publish).not.toHaveBeenCalled()
  })

  it('does not send once the approval is past its validity', async () => {
    put('posts', 'p1', draft())
    await holdOnRefusal(mediaRequired, hold('p1'))
    addImage('p1')
    const late = new Date(NOW.getTime() + AWAITING_MEDIA_APPROVAL_VALIDITY_MS + 1)

    expect(await releaseAwaitingMedia({ postId: 'p1', workspaceId: 'w1', now: late })).toMatchObject({ sent: false, reason: 'approval_expired' })
    expect(publish).not.toHaveBeenCalled()
    expect(store.posts.p1.awaitingMedia).toBeUndefined()
  })

  describe('a post approved days ahead: the 24 hours count from its scheduled time', () => {
    const DAY = 24 * 3_600_000
    const at = new Date(NOW.getTime() + 3 * DAY)
    const heldAhead = async () => {
      put('posts', 'p1', draft())
      await holdOnRefusal(mediaRequired, hold('p1', { action: 'schedule', at }))
      addImage('p1')
    }

    it('is valid until 24 hours after the scheduled time, not after the approval', async () => {
      await heldAhead()
      expect(readAwaitingMedia(store.posts.p1)?.validUntil).toEqual(new Date(at.getTime() + AWAITING_MEDIA_APPROVAL_VALIDITY_MS))
    })

    it('keeps its time when the image arrives two days after the approval, before that time', async () => {
      await heldAhead()
      const outcome = await releaseAwaitingMedia({ postId: 'p1', workspaceId: 'w1', now: new Date(NOW.getTime() + 2 * DAY) })
      expect(outcome).toMatchObject({ sent: true, status: 'scheduled', scheduledFor: at.toISOString() })
    })

    it('still publishes 23 hours after the scheduled time', async () => {
      await heldAhead()
      const outcome = await releaseAwaitingMedia({ postId: 'p1', workspaceId: 'w1', now: new Date(at.getTime() + 23 * 3_600_000) })
      expect(outcome).toMatchObject({ sent: true, status: 'publishing' })
    })

    it('does not send once 24 hours past the scheduled time', async () => {
      await heldAhead()
      const outcome = await releaseAwaitingMedia({
        postId: 'p1',
        workspaceId: 'w1',
        now: new Date(at.getTime() + AWAITING_MEDIA_APPROVAL_VALIDITY_MS + 1),
      })
      expect(outcome).toMatchObject({ sent: false, reason: 'approval_expired' })
      expect(publish).not.toHaveBeenCalled()
      expect(schedule).not.toHaveBeenCalled()
    })
  })

  it('drops the hold of a post sent another way', async () => {
    put('posts', 'p1', draft())
    await holdOnRefusal(mediaRequired, hold('p1'))
    put('posts', 'p1', { ...store.posts.p1, status: 'scheduled', content: { mediaUrls: [IMAGE] } })
    expect(await releaseAwaitingMedia({ postId: 'p1', workspaceId: 'w1', now: LATER })).toBeNull()
    expect(store.posts.p1.awaitingMedia).toBeUndefined()
    expect(publish).not.toHaveBeenCalled()
  })

  it('has a limit: the validity is never unlimited', () => {
    expect(Number.isFinite(AWAITING_MEDIA_APPROVAL_VALIDITY_MS)).toBe(true)
    expect(AWAITING_MEDIA_APPROVAL_VALIDITY_MS).toBeGreaterThan(0)
  })
})
