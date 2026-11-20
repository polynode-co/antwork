/**
 * The order a batch of schedule changes runs in, and how it is held to its
 * final layout (`src/lib/posts/batch-run.ts`): the REST batches' port of the
 * agent service's `_BatchPlan` / `_run_batch` (#3096).
 *
 * The rules, as the agent states them: whatever leaves its queue first, then
 * later moves latest-first, earlier moves earliest-first, then everything
 * else in the order given; each entry told the posts that move after it; the
 * moves checked as one layout before the first is made, and again after one
 * fails on its own.
 */
import { planBatch, runBatch, type BatchEntry } from '@/lib/posts/batch-run'
import { judgeBatchLayout } from '@/lib/posts/batch-layout'

jest.mock('@/lib/posts/batch-layout', () => ({ judgeBatchLayout: jest.fn(async () => []) }))
const judge = judgeBatchLayout as jest.Mock

const at = (hour: number, minute = 0) => new Date(Date.UTC(2026, 11, 1, hour, minute)).toISOString()
const scheduled = (iso: string, over: Record<string, unknown> = {}) => ({
  status: 'scheduled', scheduledFor: { toDate: () => new Date(iso) }, workspaceId: 'ws-1', ...over,
})
const draft = { status: 'draft', workspaceId: 'ws-1' }
const entry = (postId: string, post: Record<string, unknown> | undefined, scheduledFor?: string, leavesQueue?: boolean): BatchEntry => ({
  postId, post, ...(scheduledFor ? { scheduledFor } : {}), ...(leavesQueue ? { leavesQueue } : {}),
})
const ids = (entries: BatchEntry[], order: number[]) => order.map((i) => entries[i].postId)

beforeEach(() => {
  jest.clearAllMocks()
  judge.mockResolvedValue([])
})

describe('planBatch', () => {
  it('runs later moves latest-first, so shifting a run later never lands on a post still waiting', () => {
    // 09:00, 09:30, 10:00 each 30 minutes later.
    const entries = [
      entry('a', scheduled(at(9)), at(9, 30)),
      entry('b', scheduled(at(9, 30)), at(10)),
      entry('c', scheduled(at(10)), at(10, 30)),
    ]
    const plan = planBatch(entries)
    expect(ids(entries, plan.order)).toEqual(['c', 'b', 'a'])
    expect(plan.movingAfter(2)).toEqual(['a', 'b'])
    expect(plan.movingAfter(0)).toEqual([])
  })

  it('runs earlier moves earliest-first', () => {
    const entries = [
      entry('c', scheduled(at(10)), at(9, 30)),
      entry('a', scheduled(at(9)), at(8, 30)),
      entry('b', scheduled(at(9, 30)), at(9)),
    ]
    expect(ids(entries, planBatch(entries).order)).toEqual(['a', 'b', 'c'])
  })

  it('puts what leaves the queue first, moves next, and everything else last in the order given', () => {
    const entries = [
      entry('draft-1', draft, at(12)),
      entry('later', scheduled(at(9)), at(11)),
      entry('next-slot', scheduled(at(9, 15))),
      entry('leaves', scheduled(at(9, 30)), undefined, true),
      entry('earlier', scheduled(at(10)), at(8)),
      entry('missing', undefined, at(13)),
    ]
    const plan = planBatch(entries)
    expect(ids(entries, plan.order)).toEqual(['leaves', 'later', 'earlier', 'draft-1', 'next-slot', 'missing'])
    // Only a scheduled post given a different time is a move.
    expect(entries.map((_, i) => plan.isMoving(i))).toEqual([false, true, false, false, true, false])
    expect(plan.moves(plan.order)).toEqual([
      { postId: 'later', scheduledFor: at(11) },
      { postId: 'earlier', scheduledFor: at(8) },
    ])
  })

  it('does not count a post scheduled again at its own time as a move', () => {
    const entries = [entry('a', scheduled(at(9)), at(9))]
    expect(planBatch(entries).isMoving(0)).toBe(false)
  })
})

describe('runBatch', () => {
  const run = (entries: BatchEntry[], failing: string[] = []) => {
    const calls: Array<{ id: string; movingAfter: string[] }> = []
    const plan = planBatch(entries)
    const rows = runBatch(
      entries,
      plan,
      async (i, movingAfter) => {
        calls.push({ id: entries[i].postId, movingAfter })
        const done = !failing.includes(entries[i].postId)
        return { row: `${entries[i].postId}:${done ? 'ok' : 'refused'}`, done }
      },
      (i, refused) => `${entries[i].postId}:layout:${'dependsOn' in refused.verdict ? refused.verdict.dependsOn.join(',') : 'rule'}`,
    )
    return { rows, calls }
  }

  it('answers rows in the order given, however the entries ran', async () => {
    const entries = [
      entry('a', scheduled(at(9)), at(9, 30)),
      entry('b', scheduled(at(9, 30)), at(10)),
      entry('d', draft, at(12)),
    ]
    const { rows, calls } = run(entries)
    expect(await rows).toEqual(['a:ok', 'b:ok', 'd:ok'])
    expect(calls.map((c) => c.id)).toEqual(['b', 'a', 'd'])
    // Each move is told the posts still to move after it.
    expect(calls[0].movingAfter).toEqual(['a'])
    expect(calls[1].movingAfter).toEqual([])
  })

  it('checks the moves as one layout before the first, and refuses the ones it names without running them', async () => {
    const entries = [
      entry('a', scheduled(at(9)), at(9, 30)),
      entry('b', scheduled(at(9, 30)), at(10)),
    ]
    judge.mockResolvedValueOnce([{ postId: 'a', verdict: { ok: false, dependsOn: ['x'] } }])
    const { rows, calls } = run(entries)
    expect(await rows).toEqual(['a:layout:x', 'b:ok'])
    expect(judge).toHaveBeenCalledWith('ws-1', [{ postId: 'b', scheduledFor: at(10) }, { postId: 'a', scheduledFor: at(9, 30) }], [])
    expect(calls.map((c) => c.id)).toEqual(['b'])
    // The refused move no longer moves: `b` is not told to ignore it.
    expect(calls[0].movingAfter).toEqual([])
  })

  it('checks the rest again, with the refused post staying, after a move fails on its own', async () => {
    const entries = [
      entry('a', scheduled(at(9)), at(9, 30)),
      entry('b', scheduled(at(9, 30)), at(10)),
      entry('c', scheduled(at(10)), at(10, 30)),
    ]
    judge
      .mockResolvedValueOnce([])
      // `c` was refused by its own commit, so `b`, moving to c's old time, conflicts.
      .mockResolvedValueOnce([{ postId: 'b', verdict: { ok: false, dependsOn: ['c'] } }])
      .mockResolvedValue([])
    const { rows, calls } = run(entries, ['c'])
    expect(await rows).toEqual(['a:ok', 'b:layout:c', 'c:refused'])
    expect(judge.mock.calls[1]).toEqual(['ws-1', [{ postId: 'b', scheduledFor: at(10) }, { postId: 'a', scheduledFor: at(9, 30) }], ['c']])
    expect(calls.map((c) => c.id)).toEqual(['c', 'a'])
  })

  it('asks for no layout when a single post moves', async () => {
    const entries = [entry('a', scheduled(at(9)), at(9, 30)), entry('d', draft, at(12))]
    await run(entries).rows
    expect(judge).not.toHaveBeenCalled()
  })

  it('checks each workspace\'s moves as its own layout', async () => {
    const entries = [
      entry('a', scheduled(at(9)), at(9, 30)),
      entry('b', scheduled(at(9), { workspaceId: 'ws-2' }), at(10)),
    ]
    await run(entries).rows
    expect(judge.mock.calls.map((c) => [c[0], c[1].map((m: { postId: string }) => m.postId)])).toEqual([
      ['ws-2', ['b']],
      ['ws-1', ['a']],
    ])
  })

  it('runs on when the layout cannot be read: each move is still checked by its own commit', async () => {
    const entries = [
      entry('a', scheduled(at(9)), at(9, 30)),
      entry('b', scheduled(at(9, 30)), at(10)),
    ]
    judge.mockRejectedValue(new Error('firestore down'))
    const onError = jest.fn()
    const plan = planBatch(entries)
    const rows = await runBatch(entries, plan, async (i) => ({ row: entries[i].postId, done: true }), () => 'refused', onError)
    expect(rows).toEqual(['a', 'b'])
    expect(onError).toHaveBeenCalledTimes(1)
  })
})
