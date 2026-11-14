/**
 * MCP flows (2026-11-09): deleted posts
 * answer a tombstone, a no-slot account still gets a time for `next_slot`, a
 * media post needs no caption where the network takes none, X's limit says
 * what to do with more, and one publish at a time per post and platform.
 */
import { Timestamp } from 'firebase-admin/firestore'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = Record<string, any>

const docs = new Map<string, Loose>()
const updates: Array<{ path: string; data: Loose }> = []

function docRef(path: string) {
  return {
    path,
    get: async () => ({ exists: docs.has(path), id: path.split('/').pop(), data: () => docs.get(path), get: (k: string) => docs.get(path)?.[k] }),
    update: async (data: Loose) => {
      updates.push({ path, data })
      const current = { ...(docs.get(path) ?? {}) }
      for (const [k, v] of Object.entries(data)) {
        const parts = k.split('.')
        let node: Loose = current
        for (const p of parts.slice(0, -1)) node = node[p] = { ...(node[p] ?? {}) }
        const last = parts[parts.length - 1]
        if (v && typeof v === 'object' && (v as Loose).constructor?.name === 'DeleteTransform') delete node[last]
        else if (v && typeof v === 'object' && 'isEqual' in (v as Loose) && !(v instanceof Timestamp)) delete node[last]
        else node[last] = v
      }
      docs.set(path, current)
    },
  }
}

jest.mock('@/lib/firebase-admin', () => {
  const db = {
    collection: (c: string) => ({ doc: (id: string) => docRef(`${c}/${id}`) }),
    runTransaction: async (fn: (tx: Loose) => Promise<unknown>) =>
      fn({ get: (ref: Loose) => ref.get(), update: (ref: Loose, data: Loose) => ref.update(data) }),
  }
  return { getAdminDb: () => db, adminDb: db }
})

const findNextPostingSlot = jest.fn()
jest.mock('@/lib/posts/daily-cap', () => ({
  findNextPostingSlot: (...args: unknown[]) => findNextPostingSlot(...args),
  readPostingSettings: async () => ({ maxPostsPerDay: 3 }),
}))

const fetchCreator = jest.fn()
jest.mock('@/lib/platforms/tiktok/token', () => ({ refreshTikTokToken: jest.fn(async () => undefined) }))
jest.mock('@/lib/platforms/tiktok/creator-info', () => ({ fetchTikTokCreatorInfo: (...args: unknown[]) => fetchCreator(...args) }))

import { clearTikTokCreatorInfoCache, loadTikTokCreatorInfo } from '@/lib/platforms/tiktok/creator-info-server'
import { deletedPostTombstone } from '@/lib/posts/agent-post-reads'
import { resolveNextSlot } from '@/lib/posts/next-slot'
import { isTextRequired } from '@/lib/platforms/common/media-specs'
import { checkTextForPublish, X_PREMIUM_NOTE } from '@/lib/posts/post-readiness'
import { PUBLISH_CLAIM_TTL_MS, claimPublish, heldClaimOutcome, releasePublishClaim } from '@/lib/posts/publish-claim'

beforeEach(() => {
  docs.clear()
  updates.length = 0
  findNextPostingSlot.mockReset()
})

describe('get_post on a deleted post', () => {
  const deletedAt = Timestamp.fromDate(new Date('2026-11-08T10:00:00Z'))

  it('says the platform-side delete is still queued until the task records it', () => {
    const tomb = deletedPostTombstone('p1', {
      platform: 'youtube', deletedAt, platformDeletionQueuedFor: ['youtube'], platformDeletionUnsupported: [],
    })
    expect(tomb).toMatchObject({ id: 'p1', status: 'deleted', platform: 'youtube', platformDeletion: { youtube: 'queued' } })
    expect(tomb.deletedAt).toContain('2026-11-08T10:00:00')
  })

  it('reads done, failed (with why) and unsupported from what the delete wrote', () => {
    expect(deletedPostTombstone('p1', { platform: 'x', deletedAt, platformDeletionQueuedFor: ['x'], platformDeletedAt: { x: deletedAt } }).platformDeletion).toEqual({ x: 'done' })
    expect(
      deletedPostTombstone('p1', { platform: 'x', deletedAt, platformDeletionQueuedFor: ['x'], platformDeletionError: { x: { message: 'gone' } } }).platformDeletion,
    ).toEqual({ x: { status: 'failed', message: 'gone' } })
    expect(deletedPostTombstone('p1', { platform: 'instagram', deletedAt, platformDeletionQueuedFor: [], platformDeletionUnsupported: ['instagram'] }).platformDeletion).toEqual({ instagram: 'unsupported' })
  })

  it('says a post left live was never asked to go, and claims nothing for an older record', () => {
    expect(deletedPostTombstone('p1', { platform: 'linkedin', deletedAt, platformDeletionQueuedFor: [] }).platformDeletion).toEqual({ linkedin: 'not_requested' })
    expect(deletedPostTombstone('p1', { platform: 'linkedin', deletedAt }).platformDeletion).toEqual({})
  })
})

describe('next_slot on an account with no posting slots', () => {
  const noSlots = { ok: false, code: 'no_posting_slots', message: 'no slots', soonestAt: '2026-11-09T12:31:00.000Z' }

  it('uses the workspace preferred times as daily slots, and says so', async () => {
    docs.set('workspaces/ws1', { ownerId: 'u1', settings: { defaultPostingSchedule: { timezone: 'Europe/Madrid', preferredTimes: ['18:00', '09:00', 'nope'] } } })
    findNextPostingSlot
      .mockResolvedValueOnce(noSlots)
      .mockResolvedValueOnce({ ok: true, at: new Date('2026-11-10T08:00:00Z'), slot: { day: 2, time: '09:00' }, timezone: 'Europe/Madrid' })
    const next = (await resolveNextSlot({ workspaceId: 'ws1', accountId: 'a1', platform: 'x', fallback: true })) as Loose
    expect(next.ok).toBe(true)
    expect(next.fallback.source).toBe('workspace_preferred_times')
    expect(next.fallback.message).toContain('09:00, 18:00')
    const posting = findNextPostingSlot.mock.calls[1][0].posting
    expect(posting.maxPostsPerDay).toBe(3)
    expect(posting.slots).toHaveLength(14)
  })

  it('without preferred times, takes the soonest time the limits allow', async () => {
    docs.set('workspaces/ws1', { ownerId: 'u1', settings: {} })
    findNextPostingSlot.mockResolvedValueOnce(noSlots)
    const next = (await resolveNextSlot({ workspaceId: 'ws1', accountId: 'a1', platform: 'x', fallback: true })) as Loose
    expect(next).toMatchObject({ ok: true, fallback: { source: 'soonest_free_time' } })
    expect(next.at.toISOString()).toBe('2026-11-09T12:31:00.000Z')
    expect(next.slot).toMatchObject({ time: '12:31', timezone: 'UTC' })
  })

  it('still refuses where the caller did not ask for a fallback (the composer)', async () => {
    docs.set('workspaces/ws1', { ownerId: 'u1', settings: { defaultPostingSchedule: { preferredTimes: ['09:00'] } } })
    findNextPostingSlot.mockResolvedValueOnce(noSlots)
    const next = await resolveNextSlot({ workspaceId: 'ws1', accountId: 'a1', platform: 'x' })
    expect(next).toMatchObject({ ok: false, code: 'no_posting_slots' })
    expect(findNextPostingSlot).toHaveBeenCalledTimes(1)
  })
})

describe('a post with media and no caption', () => {
  it.each(['x', 'facebook', 'instagram', 'threads'])('goes out on %s', (platform) => {
    expect(isTextRequired(platform, { hasMedia: true })).toBe(false)
    expect(checkTextForPublish(platform, '', { hasMedia: true })).toBeNull()
  })

  it.each(['linkedin', 'youtube', 'pinterest', 'bluesky'])('is still refused on %s', (platform) => {
    expect(isTextRequired(platform, { hasMedia: true })).toBe(true)
    expect(checkTextForPublish(platform, '', { hasMedia: true })).toMatchObject({ error: 'text_required' })
  })

  it('without media, X says either one does', () => {
    expect(checkTextForPublish('x', '  ')?.message).toContain('no text and no media')
  })
})

describe("X's limit", () => {
  it('names the 280 limit regardless of Premium, and the reply route for the rest', () => {
    expect(X_PREMIUM_NOTE).toContain('280 characters, with or without X Premium')
    expect(X_PREMIUM_NOTE).toContain('reply_to_comment (post_id, no comment_id)')
  })
})

describe('one publish at a time per post and platform', () => {
  it('a second delivery while the first is posting gets no claim', async () => {
    docs.set('posts/p1', { status: 'scheduled' })
    const now = Date.now()
    expect(await claimPublish('p1', 'youtube', 0, now)).not.toBeNull()
    expect(await claimPublish('p1', 'youtube', 0, now + 30_000)).toBeNull()
    // Another platform's claim is its own.
    expect(await claimPublish('p1', 'x', 0, now + 30_000)).not.toBeNull()
  })

  it('a claim given back after a failed call lets the retry run', async () => {
    docs.set('posts/p1', { status: 'scheduled' })
    const now = Date.now()
    await claimPublish('p1', 'instagram', 0, now)
    await releasePublishClaim('p1', 'instagram')
    expect(await claimPublish('p1', 'instagram', 1, now + 60_000)).not.toBeNull()
  })

  it('an abandoned claim frees itself after the TTL', async () => {
    docs.set('posts/p1', { status: 'scheduled' })
    const now = Date.now()
    await claimPublish('p1', 'youtube', 0, now)
    expect(await claimPublish('p1', 'youtube', 4, now + PUBLISH_CLAIM_TTL_MS - 1000)).toBeNull()
    expect(await claimPublish('p1', 'youtube', 0, now + PUBLISH_CLAIM_TTL_MS + 1000)).not.toBeNull()
  })

  it('the publish route takes the claim before calling the platform, and gives it back only on a throw', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const route = require('fs').readFileSync('src/app/api/posts/publish/[platform]/route.ts', 'utf8') as string
    const claim = route.indexOf('await claimPublish(')
    const call = route.indexOf('result = await publishWithPlatform(')
    const release = route.indexOf('await releasePublishClaim(')
    expect(claim).toBeGreaterThan(0)
    expect(claim).toBeLessThan(call)
    expect(release).toBeGreaterThan(call)
    expect(route.slice(call, release)).toContain('catch (rawErr)')
  })
})

describe('a delivery that finds the claim held (#2924)', () => {
  // When attempt 0 takes the claim and its instance dies, attempt 1 used to
  // get 200 "in progress", which ended the task for good.
  it('retries while attempts remain, and gives up only on the last one', () => {
    expect(heldClaimOutcome(0, 5)).toBe('retry')
    expect(heldClaimOutcome(3, 5)).toBe('retry')
    expect(heldClaimOutcome(4, 5)).toBe('give_up')
  })

  it('answers non-2xx on retry, and marks the post failed without posting on give-up', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const route = require('fs').readFileSync('src/app/api/posts/publish/[platform]/route.ts', 'utf8') as string
    const held = route.slice(route.indexOf('if (!claim) {'), route.indexOf('result = await publishWithPlatform('))
    expect(held).toContain('{ status: 409 }')
    expect(held).toContain("status: 'failed'")
    expect(held).toContain("'publish_interrupted'")
    expect(held).toContain("can't tell whether the post went out")
    // The queue's attempts all fall inside the claim's TTL: 60+120+240+480s.
    expect(60 + 120 + 240 + 480).toBeLessThan(PUBLISH_CLAIM_TTL_MS / 1000)
  })
})

describe('TikTok creator info in a batch', () => {
  beforeEach(() => {
    clearTikTokCreatorInfoCache()
    fetchCreator.mockReset()
  })

  it('asks TikTok once for several posts on one account, the composer always fresh', async () => {
    fetchCreator.mockResolvedValue({ privacyLevelOptions: ['SELF_ONLY'] })
    await Promise.all([1, 2, 3].map(() => loadTikTokCreatorInfo('acc', { platform: 'tiktok' })))
    expect(fetchCreator).toHaveBeenCalledTimes(1)
    await loadTikTokCreatorInfo('acc', { platform: 'tiktok' }, { fresh: true })
    expect(fetchCreator).toHaveBeenCalledTimes(2)
  })

  it('never keeps a failure', async () => {
    fetchCreator.mockRejectedValueOnce(new Error('rate limited')).mockResolvedValue({ privacyLevelOptions: [] })
    await expect(loadTikTokCreatorInfo('acc', {})).rejects.toThrow('rate limited')
    await expect(loadTikTokCreatorInfo('acc', {})).resolves.toEqual({ privacyLevelOptions: [] })
  })
})
