/**
 * The hourly half of recurring posts (`src/lib/posts/recurrence/run.ts`):
 * repeats make their next post through `createPosts`, the evergreen queue fills
 * the account's next free slot, and every refusal skips one occurrence with its
 * reason instead of forcing it through.
 */
import { Timestamp } from 'firebase-admin/firestore'
import { MemoryFirestore } from '../utils/memory-firestore'

const db = new MemoryFirestore()
let paid = true
const createPosts = jest.fn()
const resolveNextSlot = jest.fn()
const captureServer = jest.fn(async () => {})

jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => db }))
jest.mock('@/lib/billing/analytics-access', () => ({ ownerHasRecurring: async () => paid }))
jest.mock('@/lib/posts/create-posts', () => ({ createPosts: (...a: unknown[]) => createPosts(...a) }))
jest.mock('@/lib/posts/next-slot', () => ({ resolveNextSlot: (...a: unknown[]) => resolveNextSlot(...a) }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: (...a: unknown[]) => captureServer(...(a as [])) }))
jest.mock('@/lib/log', () => ({ log: { warn: jest.fn(), info: jest.fn() } }))

import { runEvergreen, runRecurrences, runRepeats } from '@/lib/posts/recurrence/run'

const NOW = new Date('2026-11-07T12:00:00Z')
const at = (iso: string) => Timestamp.fromDate(new Date(iso))
const queued = (postId: string) => ({ posts: [{ ref: 'acc1', accountId: 'acc1', platform: 'x', postId, status: 'queued' }], queued: [] })
const rejected = (reason: string) => ({ posts: [{ ref: 'acc1', accountId: 'acc1', platform: 'x', status: 'rejected', reason, error: `${reason}!` }], queued: [] })

function seedSource(id = 'src1', over: Record<string, unknown> = {}) {
  db.seed('posts', id, { workspaceId: 'ws1', accountId: 'acc1', platform: 'x', content: { text: 'Original' }, ...over })
}

function seedRepeat(over: Record<string, unknown> = {}) {
  db.seed('recurrences', 'src1', {
    sourcePostId: 'src1',
    workspaceId: 'ws1',
    ownerId: 'owner1',
    createdBy: 'u1',
    accountId: 'acc1',
    platform: 'x',
    kind: 'repeat',
    status: 'active',
    repeat: { every: 1, unit: 'week', count: 2 },
    nextAt: at('2026-11-08T09:00:00Z'),
    made: 0,
    variants: ['Second take'],
    createdVia: 'mcp',
    ...over,
  })
}

beforeEach(() => {
  db.data.clear()
  paid = true
  createPosts.mockReset()
  resolveNextSlot.mockReset()
  captureServer.mockClear()
})

describe('repeats', () => {
  it('makes the next post at its time, with the rotated text, and advances', async () => {
    seedSource()
    seedRepeat({ made: 1 })
    createPosts.mockResolvedValue(queued('new1'))
    db.seed('posts', 'new1', {})
    const out = await runRepeats(NOW)
    expect(out).toMatchObject({ repeatsDue: 1, repeatPosts: 1 })
    const call = createPosts.mock.calls[0][0]
    expect(call).toMatchObject({
      workspaceId: 'ws1',
      ownerId: 'u1',
      status: 'scheduled',
      surface: 'recurrence',
      createdVia: 'mcp',
      requireResolvedAccount: true,
      entries: [{ ref: 'acc1', text: 'Second take' }],
    })
    expect(call.scheduledDate.toISOString()).toBe('2026-11-08T09:00:00.000Z')
    const rec = db.read('recurrences', 'src1')!
    expect(rec.made).toBe(2)
    expect(rec.lastPostId).toBe('new1')
    expect(db.read('posts', 'new1')?.recurrenceId).toBe('src1')
    // count 2 reached: ended.
    expect(rec).toMatchObject({ status: 'ended', statusReason: 'finished' })
  })

  it('skips an occurrence the duplicate rule refuses, and keeps the rhythm', async () => {
    seedSource()
    seedRepeat({ repeat: { every: 1, unit: 'week' } })
    createPosts.mockResolvedValue(rejected('duplicate_post'))
    await runRepeats(NOW)
    const rec = db.read('recurrences', 'src1')!
    expect(rec.lastSkip).toMatchObject({ reason: 'duplicate_post' })
    expect((rec.nextAt as Timestamp).toDate().toISOString()).toBe('2026-11-15T09:00:00.000Z')
    expect(rec.status).toBe('active')
    expect(captureServer).toHaveBeenCalledWith('u1', 'recurrence_occurrence_skipped', expect.objectContaining({ reason: 'duplicate_post' }))
  })

  it('leaves a repeat not yet due alone', async () => {
    seedSource()
    seedRepeat({ nextAt: at('2026-11-20T09:00:00Z') })
    expect(await runRepeats(NOW)).toMatchObject({ repeatsDue: 0 })
    expect(createPosts).not.toHaveBeenCalled()
  })

  it('skips a missed time instead of posting late', async () => {
    seedSource()
    seedRepeat({ nextAt: at('2026-11-07T08:00:00Z'), repeat: { every: 1, unit: 'day' } })
    await runRepeats(NOW)
    expect(createPosts).not.toHaveBeenCalled()
    expect(db.read('recurrences', 'src1')?.lastSkip).toMatchObject({ reason: 'missed' })
  })

  it('pauses on a Free owner and ends when the source is gone', async () => {
    seedSource()
    seedRepeat()
    paid = false
    await runRepeats(NOW)
    expect(db.read('recurrences', 'src1')).toMatchObject({ status: 'paused', statusReason: 'plan' })

    db.data.clear()
    paid = true
    seedRepeat()
    await runRepeats(NOW)
    expect(db.read('recurrences', 'src1')).toMatchObject({ status: 'ended', statusReason: 'source_deleted' })
    expect(createPosts).not.toHaveBeenCalled()
  })

  it('a failure on our side keeps the time for the next run', async () => {
    seedSource()
    seedRepeat()
    createPosts.mockResolvedValue({ posts: [{ ref: 'acc1', accountId: 'acc1', platform: 'x', status: 'failed' }], queued: [] })
    await runRepeats(NOW)
    expect((db.read('recurrences', 'src1')!.nextAt as Timestamp).toDate().toISOString()).toBe('2026-11-08T09:00:00.000Z')
  })
})

describe('the evergreen queue', () => {
  function seedEvergreen(id: string, last: string | null, over: Record<string, unknown> = {}) {
    seedSource(id, { content: { text: `Evergreen ${id}` } })
    db.seed('recurrences', id, {
      sourcePostId: id,
      workspaceId: 'ws1',
      ownerId: 'owner1',
      createdBy: 'u1',
      accountId: 'acc1',
      platform: 'x',
      kind: 'evergreen',
      status: 'active',
      evergreenPerWeek: 3,
      made: 0,
      variants: [],
      lastScheduledFor: last ? at(last) : null,
      ...over,
    })
  }

  it('fills the next free slot with the least recently sent post', async () => {
    seedEvergreen('e1', '2026-10-30T09:00:00Z')
    seedEvergreen('e2', '2026-10-20T09:00:00Z')
    resolveNextSlot.mockResolvedValue({ ok: true, at: new Date('2026-11-08T10:00:00Z') })
    createPosts.mockResolvedValue(queued('n1'))
    db.seed('posts', 'n1', {})
    expect(await runEvergreen(NOW)).toMatchObject({ evergreenAccounts: 1, evergreenPosts: 1 })
    expect(createPosts.mock.calls[0][0].entries[0].text).toBe('Evergreen e2')
    expect(db.read('recurrences', 'e2')).toMatchObject({ made: 1, lastPostId: 'n1' })
    expect(captureServer).toHaveBeenCalledWith('u1', 'evergreen_slot_filled', expect.objectContaining({ post_id: 'n1' }))
  })

  it('holds one evergreen post ahead at a time, at the week\'s pace', async () => {
    seedEvergreen('e1', '2026-11-09T09:00:00Z') // already one ahead
    seedEvergreen('e2', null)
    expect(await runEvergreen(NOW)).toMatchObject({ evergreenPosts: 0 })
    db.data.clear()
    seedEvergreen('e1', '2026-11-06T09:00:00Z') // 3/week → one every ~2.3 days
    seedEvergreen('e2', null)
    expect(await runEvergreen(NOW)).toMatchObject({ evergreenPosts: 0 })
    expect(resolveNextSlot).not.toHaveBeenCalled()
  })

  it('tries the next post when the duplicate rule refuses one, and stops on any other refusal', async () => {
    seedEvergreen('e1', '2026-10-01T09:00:00Z')
    seedEvergreen('e2', '2026-10-02T09:00:00Z')
    resolveNextSlot.mockResolvedValue({ ok: true, at: new Date('2026-11-08T10:00:00Z') })
    createPosts.mockResolvedValueOnce(rejected('duplicate_post')).mockResolvedValueOnce(queued('n2'))
    db.seed('posts', 'n2', {})
    expect(await runEvergreen(NOW)).toMatchObject({ evergreenPosts: 1 })
    expect(db.read('recurrences', 'e1')?.lastSkip).toMatchObject({ reason: 'duplicate_post' })

    db.data.clear()
    createPosts.mockReset()
    seedEvergreen('e1', '2026-10-01T09:00:00Z')
    seedEvergreen('e2', '2026-10-02T09:00:00Z')
    createPosts.mockResolvedValue(rejected('daily_cap_reached'))
    await runEvergreen(NOW)
    expect(createPosts).toHaveBeenCalledTimes(1)
  })

  it('without posting slots, skips and says so', async () => {
    seedEvergreen('e1', null)
    resolveNextSlot.mockResolvedValue({ ok: false, code: 'no_posting_slots', message: 'No slots.' })
    await runEvergreen(NOW)
    expect(db.read('recurrences', 'e1')?.lastSkip).toMatchObject({ reason: 'no_posting_slots' })
    expect(createPosts).not.toHaveBeenCalled()
  })

  it('fills only on the hours it is meant to', async () => {
    seedEvergreen('e1', null)
    resolveNextSlot.mockResolvedValue({ ok: true, at: new Date('2026-11-08T10:00:00Z') })
    createPosts.mockResolvedValue(queued('n1'))
    db.seed('posts', 'n1', {})
    expect(await runRecurrences(new Date('2026-11-07T13:00:00Z'))).toMatchObject({ evergreenPosts: 0 })
    expect(await runRecurrences(NOW)).toMatchObject({ evergreenPosts: 1 })
  })
})
