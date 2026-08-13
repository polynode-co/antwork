import { readdirSync, readFileSync, statSync } from 'fs'
import { join, relative, sep } from 'path'
import ts from 'typescript'

/**
 * Two unrelated failures must not share a `scope`.
 *
 * `scope` becomes the issue's grouping key — literally, via `api:${scope}` in
 * `api-error.ts`, and in practice everywhere else because it is the field a
 * human or an agent reads to find the call site. Two different bugs behind one
 * scope produce an issue that cannot be triaged: the occurrence count is the sum
 * of two unrelated things and the stack is whichever fired last.
 *
 * This exists because a bulk rescoping keyed on the *filename*, so every
 * `page.tsx` became `page` — and four genuinely different compose failures
 * (media upload on schedule, clone, unschedule, auto-save) all reported as
 * `page.compose_page`. That is the same failure the fingerprint rule exists to
 * prevent, reintroduced one level up.
 */

const ROOTS = [
  join(process.cwd(), 'src'),
  join(process.cwd(), 'agent-service/app/mcp/apps'),
]

/** Reporters and the argument index of their scope. */
const SCOPE_ARGUMENT_INDEX = new Map([
  ['serverErrorResponse', 1],
  ['reportServerError', 1],
  ['reportHandledError', 1],
  ['reportClientFailure', 1],
  ['reportBoundaryError', 1],
  ['reportUiError', 1],
  ['withRouteErrorReporting', 0],
])

/**
 * Scopes deliberately shared by more than one call site.
 *
 * Each entry needs a reason, and the reason has to be that the sites really are
 * the same failure — not that fixing them was inconvenient.
 */
const ALLOWED_DUPLICATES = new Map([
  // Both are "we could not resolve the Stripe customer for this webhook", and
  // they disambiguate with a `phase` property rather than a second issue.
  ['stripe.customer_lookup', 2],
])

const SKIP_DIRS = new Set(['node_modules', '.next', 'dist', 'build'])

type ScopeSite = { scope: string; file: string; line: number }

function collectFiles(root: string): string[] {
  const found: string[] = []
  const walk = (current: string) => {
    for (const entry of readdirSync(current)) {
      if (SKIP_DIRS.has(entry)) continue
      const full = join(current, entry)
      if (statSync(full).isDirectory()) walk(full)
      else if ((entry.endsWith('.ts') || entry.endsWith('.tsx')) && !entry.endsWith('.d.ts')) {
        found.push(full)
      }
    }
  }
  walk(root)
  return found
}

function scopesIn(file: string): ScopeSite[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  )
  const rel = relative(process.cwd(), file).split(sep).join('/')
  const found: ScopeSite[] = []

  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression
      const name = ts.isIdentifier(callee)
        ? callee.text
        : ts.isPropertyAccessExpression(callee)
          ? callee.name.text
          : undefined
      const index = name !== undefined ? SCOPE_ARGUMENT_INDEX.get(name) : undefined
      if (index !== undefined && node.arguments.length > index) {
        const arg = node.arguments[index]
        if (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg)) {
          found.push({
            scope: arg.text,
            file: rel,
            line: source.getLineAndCharacterOfPosition(arg.getStart(source)).line + 1,
          })
        }
      }
    }
    ts.forEachChild(node, visit)
  }

  ts.forEachChild(source, visit)
  return found
}

const sites = ROOTS.flatMap(collectFiles).flatMap(scopesIn)

const byScope = new Map<string, ScopeSite[]>()
for (const site of sites) {
  const list = byScope.get(site.scope) ?? []
  list.push(site)
  byScope.set(site.scope, list)
}

describe('reporter scope uniqueness', () => {
  it('finds scopes to check', () => {
    // Vacuity guard: asserted against the walk, not against an empty result.
    expect(sites.length).toBeGreaterThan(100)
  })

  it('no scope is reused by unrelated call sites', () => {
    const offenders = [...byScope.entries()]
      .filter(([scope, list]) => list.length > (ALLOWED_DUPLICATES.get(scope) ?? 1))
      .map(
        ([scope, list]) =>
          `'${scope}' used ${list.length}×: ${list.map((s) => `${s.file}:${s.line}`).join(', ')}`
      )

    // If two sites really are one failure, add the scope to ALLOWED_DUPLICATES
    // with the reason. Otherwise give each its own name — a scope should say
    // which call site failed, not which file it lives in.
    expect(offenders).toEqual([])
  })

  it('no scope is named after the file rather than the behaviour', () => {
    // `page.*` came from keying on the filename, so every route's `page.tsx`
    // collapsed into one namespace that names nothing.
    const vague = [...byScope.keys()].filter(
      (scope) => scope.startsWith('page.') || scope === 'page'
    )
    expect(vague).toEqual([])
  })
})
