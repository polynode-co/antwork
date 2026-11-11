import { readFileSync } from 'fs'
import { join } from 'path'

import { isPermissionDenied } from '@/lib/firestore-errors'

/**
 * Signing out must not file an exception.
 *
 * The account-count hooks read `social_accounts` for the signed-in owner.
 * Firebase tears the auth token down before React re-runs the effect, so a read
 * already in flight comes back `permission-denied` — the rules working as
 * written, against a user on their way to /login. Both hooks guarded their
 * `setState` with a `cancelled` flag and then reported the error anyway, which
 * filed an `$exception` against a routine sign-out.
 *
 * Once, a user left `/workspace/…/posts`, two tabs landed on
 * `/login`, and two seconds later `workspace_account_counts.load` filed
 * "Missing or insufficient permissions." Nothing was broken. That issue feeds
 * the automated repair loop, which is why a false one costs more than a missing
 * one.
 */

function read(path: string): string {
  return readFileSync(join(process.cwd(), path), 'utf8')
}

const HOOKS = [
  'src/hooks/use-workspace-account-counts.ts',
  'src/hooks/use-owner-account-count.ts',
]

describe('isPermissionDenied', () => {
  it('recognises a Firestore rules refusal by its code, not its message', () => {
    expect(isPermissionDenied({ code: 'permission-denied' })).toBe(true)
    // The message is the same English for several causes; the code is the fact.
    expect(isPermissionDenied(new Error('Missing or insufficient permissions.'))).toBe(false)
  })

  it('is false for anything that is not an object carrying that code', () => {
    expect(isPermissionDenied({ code: 'unavailable' })).toBe(false)
    expect(isPermissionDenied(null)).toBe(false)
    expect(isPermissionDenied(undefined)).toBe(false)
    expect(isPermissionDenied('permission-denied')).toBe(false)
  })
})

describe('the account-count hooks', () => {
  it.each(HOOKS)('%s bails before reporting a sign-out denial', (path) => {
    const source = read(path)
    const guard = source.indexOf('if (cancelled || (isPermissionDenied(error) && !auth.currentUser)) return')
    const report = source.indexOf('reportClientFailure(error,')

    expect(guard).toBeGreaterThan(-1)
    expect(report).toBeGreaterThan(-1)
    // Order is the whole fix: guarding after the report changes nothing.
    expect(guard).toBeLessThan(report)
  })

  it.each(HOOKS)('%s still reports a failure that is not a sign-out', (path) => {
    // The catch must not have become a blanket swallow — a genuine read failure
    // (offline, a real rules bug while signed in) is still worth an issue.
    expect(read(path)).toContain('reportClientFailure(error,')
  })
})
