import { join } from 'path'
import { analyzeTree, type CatchSite } from '../utils/catch-analysis'

/**
 * Every `catch` in the tree either reports its failure or says why it does not.
 *
 * This replaces `route-error-coverage.test.ts`, which checked the same idea three
 * ways too loosely: per *file* rather than per catch (a route with five catches
 * passed on one reporting call), by substring (a mention in a comment counted),
 * and over three of thirteen API groups. An audit of the tree found hundreds of
 * catch clauses that neither reported nor explained themselves, so their
 * failures never reached Error Tracking.
 *
 * It started as a ratchet against that baseline. All of them have since been
 * classified, so it now asserts unconditionally and anything new has to be
 * decided in the commit that introduces it — within the roots below, which are
 * the app itself and not the operator scripts beside it.
 *
 * Most catches should NOT file an exception, and the counts bear that out: of
 * the 617 sites here, the large majority carry the opt-out because they recover.
 * The three-tier rule in CLAUDE.md decides which are which, per call site.
 * Converting blindly would flood the repair loop with work it should not do,
 * which is a worse failure than the one this replaced.
 *
 * `.catch()` handlers are included alongside `catch` blocks. They are the blind
 * spot in the rethrow rule: a rejection handler on a promise nobody awaits
 * swallows the error completely, and there is no `try` statement to find.
 */

/**
 * What this gate covers — and, just as importantly, what it does not.
 *
 * `src/` is the shipped Next.js app; `agent-service/app/mcp/apps` is the MCP-App
 * iframes, which sit outside the Next project and until 2026-08-12 had no error
 * reporting of any kind across 66 catch clauses.
 *
 * **Deliberately excluded: `scripts/` and `agent-service/scripts/`** — roughly
 * 55 catch clauses between them. They are operator tools run by hand from a
 * laptop, not code that serves a request: they execute outside the Cloud Run
 * process, so `instrumentation.ts` never loads and the Python bridge is never
 * installed (`errors.install()` runs from the FastAPI lifespan, not at import).
 * Reporting from them would file issues against a service that was not running.
 *
 * That is a real gap, not a solved problem: `cleanup-duplicate-subscriptions.js`
 * and `process-deletion-request.js` mutate billing and compliance state, and a
 * half-completed run is currently invisible. Closing it needs a different
 * mechanism — an exit code and a log-based alert — not this gate.
 */
const ROOTS = [
  join(process.cwd(), 'src'),
  join(process.cwd(), 'agent-service/app/mcp/apps'),
]

const sites: CatchSite[] = analyzeTree(ROOTS)
const unclassified = sites.filter((site) => !site.compliant)

/**
 * Minimum sites expected from each root, checked separately.
 *
 * A single tree-wide threshold was not a guard. `src` alone yields ~540 sites,
 * so `sites.length > 400` stayed green even if the entire
 * `agent-service/app/mcp/apps` root — the 66-catch blind spot this test was
 * written for — disappeared from the walk. Per-root minimums are what make a
 * vanished root fail.
 */
const ROOT_MINIMUMS: Array<[string, number]> = [
  ['src', 450],
  // 46 since the calendar and media-gallery apps went (2026-10-15); the
  // floor guards against the root vanishing, not against fewer catches.
  ['agent-service/app/mcp/apps', 40],
]

describe('catch coverage', () => {
  it.each(ROOT_MINIMUMS)('still walks %s', (prefix, minimum) => {
    const found = sites.filter((site) => site.file.startsWith(prefix)).length
    expect(found).toBeGreaterThanOrEqual(minimum)
  })

  it('has no duplicate site keys', () => {
    // Two catches sharing a key would let one baseline entry excuse both.
    const keys = sites.map((site) => site.key)
    expect(keys.length).toBe(new Set(keys).size)
  })

  describe('every catch reports or opts out', () => {
    if (unclassified.length === 0) {
      it('nothing is unclassified', () => {
        // Deliberately asserts against the walk, not against the empty array.
        // `expect([]).toEqual([])` is true even if the analyzer regressed to
        // classifying everything compliant, which is the failure this guards.
        expect(sites.length).toBeGreaterThan(0)
        expect(unclassified).toEqual([])
      })
      return
    }

    it.each(unclassified.map((site) => [`${site.file}:${site.line}`, site]))(
      '%s reports its failure or carries the log-only opt-out',
      (_label, site) => {
        throw new Error(
          [
            `${(site as CatchSite).file}:${(site as CatchSite).line} neither reports nor opts out.`,
            '',
            'Decide the tier (see CLAUDE.md "Error reporting"), then either:',
            '  - report it: serverErrorResponse / reportServerError / reportHandledError / reportUiError',
            '  - rethrow it, if a boundary or onRequestError should own it',
            '  - opt out in the catch header:',
            '      // error-reporting: log-only — <why this recovers>',
          ].join('\n')
        )
      }
    )
  })
})
