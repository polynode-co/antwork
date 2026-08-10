import { readdirSync, readFileSync, statSync } from 'fs'
import { join, relative } from 'path'

/**
 * Guards that every route in the covered directories reports its failures.
 *
 * Like `social-connect-coverage.test.ts`, this is a coverage test over source
 * text rather than behaviour, for the same reason: the bug is an absence.
 *
 * `onRequestError` in `src/instrumentation.ts` reports everything Next catches,
 * but Next only catches what a handler *throws*. The house pattern is to catch,
 * `console.error`, and return a 500 — which Next never sees. On 2026-08-10 an
 * audit found 64 of 68 route files in exactly that shape, and the PostHog
 * project had two `$exception` events in its entire history. Nothing errored
 * and no test failed; Error Tracking was simply empty.
 *
 * A route that genuinely should not report says so out loud with the opt-out
 * marker, which makes the decision reviewable in the diff rather than
 * accidental. The failure mode this exists to catch returns the moment someone
 * adds the next route.
 */

const API_DIR = join(process.cwd(), 'src/app/api')

/**
 * Directories under `src/app/api` where reporting is mandatory.
 *
 * Not the whole tree yet: the rollout is staged, and asserting on routes that
 * have not been converted would make this test a permanent failure rather than
 * a guard. Extend the list as each group lands.
 */
const COVERED = [
  'internal',
  'posts',
  'cron',
]

const REPORTING_MARKERS = [
  'serverErrorResponse(',
  'withRouteErrorReporting(',
  'reportServerError(',
]

/**
 * The opt-out. Put it in the catch block of a route that must not report, with
 * the reason on the same line:
 *
 *   // error-reporting: log-only — proxies arbitrary third-party URLs
 */
const OPT_OUT_MARKER = 'error-reporting: log-only'

function routeFilesUnder(dir: string): string[] {
  const found: string[] = []
  const walk = (current: string) => {
    for (const entry of readdirSync(current)) {
      const full = join(current, entry)
      if (statSync(full).isDirectory()) {
        walk(full)
      } else if (entry === 'route.ts') {
        found.push(full)
      }
    }
  }
  walk(dir)
  return found
}

const covered = COVERED.flatMap((group) => routeFilesUnder(join(API_DIR, group)))

describe('API route error-reporting coverage', () => {
  it('finds routes to check (guards against a broken glob)', () => {
    // A silently empty list would make every assertion below vacuous.
    expect(covered.length).toBeGreaterThan(10)
  })

  it.each(covered.map((f) => [relative(process.cwd(), f), f]))(
    '%s reports its failures',
    (_label, file) => {
      const source = readFileSync(file, 'utf8')
      const reports = REPORTING_MARKERS.some((marker) => source.includes(marker))
      const optedOut = source.includes(OPT_OUT_MARKER)

      // Either it reports, or it says in the source why it does not.
      expect(reports || optedOut).toBe(true)
    }
  )
})
