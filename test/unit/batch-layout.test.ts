/**
 * A batch of moves checked as its final layout before any is made
 * (`judgeAccountMoves`, behind the agent's `schedule_post(schedules)` /
 * `update_post(updates)`).
 *
 * The moves run one after another, each leaving out the old times of the
 * posts still to move. When one in the middle was refused it stayed at its old
 * time, and a move made before it could already sit within X's 30 minutes of
 * it. Pinned: such a move is refused as `batch_conflict` naming that post,
 * a move refused on its own keeps the commit's own refusal, and the happy
 * paths (shift a run later, swap two) still all go through.
 */

jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: jest.fn(), adminDb: {} }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))

import { judgeAccountMoves, layoutRefusalPayload, type AccountLayout, type LayoutMove } from '@/lib/posts/batch-layout'

const T0 = Date.UTC(2027, 0, 5, 10, 0)
const min = (m: number) => T0 + m * 60 * 1000

function x(fixed: number[] = [], posting: AccountLayout['rules']['posting'] = null): AccountLayout {
  return { platform: 'x', rules: { platform: 'x', tier: 'paid', posting }, fixed }
}

const move = (postId: string, from: number, to: number): LayoutMove => ({ postId, from: min(from), at: min(to) })

function verdicts(moves: LayoutMove[], account: AccountLayout) {
  const out: Record<string, string> = {}
  for (const [id, v] of judgeAccountMoves(moves, account)) {
    out[id] = v.ok ? 'ok' : 'refusal' in v ? v.refusal.message : `batch_conflict:${v.dependsOn.join(',')}`
  }
  return out
}

describe('judgeAccountMoves', () => {
  it('lets a packed queue shift 30 minutes later in one batch', () => {
    // a 10:00, b 10:30, c 11:00 → 10:30, 11:00, 11:30; applied latest first.
    const moves = [move('c', 60, 90), move('b', 30, 60), move('a', 0, 30)]
    expect(verdicts(moves, x())).toEqual({ a: 'ok', b: 'ok', c: 'ok' })
  })

  it('lets two posts swap', () => {
    expect(verdicts([move('a', 0, 30), move('b', 30, 0)], x())).toEqual({ a: 'ok', b: 'ok' })
  })

  it('refuses the move that depends on one refused in the middle', () => {
    // A post outside the batch at 11:40 blocks c's move to 11:30; c stays at
    // 11:00, so b's move to 11:00 must not be made either, nor a's to 10:30
    // once b stays at 10:30.
    const moves = [move('c', 60, 90), move('b', 30, 60), move('a', 0, 30)]
    const out = verdicts(moves, x([min(100)]))
    expect(out.c).toBe('posting_too_close')
    expect(out.b).toBe('batch_conflict:c')
    expect(out.a).toBe('batch_conflict:b')
  })

  it('leaves alone the moves that do not need the refused post to leave', () => {
    // c blocked; a moves 10:00 → 09:00, nowhere near c.
    const out = verdicts([move('c', 60, 90), move('a', 0, -60)], x([min(100)]))
    expect(out).toEqual({ c: 'posting_too_close', a: 'ok' })
  })

  it('names a post already refused in an earlier step (`stays`)', () => {
    const moves: LayoutMove[] = [{ postId: 'c', from: min(60), at: min(60), stays: true }, move('b', 30, 60)]
    const out = verdicts(moves, x())
    expect(out).toEqual({ b: 'batch_conflict:c' })
  })

  it("holds the owner's own daily limit to the final layout", () => {
    // Owner allows 2 a day; one fixed post at 08:00. a and b both move into the
    // same day from the day after: only the first fits.
    const day = 24 * 60
    const account = x([min(-120)], { maxPostsPerDay: 2 } as AccountLayout['rules']['posting'])
    const out = verdicts([move('a', day + 60, 60), move('b', day + 120, 120)], account)
    expect(out.a).toBe('ok')
    expect(out.b).toBe('account_limit_reached')
  })

  it('says which entry the conflict came from', () => {
    const body = layoutRefusalPayload('b', { ok: false, dependsOn: ['c'] })
    expect(body).toMatchObject({ postId: 'b', error: 'batch_conflict', dependsOn: ['c'], retryable: false })
    expect(body.message).toContain('post c')
  })
})
