import { readdirSync, readFileSync, statSync } from 'fs'
import { join, relative, sep } from 'path'
import ts from 'typescript'

/**
 * A fingerprint is the grouping key, so it must not contain an id or a message.
 *
 * This is the rule already written down in `api-error.ts`, `server-error-reporting.ts`
 * and CLAUDE.md — `publish:${platform}:unclassified`, never `publish:${postId}` —
 * and it is the one rule where breaking it is silent. Nothing errors and no test
 * fails; PostHog just files a brand-new issue on every request, so the defect
 * never accumulates occurrences, never crosses an alert threshold, and never
 * reaches the repair loop. The instrumentation looks like it is working.
 *
 * Hence a source-level check rather than a runtime one: the damage is done at the
 * call site, and only the call site can be inspected for it.
 */

const ROOT = join(process.cwd(), 'src')

/**
 * Identifiers permitted inside a fingerprint template.
 *
 * Everything here is bounded — a platform is one of eight, a stage is one of a
 * handful, a scope is a hand-written dotted constant. Adding to this list means
 * asserting that the value has a small fixed range. `workspaceId` never will.
 */
const ALLOWED_INTERPOLATIONS = new Set([
  'platform',
  'stage',
  'scope',
  // The forwarded override parameter in `serverErrorResponse` itself. Callers
  // that pass it are checked at their own call site by the same rule.
  'fingerprint',
])

/** The property that carries the grouping key into PostHog. */
const FINGERPRINT_PROPS = new Set(['$exception_fingerprint', 'fingerprint'])

const SKIP_DIRS = new Set(['node_modules', '.next', 'dist', 'build'])

type FingerprintSite = {
  file: string
  line: number
  text: string
  offenders: string[]
}

function collectFiles(root: string): string[] {
  const found: string[] = []
  const walk = (current: string) => {
    for (const entry of readdirSync(current)) {
      if (SKIP_DIRS.has(entry)) {
        continue
      }
      const full = join(current, entry)
      if (statSync(full).isDirectory()) {
        walk(full)
      } else if ((entry.endsWith('.ts') || entry.endsWith('.tsx')) && !entry.endsWith('.d.ts')) {
        found.push(full)
      }
    }
  }
  walk(root)
  return found
}

/**
 * Every identifier the expression depends on.
 *
 * For a property access only the final name is taken (`args.platform` → `platform`),
 * because that is the part that carries the value. A call expression returns its
 * callee name too, so `String(postId)` cannot smuggle a value past the check.
 */
function interpolatedNames(node: ts.Node): string[] {
  const names: string[] = []

  const visit = (current: ts.Node) => {
    if (ts.isPropertyAccessExpression(current)) {
      names.push(current.name.text)
      return
    }
    if (ts.isIdentifier(current)) {
      names.push(current.text)
      return
    }
    ts.forEachChild(current, visit)
  }

  visit(node)
  return names
}

function analyze(file: string): FingerprintSite[] {
  const text = readFileSync(file, 'utf8')
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const rel = relative(process.cwd(), file).split(sep).join('/')
  const sites: FingerprintSite[] = []

  const visit = (node: ts.Node) => {
    if (ts.isPropertyAssignment(node)) {
      const name = ts.isIdentifier(node.name)
        ? node.name.text
        : ts.isStringLiteral(node.name)
          ? node.name.text
          : undefined

      if (name && FINGERPRINT_PROPS.has(name)) {
        const value = node.initializer
        // A plain string literal is always fine — it cannot vary.
        if (!ts.isStringLiteral(value) && !ts.isNoSubstitutionTemplateLiteral(value)) {
          const offenders = interpolatedNames(value).filter(
            (id) => !ALLOWED_INTERPOLATIONS.has(id)
          )
          if (offenders.length > 0) {
            sites.push({
              file: rel,
              line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
              text: value.getText(source),
              offenders: [...new Set(offenders)],
            })
          }
        }
      }
    }
    ts.forEachChild(node, visit)
  }

  ts.forEachChild(source, visit)
  return sites
}

/** Every fingerprint assignment in `src`, whether or not it is compliant. */
function allFingerprintAssignments(): number {
  let count = 0
  for (const file of collectFiles(ROOT)) {
    const text = readFileSync(file, 'utf8')
    for (const prop of FINGERPRINT_PROPS) {
      count += text.split(`${prop}:`).length - 1
    }
  }
  return count
}

const violations = collectFiles(ROOT).flatMap(analyze)

describe('exception fingerprint stability', () => {
  it('finds fingerprint assignments to check', () => {
    // If this hits zero the rest is vacuous — which would mean the property was
    // renamed and this test quietly stopped guarding anything.
    expect(allFingerprintAssignments()).toBeGreaterThan(5)
  })

  it('no fingerprint interpolates an unbounded value', () => {
    const report = violations.map(
      (site) =>
        `${site.file}:${site.line} — ${site.text} interpolates ${site.offenders.join(', ')}`
    )

    // An id or a message in the grouping key files a new PostHog issue per
    // occurrence, so the defect never accumulates and never gets triaged.
    // If the value really is bounded, add it to ALLOWED_INTERPOLATIONS above.
    expect(report).toEqual([])
  })
})
