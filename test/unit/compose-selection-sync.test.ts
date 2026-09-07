import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { shouldApplyDraftSelection } from '@/lib/compose/selection-sync'

/**
 * A post to two accounts reached one of them, and said it had worked.
 *
 * The composer seeds its account selection from the draft it is editing, and
 * the draft is also written BY that selection: picking the first account calls
 * `onDraftUpdate({ accountId })`. The draft came back carrying that single
 * account, the sync effect applied it, and every account picked during the
 * round trip was discarded.
 *
 * The request then carried one account. The server had nothing to reject, so
 * the composer showed a plain green success rather than its partial warning —
 * which is why nobody, including the logs, could say what had happened.
 */

describe('shouldApplyDraftSelection', () => {
  it('ignores the echo of our own write', () => {
    // The user picked A, then B. The draft write from A lands carrying [A].
    // Applying it would drop B.
    expect(shouldApplyDraftSelection(['acc_a', 'acc_b'], ['acc_a'])).toBe(false)
  })

  it('ignores it however many accounts are selected', () => {
    expect(shouldApplyDraftSelection(['a', 'b', 'c', 'd'], ['b'])).toBe(false)
  })

  it('seeds a selection from a draft the user actually opened', () => {
    // A different draft, bound to an account not currently selected.
    expect(shouldApplyDraftSelection([], ['acc_a'])).toBe(true)
    expect(shouldApplyDraftSelection(['acc_a'], ['acc_z'])).toBe(true)
  })

  it('still clears the selection when the draft goes away', () => {
    // How the canvas resets after a post is sent. An empty list is not an echo.
    expect(shouldApplyDraftSelection(['acc_a', 'acc_b'], [])).toBe(true)
  })

  it('applies a draft that adds an account, rather than only replacing', () => {
    expect(shouldApplyDraftSelection(['acc_a'], ['acc_a', 'acc_b'])).toBe(true)
  })
})

describe('the canvas uses the rule instead of overwriting', () => {
  const canvas = readFileSync(
    join(process.cwd(), 'src/components/workspace/compose-canvas.tsx'),
    'utf8'
  )

  it('guards the seed effect', () => {
    expect(canvas).toContain('shouldApplyDraftSelection(editPlatformsRefLocal.current, initialPlatforms)')
  })

  it('no longer sets the selection unconditionally', () => {
    // The shape of the bug: `if (mode !== 'review') setEditPlatformsLocal(...)`
    // with nothing between the check and the write.
    const effect = canvas.slice(
      canvas.indexOf('// Seed editPlatformsLocal from the draft'),
      canvas.indexOf('}, [initialPlatforms, mode])')
    )
    expect(effect).toMatch(/if \(!shouldApplyDraftSelection/)
  })
})

describe('a dropped target is recorded where it is dropped', () => {
  const route = readFileSync(
    join(process.cwd(), 'src/app/api/posts/create/route.ts'),
    'utf8'
  )

  it('emits an event from reject(), which had nine reasons and no telemetry', () => {
    const helper = route.slice(route.indexOf('const reject ='), route.indexOf('// CRITICAL: Validate media'))
    expect(helper).toContain('EVENTS.POST_TARGET_REJECTED')
    expect(helper).toContain('reason,')
  })

  it('does not put the user-facing message into a property breakdown', () => {
    // Scoped to the analytics payload: the `error` sentence still belongs on
    // the TargetResult the caller reads, just not on a countable property.
    // Comments stripped: the line above the payload explains the rule by
    // naming the fields it excludes, and a guard that fires on its own
    // rationale gets "fixed" by deleting the explanation.
    const payload = route
      .slice(
        route.indexOf('EVENTS.POST_TARGET_REJECTED'),
        route.indexOf('});', route.indexOf('EVENTS.POST_TARGET_REJECTED'))
      )
      .replace(/\/\/.*$/gm, '')
    expect(payload).toContain('reason,')
    expect(payload).not.toContain('error')
    expect(payload).not.toContain('accountId')
  })

  it('covers every rejection path, since they all funnel through reject()', () => {
    // If a future branch drops a target without calling reject(), it goes
    // unrecorded again — the whole defect. Nine today.
    const calls = route.match(/reject\(target,/g) ?? []
    expect(calls.length).toBeGreaterThanOrEqual(8)
  })
})
