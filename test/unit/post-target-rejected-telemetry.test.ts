import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * `reject()` had NINE rejection reasons and emitted no telemetry at all.
 *
 * It lived in /api/posts/create until the fan-out rules were lifted into
 * `src/lib/posts/create-posts.ts` so the MCP tools and the public API could
 * reach them too. This guard follows the code rather than the route, because
 * what it protects is the rule that every path dropping a target records it —
 * and that rule now has more than one caller depending on it.
 *
 * A refused target never becomes a post document, so it leaves no trace in
 * Firestore either, and the publish worker it never reaches emits nothing. On
 * 2026-09-07 a post addressed to two accounts reached one of them, and there
 * was no way to tell afterwards whether the second had been refused and why,
 * or had simply never been sent — every hypothesis had to be ruled out one at
 * a time, and the answer was never found.
 */

describe('a dropped target is recorded where it is dropped', () => {
  const route = readFileSync(
    join(process.cwd(), 'src/lib/posts/create-posts.ts'),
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
