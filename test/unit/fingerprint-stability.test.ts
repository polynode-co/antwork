import { readdirSync, readFileSync, statSync } from 'fs'
import { join, relative, sep } from 'path'
import ts from 'typescript'

/**
 * A grouping key must not contain an id or a message.
 *
 * This is the rule written down in `api-error.ts`, `server-error-reporting.ts` and
 * CLAUDE.md — `publish:${platform}:unclassified`, never `publish:${postId}` — and
 * it is the one rule where breaking it is silent. Nothing errors and no test
 * fails; PostHog just files a brand-new issue on every request, so the defect
 * never accumulates occurrences, never crosses a threshold, and never reaches
 * the repair loop. The instrumentation looks like it is working.
 *
 * Three ways this check used to be blind, all found by auditing it rather than
 * by it catching anything:
 *
 * 1. It collected `.tsx` files but parsed every one of them with
 *    `ScriptKind.TS`. 229 of 238 client files misparsed, dropping thousands of
 *    nodes — so the entire browser tree, which is exactly where a
 *    `reportUiError(..., { fingerprint: `ui:${postId}` })` would be written, was
 *    invisible.
 * 2. It only inspected `fingerprint:` properties. But the DEFAULT fingerprint is
 *    `api:${scope}` (`api-error.ts`), and `scope` is a plain argument — so
 *    `serverErrorResponse(error, `api.posts.${postId}`)` files an issue per post
 *    and was never looked at.
 * 3. `interpolatedNames` returned on the first property access, so any
 *    expression ending in `.scope` / `.platform` laundered whatever was inside
 *    it past the allowlist.
 */

const ROOT = join(process.cwd(), 'src')
const MCP_APPS = join(process.cwd(), 'agent-service/app/mcp/apps')

/**
 * Identifiers permitted inside a grouping key.
 *
 * Everything here is bounded — a platform is one of eight, a stage one of four,
 * a scope a hand-written dotted constant. Adding to this list asserts the value
 * has a small fixed range. `workspaceId` never will.
 */
const ALLOWED_INTERPOLATIONS = new Set([
  'platform',
  'stage',
  'scope',
  // `route.${kind}`, bounded to app | pages by `instrumentation.ts`.
  'kind',
  // `auth.sign_in.${method}`, bounded to email | google.
  'method',
  // The forwarded override parameter in `serverErrorResponse` itself. Callers
  // that pass it are checked at their own call site by the same rule.
  'fingerprint',
])

/** The property that carries the grouping key into PostHog. */
const FINGERPRINT_PROPS = new Set(['$exception_fingerprint', 'fingerprint'])

/**
 * Reporters and the argument index of their `scope`.
 *
 * `scope` is not decoration: `api-error.ts` defaults the fingerprint to
 * `api:${scope}`, so an interpolated scope is an interpolated fingerprint.
 */
const SCOPE_ARGUMENT_INDEX = new Map([
  ['serverErrorResponse', 1],
  ['reportServerError', 1],
  ['reportHandledError', 1],
  ['reportClientFailure', 1],
  ['reportBoundaryError', 1],
  ['reportUiError', 1],
  ['withRouteErrorReporting', 0],
])

const SKIP_DIRS = new Set(['node_modules', '.next', 'dist', 'build'])

type FingerprintSite = {
  file: string
  line: number
  what: string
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
 * A property access contributes its final name **and** everything inside it, so
 * `resolve(postId).scope` yields `postId` rather than laundering it behind an
 * allowlisted tail. A call contributes its callee and its arguments, so
 * `String(postId)` cannot smuggle a value past either.
 */
function interpolatedNames(node: ts.Node): string[] {
  const names: string[] = []

  /**
   * A plain field read like `args.platform` or `this.opts.stage` — no call, no
   * index. Reading a named field off a parameter tells you as much about
   * boundedness as reading the bare identifier would, so the tail name alone is
   * the thing to judge.
   */
  const isSimpleAccessChain = (expr: ts.Node): boolean =>
    ts.isIdentifier(expr) ||
    expr.kind === ts.SyntaxKind.ThisKeyword ||
    (ts.isPropertyAccessExpression(expr) && isSimpleAccessChain(expr.expression))

  const visit = (current: ts.Node) => {
    if (ts.isPropertyAccessExpression(current)) {
      names.push(current.name.text)
      // Only descend when the base is something that could be hiding a value —
      // a call, an index, a ternary. `resolve(postId).scope` and
      // `table[postId].platform` must not launder `postId` behind an
      // allowlisted tail, which is what the old early-return allowed.
      if (!isSimpleAccessChain(current.expression)) {
        visit(current.expression)
      }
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

/** True for a value that cannot vary between requests. */
function isLiteral(value: ts.Node): boolean {
  return (
    ts.isStringLiteral(value) ||
    ts.isNoSubstitutionTemplateLiteral(value) ||
    // `$exception_fingerprint: undefined` is the documented way to ask for
    // PostHog's automatic grouping instead of the scope-derived default — see
    // `instrumentation.ts`, where grouping on the scope would merge every route
    // error in the app into one issue. It is the absence of a key, not a key.
    (ts.isIdentifier(value) && value.text === 'undefined')
  )
}

function offendersIn(value: ts.Node): string[] {
  if (isLiteral(value)) {
    return []
  }
  return [...new Set(interpolatedNames(value).filter((id) => !ALLOWED_INTERPOLATIONS.has(id)))]
}

function analyze(file: string): FingerprintSite[] {
  const text = readFileSync(file, 'utf8')
  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    // TSX, or a `catch` inside a JSX expression container is dropped entirely.
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  )
  const rel = relative(process.cwd(), file).split(sep).join('/')
  const sites: FingerprintSite[] = []

  const record = (node: ts.Node, what: string, value: ts.Node) => {
    const offenders = offendersIn(value)
    if (offenders.length === 0) {
      return
    }
    sites.push({
      file: rel,
      line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
      what,
      text: value.getText(source),
      offenders,
    })
  }

  const visit = (node: ts.Node) => {
    // 1. An explicit fingerprint property.
    if (ts.isPropertyAssignment(node)) {
      const name = ts.isIdentifier(node.name)
        ? node.name.text
        : ts.isStringLiteral(node.name)
          ? node.name.text
          : undefined
      if (name && FINGERPRINT_PROPS.has(name)) {
        record(node, 'fingerprint', node.initializer)
      }
    }

    // 2. `{ fingerprint }` shorthand — the value is whatever that local holds,
    //    which this check cannot see, so it is refused outright rather than
    //    silently skipped as it used to be.
    if (ts.isShorthandPropertyAssignment(node) && FINGERPRINT_PROPS.has(node.name.text)) {
      sites.push({
        file: rel,
        line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
        what: 'fingerprint (shorthand)',
        text: node.getText(source),
        offenders: ['<shorthand: write the value inline so it can be checked>'],
      })
    }

    // 3. The `scope` argument, which becomes `api:${scope}` by default.
    if (ts.isCallExpression(node)) {
      const callee = node.expression
      const name = ts.isIdentifier(callee)
        ? callee.text
        : ts.isPropertyAccessExpression(callee)
          ? callee.name.text
          : undefined
      const index = name !== undefined ? SCOPE_ARGUMENT_INDEX.get(name) : undefined
      if (index !== undefined && node.arguments.length > index) {
        record(node, `${name}() scope`, node.arguments[index])
      }
    }

    ts.forEachChild(node, visit)
  }

  ts.forEachChild(source, visit)
  return sites
}

/** Real sites, counted off the AST rather than by substring. */
function countSites(): { fingerprints: number; scopes: number } {
  let fingerprints = 0
  let scopes = 0

  for (const file of [...collectFiles(ROOT), ...collectFiles(MCP_APPS)]) {
    const text = readFileSync(file, 'utf8')
    const source = ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      true,
      file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    )
    const visit = (node: ts.Node) => {
      if (ts.isPropertyAssignment(node)) {
        const name = ts.isIdentifier(node.name) ? node.name.text : undefined
        if (name && FINGERPRINT_PROPS.has(name)) fingerprints += 1
      }
      if (ts.isCallExpression(node)) {
        const callee = node.expression
        const name = ts.isIdentifier(callee) ? callee.text : undefined
        if (name && SCOPE_ARGUMENT_INDEX.has(name)) scopes += 1
      }
      ts.forEachChild(node, visit)
    }
    ts.forEachChild(source, visit)
  }

  return { fingerprints, scopes }
}

const violations = [...collectFiles(ROOT), ...collectFiles(MCP_APPS)].flatMap(analyze)
const counts = countSites()

describe('exception fingerprint stability', () => {
  it('finds fingerprint assignments to check', () => {
    // Counted off the AST. The previous version counted the substring
    // `fingerprint:`, which also matched `$exception_fingerprint:`, comments and
    // prose — so it double-counted 8 real sites as 16 and would have stayed
    // above its threshold with almost all of them renamed away.
    expect(counts.fingerprints).toBeGreaterThanOrEqual(6)
  })

  it('finds scope arguments to check', () => {
    // The scope surface is the larger one, and it was checked by nothing.
    expect(counts.scopes).toBeGreaterThan(100)
  })

  it('parses .tsx as TSX', () => {
    // Guards the bug this file shipped with: collecting .tsx and parsing it as
    // .ts silently drops JSX-nested code, which is most of the client tree.
    const tsx = collectFiles(ROOT).filter((f) => f.endsWith('.tsx'))
    expect(tsx.length).toBeGreaterThan(100)

    const diagnostics = tsx.slice(0, 40).reduce((total, file) => {
      const source = ts.createSourceFile(
        file,
        readFileSync(file, 'utf8'),
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX
      )
      return total + (source as unknown as { parseDiagnostics: unknown[] }).parseDiagnostics.length
    }, 0)
    expect(diagnostics).toBe(0)
  })

  it('no fingerprint or scope interpolates an unbounded value', () => {
    const report = violations.map(
      (site) => `${site.file}:${site.line} — ${site.what} \`${site.text}\` uses ${site.offenders.join(', ')}`
    )

    // An id or a message in the grouping key files a new PostHog issue per
    // occurrence, so the defect never accumulates and never gets triaged.
    // If the value really is bounded, add it to ALLOWED_INTERPOLATIONS above.
    expect(report).toEqual([])
  })
})
