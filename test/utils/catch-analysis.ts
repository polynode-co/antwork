import { readdirSync, readFileSync, statSync } from 'fs'
import { join, relative, sep } from 'path'
import ts from 'typescript'

/**
 * Finds every `catch` clause in the tree and decides whether it reports.
 *
 * Shared by `test/unit/catch-coverage.test.ts`. It lives here rather than in the
 * test because the same analysis has to run over two trees that have nothing
 * else in common — `src/` and the MCP-App iframes under
 * `agent-service/app/mcp/apps/`, which are outside the Next project entirely.
 *
 * Why an AST and not a substring search, which is what the test this replaces
 * did: `source.includes('serverErrorResponse(')` counts a mention inside a
 * comment, inside a string, or in an import that the catch never calls. It also
 * cannot tell which of a file's catch blocks the call was in, so a route with
 * five catches passed on one reporting call. The bug being guarded against is an
 * absence, and a check that can be satisfied by writing the right word in a
 * comment does not guard against it.
 */

/** Functions whose presence in a catch block means the failure was reported. */
const REPORTERS = new Set([
  'reportServerError',
  'reportHandledError',
  'reportBoundaryError',
  'reportSocialCallbackError',
  'serverErrorResponse',
  // `serverErrorResponse`'s counterpart for /api/v1: reports through
  // `reportServerError`, then answers in the public error envelope instead of
  // the first-party routes' flat `{ error: string }`.
  'apiServerError',
  // Conditionally files an `$exception` and always emits a product event, so a
  // catch that calls it has made the decision this gate exists to force.
  'reportClientFailure',
  'captureException',
  'captureExceptionImmediate',
  'reportUiError',
])

/**
 * The opt-out. Goes in the catch header, with the reason on the same line:
 *
 *   } catch (error) {
 *     // error-reporting: log-only — proxies arbitrary third-party URLs
 */
const OPT_OUT_MARKER = 'error-reporting: log-only'

/** A reason shorter than this is not a reason. */
const MIN_REASON_LENGTH = 12

/**
 * Reasons that say nothing, and must never come back.
 *
 * These were emitted in bulk by a script that pattern-matched surrounding code
 * rather than reading it. 124 sites shared five strings, and an audit found the
 * two largest were mostly false — "the UI falls back to the path below" where
 * the path below was a `toast.error`. A wrong reason is worse than no comment,
 * because it reads as reviewed.
 */
const BANNED_REASONS = [
  'a recoverable step; the ui falls back to the path below',
  'a background best-effort call; the ui does not depend on its result',
  'a recoverable step inside the oauth flow; the branch below handles the failure',
  'a recoverable step; the fallback below is the designed path',
  'an unformattable date falls back to the raw value',
  'browser storage or clipboard access is permission-gated and best-effort',
]

/**
 * Pull the reason out of a marker, or return null if the marker is bare.
 *
 * The dash has to be on the marker's own line. Searching the whole comment block
 * for any hyphen meant a bare `// error-reporting: log-only` followed by
 * `// this is a well-known non-issue` passed — the hyphen came from
 * "well-known" and the "reason" was the rest of an unrelated sentence.
 */
function reasonFor(region: string): string | null {
  const markerAt = region.indexOf(OPT_OUT_MARKER)
  if (markerAt === -1) {
    return null
  }

  const afterMarker = region.slice(markerAt + OPT_OUT_MARKER.length)
  const endOfLine = afterMarker.indexOf('\n')
  const markerLine = endOfLine === -1 ? afterMarker : afterMarker.slice(0, endOfLine)

  const dashAt = markerLine.search(/[—-]/)
  if (dashAt === -1) {
    return null
  }

  // The reason may wrap onto following comment lines; take them all so the
  // length check and the banned-phrase check see the whole sentence.
  const rest = markerLine.slice(dashAt + 1) + ' ' + afterMarker.slice(markerLine.length)
  const reason = rest
    .split('\n')
    .map((line) => line.replace(/^\s*(\/\/|#)\s?/, '').trim())
    .join(' ')
    .trim()

  return reason.length >= MIN_REASON_LENGTH ? reason : null
}

/** True when the reason is one of the known-meaningless generated strings. */
export function isBannedReason(reason: string): boolean {
  const normalized = reason.toLowerCase().replace(/\s+/g, ' ').trim()
  return BANNED_REASONS.some((banned) => normalized.startsWith(banned.slice(0, 45)))
}

const EXTENSIONS = ['.ts', '.tsx']
const SKIP_DIRS = new Set(['node_modules', '.next', 'dist', 'build', '__pycache__'])

export type ComplianceReason =
  | 'reports'
  | 'rethrows'
  | 'opt-out'
  | 'conditional-rethrow'
  | 'none'

export type CatchSite = {
  /** Repo-relative, POSIX-separated. */
  file: string
  /** 1-based line of the `catch` keyword. */
  line: number
  /**
   * Stable identity for the baseline: `<file>::<enclosing declaration>::<n>`.
   *
   * Deliberately not `file:line`. Line numbers move whenever anything above them
   * changes, so a line-keyed baseline would go stale on edits that have nothing
   * to do with error reporting, and every branch would conflict in it.
   */
  key: string
  compliant: boolean
  reason: ComplianceReason
}

function isTypeScriptSource(name: string): boolean {
  return EXTENSIONS.some((ext) => name.endsWith(ext)) && !name.endsWith('.d.ts')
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
      } else if (isTypeScriptSource(entry)) {
        found.push(full)
      }
    }
  }
  walk(root)
  return found
}

/** True for the node kinds that introduce their own `this`/return scope. */
function isFunctionLike(node: ts.Node): boolean {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isConstructorDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node)
  )
}

/**
 * Walks a catch block, stopping at any nested catch clause.
 *
 * A nested catch is its own site and is analyzed separately — letting its
 * reporting call satisfy the outer catch would mean an inner `try` covers for an
 * outer one that handles a completely different failure.
 */
function walkBlock(
  block: ts.Node,
  visit: (node: ts.Node) => void,
  { crossFunctions }: { crossFunctions: boolean }
): void {
  const recurse = (node: ts.Node) => {
    if (ts.isCatchClause(node)) {
      return
    }
    if (!crossFunctions && isFunctionLike(node)) {
      return
    }
    visit(node)
    ts.forEachChild(node, recurse)
  }
  ts.forEachChild(block, recurse)
}

/** A reporting call anywhere in the block, including inside callbacks. */
function reports(body: ts.Node): boolean {
  let found = false
  walkBlock(
    body,
    (node) => {
      if (found || !ts.isCallExpression(node)) {
        return
      }
      const callee = node.expression
      const name = ts.isIdentifier(callee)
        ? callee.text
        : ts.isPropertyAccessExpression(callee)
          ? callee.name.text
          : undefined
      if (name && REPORTERS.has(name)) {
        found = true
      }
    },
    { crossFunctions: true }
  )
  return found
}

/**
 * A `throw` that propagates out of this catch.
 *
 * Rethrowing is compliant because the error keeps travelling: on the server
 * `onRequestError` in `src/instrumentation.ts` reports whatever Next catches, and
 * in the browser it reaches an error boundary. Forcing these to report as well
 * would file the same defect twice.
 *
 * Nested functions are NOT crossed — a `throw` inside a callback declared in the
 * catch rejects that callback's promise, it does not propagate out of the catch.
 */
function rethrows(body: ts.Node): boolean {
  let found = false

  const recurse = (node: ts.Node) => {
    if (found) return
    // A nested `try` catches its own throws, so a `throw` inside one does NOT
    // propagate out of this catch. Counting it meant `try { throw err } catch {}`
    // classified the outer catch as "the error keeps travelling" while it
    // swallowed everything — the highest-leverage way to fool this gate.
    if (ts.isTryStatement(node)) {
      // Only the `finally` block can still propagate.
      if (node.finallyBlock) recurse(node.finallyBlock)
      return
    }
    if (ts.isCatchClause(node)) return
    if (isFunctionLike(node)) return
    if (ts.isThrowStatement(node)) {
      found = true
      return
    }
    ts.forEachChild(node, recurse)
  }

  ts.forEachChild(body, recurse)
  return found
}

/**
 * True when the block's only `throw` sits inside a branch.
 *
 * A conditional rethrow is not the same guarantee as an unconditional one: on
 * the branch that does not throw, the error is swallowed. Seven sites were
 * classified compliant while doing exactly that — `signed-url/route.ts` rethrows
 * only for non-credential errors and falls through silently for the credential
 * case, which is the common one. These still qualify as `rethrows`, but they
 * have to say what the other branch does, so the decision is visible.
 */
function throwsOnlyConditionally(body: ts.Node): boolean {
  const statements = ts.isBlock(body) ? body.statements : undefined
  if (!statements) return false
  const throwsAtTopLevel = statements.some((statement) => ts.isThrowStatement(statement))
  return !throwsAtTopLevel
}

/**
 * The opt-out has to be in the catch *header* — between the `catch` keyword and
 * the first statement of the block.
 *
 * Scoping it that way is the whole point. A whole-file substring search, which is
 * what the previous test did, meant one opt-out comment anywhere exempted every
 * catch in the file.
 */
function optedOut(clause: ts.CatchClause, source: ts.SourceFile): boolean {
  const start = clause.getStart(source)
  const firstStatement = clause.block.statements[0]
  const end = firstStatement ? firstStatement.getStart(source) : clause.block.getEnd()

  const header = source.text.slice(start, end)
  const reason = reasonFor(header)
  return reason !== null && !isBannedReason(reason)
}

/**
 * Opt-out for a rejection handler.
 *
 * There is no block header to scope to, so the region runs from the start of the
 * line the handler sits on through the end of the handler itself. That covers
 * both `// error-reporting: log-only — …` on the line above and a marker inside
 * the handler body.
 */
function optedOutNear(handler: ts.Node, source: ts.SourceFile): boolean {
  const start = handler.getStart(source)
  const { line } = source.getLineAndCharacterOfPosition(start)

  // Walk back over the contiguous run of comment lines immediately above the
  // handler. A one-line lookback would only see the last line of a wrapped
  // reason, which is exactly where the marker itself is not.
  const lines = source.text.split('\n')
  let first = line
  while (first > 0 && lines[first - 1].trim().startsWith('//')) {
    first -= 1
  }

  // A marker inside a `catch` header must not also excuse a rejection handler
  // on the next line. Before this, one comment classified two sites — the catch
  // consumed it as its header, the `.catch()` consumed it as its lookback, and
  // the second decision was never actually made by anyone.
  if (first > 0 && /}\s*catch\b/.test(lines[first - 1])) {
    return false
  }

  const lineStart = source.getPositionOfLineAndCharacter(first, 0)
  const region = source.text.slice(lineStart, handler.getEnd())
  const reason = reasonFor(region)
  return reason !== null && !isBannedReason(reason)
}

/**
 * Nearest enclosing named declaration, used to key the baseline.
 *
 * Anonymous functions inherit the name they are assigned to, so an arrow stored
 * in `const handler = ...` keys as `handler` rather than as a position.
 */
function enclosingName(from: ts.Node): string {
  let node: ts.Node | undefined = from.parent

  while (node) {
    if (ts.isFunctionDeclaration(node) && node.name) {
      return node.name.text
    }
    if (
      (ts.isMethodDeclaration(node) ||
        ts.isGetAccessorDeclaration(node) ||
        ts.isSetAccessorDeclaration(node)) &&
      ts.isIdentifier(node.name)
    ) {
      return node.name.text
    }
    if (ts.isConstructorDeclaration(node)) {
      return 'constructor'
    }
    if (ts.isFunctionExpression(node) || ts.isArrowFunction(node)) {
      const parent = node.parent
      if (parent && ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) {
        return parent.name.text
      }
      if (parent && ts.isPropertyAssignment(parent) && ts.isIdentifier(parent.name)) {
        return parent.name.text
      }
      if (parent && ts.isPropertyDeclaration(parent) && ts.isIdentifier(parent.name)) {
        return parent.name.text
      }
    }
    if (ts.isClassDeclaration(node) && node.name) {
      return node.name.text
    }
    node = node.parent
  }

  return '<module>'
}

/**
 * The handler argument of a `.catch(...)` / `.then(ok, err)` call.
 *
 * These are the blind spot in the `rethrows` rule above. A `catch` that rethrows
 * is compliant because the error keeps travelling — but a rejection handler
 * attached to a promise nobody awaits (`void doThing().catch(console.error)`)
 * swallows it completely, and no `try` statement exists for the walker to find.
 */
function rejectionHandlers(source: ts.SourceFile): ts.Node[] {
  const found: ts.Node[] = []

  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text
      const handler =
        method === 'catch'
          ? node.arguments[0]
          : method === 'then' && node.arguments.length > 1
            ? node.arguments[1]
            : undefined

      // `.catch()` with no argument is a no-op swallow, and there is no node to
      // hang a decision on — treat the call itself as the site.
      if (method === 'catch' && node.arguments.length === 0) {
        found.push(node)
      } else if (handler) {
        found.push(handler)
      }
    }
    ts.forEachChild(node, visit)
  }

  ts.forEachChild(source, visit)
  return found
}

function analyzeFile(absolutePath: string, cwd: string): CatchSite[] {
  const text = readFileSync(absolutePath, 'utf8')
  const source = ts.createSourceFile(
    absolutePath,
    text,
    ts.ScriptTarget.Latest,
    // Parent pointers are required by `enclosingName`.
    /* setParentNodes */ true,
    absolutePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  )

  const file = relative(cwd, absolutePath).split(sep).join('/')
  const clauses: ts.CatchClause[] = []

  const collect = (node: ts.Node) => {
    if (ts.isCatchClause(node)) {
      clauses.push(node)
    }
    ts.forEachChild(node, collect)
  }
  ts.forEachChild(source, collect)

  const ordinals = new Map<string, number>()

  const catchSites = clauses.map((clause) => {
    const scope = enclosingName(clause)
    const ordinal = ordinals.get(scope) ?? 0
    ordinals.set(scope, ordinal + 1)

    // A conditional rethrow needs the same explanation an opt-out does, because
    // one of its branches is an opt-out.
    const rethrowsHere = rethrows(clause.block)
    const explained = optedOut(clause, source)
    const reason: ComplianceReason = reports(clause.block)
      ? 'reports'
      : rethrowsHere && !throwsOnlyConditionally(clause.block)
        ? 'rethrows'
        : explained
          ? 'opt-out'
          : rethrowsHere
            ? 'conditional-rethrow'
            : 'none'

    return {
      file,
      line: source.getLineAndCharacterOfPosition(clause.getStart(source)).line + 1,
      key: `${file}::${scope}::${ordinal}`,
      compliant: reason !== 'none' && reason !== 'conditional-rethrow',
      reason,
    }
  })

  const handlerSites = rejectionHandlers(source).map((handler) => {
    const scope = enclosingName(handler) + '#rejection'
    const ordinal = ordinals.get(scope) ?? 0
    ordinals.set(scope, ordinal + 1)

    // `.catch(reportHandledError)` passes the reporter directly rather than
    // calling it, so an identifier in the reporter set counts on its own.
    const isReporterRef =
      ts.isIdentifier(handler) && REPORTERS.has(handler.text)

    const reason: ComplianceReason = isReporterRef || reports(handler)
      ? 'reports'
      : rethrows(handler)
        ? 'rethrows'
        : optedOutNear(handler, source)
          ? 'opt-out'
          : 'none'

    return {
      file,
      line: source.getLineAndCharacterOfPosition(handler.getStart(source)).line + 1,
      key: `${file}::${scope}::${ordinal}`,
      compliant: reason !== 'none',
      reason,
    }
  })

  return [...catchSites, ...handlerSites]
}

/**
 * Every catch clause under `roots`, in stable order.
 *
 * `roots` are absolute paths. Ordering is by file then by position, so a diff of
 * the baseline stays readable.
 */
export function analyzeTree(roots: string[], cwd: string = process.cwd()): CatchSite[] {
  return roots
    .flatMap((root) => collectFiles(root).sort())
    .flatMap((file) => analyzeFile(file, cwd))
}
