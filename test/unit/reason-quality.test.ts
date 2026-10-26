import { readdirSync, readFileSync, statSync } from 'fs'
import { join, relative, sep } from 'path'

/**
 * An opt-out reason must describe *this* call site.
 *
 * The rule the gate already enforces — every catch reports or explains itself —
 * is only as good as the explanations. A bulk pass once wrote 124 sites' reasons
 * by pattern-matching the surrounding code, and an audit found the two most
 * reused strings were largely false: "the UI falls back to the path below" where
 * the path below was a `toast.error`, "an unformattable date" on a save-draft
 * handler. Every one of those passed the length check.
 *
 * Heavy reuse is the signal that catches it. A reason repeated across dozens of
 * unrelated call sites is either boilerplate or a genuinely uniform family, and
 * the second kind should have to say so out loud.
 */

const ROOTS = [
  join(process.cwd(), 'src'),
  join(process.cwd(), 'agent-service'),
]

const MARKER = 'error-reporting: log-only'

/** Reuse above this needs an entry in FAMILIES. */
const MAX_REUSE = 8

/**
 * Genuinely uniform families: one failure shape repeated across sibling files.
 *
 * Each needs the count it is allowed and why it really is the same failure.
 */
const FAMILIES: Array<{ prefix: string; max: number; why: string }> = [
  {
    prefix: 'the route reported its own failure',
    max: 20,
    why: 'every MCP tool that reads or writes through a Next.js internal route catches the same uncoded 5xx, which `serverErrorResponse` already filed as an `$exception`; logging it with exc_info would file a second',
  },
  {
    prefix: 'the state blob is only read to pick a nicer redirect',
    max: 20,
    why: 'every OAuth callback decodes `state` the same way, for the same reason',
  },
  {
    prefix: 'the 401 handler on the call below performs the real refresh',
    max: 20,
    why: 'one proactive-refresh shape repeated per platform',
  },
  {
    prefix: 'the body of a non-OK response may not be JSON',
    max: 18,
    why: 'reading an error body defensively, identical everywhere it appears',
  },
  {
    prefix: 'reporting an analytics failure needs analytics',
    max: 20,
    why: 'every *-analytics.ts helper swallows its own capture failure for one reason, and it is circular by nature: the reporter is the thing that broke. /health carries the bridge counters instead',
  },
]

const SKIP_DIRS = new Set(['node_modules', '.next', 'dist', 'build', '__pycache__', '.venv'])

function collectFiles(root: string): string[] {
  const found: string[] = []
  const walk = (current: string) => {
    for (const entry of readdirSync(current)) {
      if (SKIP_DIRS.has(entry)) continue
      const full = join(current, entry)
      if (statSync(full).isDirectory()) walk(full)
      else if (/\.(ts|tsx|py)$/.test(entry) && !entry.endsWith('.d.ts')) found.push(full)
    }
  }
  walk(root)
  return found
}

/** Marker reasons in a file, with wrapped comment lines rejoined. */
function reasonsIn(file: string): Array<{ reason: string; line: number }> {
  const lines = readFileSync(file, 'utf8').split('\n')
  const out: Array<{ reason: string; line: number }> = []

  for (let i = 0; i < lines.length; i += 1) {
    const at = lines[i].indexOf(MARKER)
    if (at === -1) continue

    let text = lines[i].slice(at + MARKER.length)
    for (let j = i + 1; j < lines.length; j += 1) {
      const continuation = lines[j].trim()
      if (!continuation.startsWith('//') && !continuation.startsWith('#')) break
      if (continuation.includes(MARKER)) break
      text += ' ' + continuation.replace(/^(\/\/|#)\s?/, '')
    }

    const reason = text.replace(/^\s*[—-]\s*/, '').replace(/\s+/g, ' ').trim().toLowerCase()
    if (reason) out.push({ reason, line: i + 1 })
  }
  return out
}

const all = ROOTS.flatMap(collectFiles).flatMap((file) =>
  reasonsIn(file).map((r) => ({ ...r, file: relative(process.cwd(), file).split(sep).join('/') }))
)

const byReason = new Map<string, Array<{ file: string; line: number }>>()
for (const { reason, file, line } of all) {
  const list = byReason.get(reason) ?? []
  list.push({ file, line })
  byReason.set(reason, list)
}

function allowanceFor(reason: string): number {
  const family = FAMILIES.find((f) => reason.startsWith(f.prefix.toLowerCase()))
  return family ? family.max : MAX_REUSE
}

describe('opt-out reason quality', () => {
  it('finds reasons to check', () => {
    // Vacuity guard, asserted against the walk rather than an empty result.
    expect(all.length).toBeGreaterThan(300)
  })

  it('reasons are mostly distinct', () => {
    // A collapse in this ratio means boilerplate crept back in wholesale, even
    // if no single string crossed the per-reason cap.
    const distinct = byReason.size
    expect(distinct / all.length).toBeGreaterThan(0.45)
  })

  it('no reason is copy-pasted across unrelated call sites', () => {
    const offenders = [...byReason.entries()]
      .filter(([reason, sites]) => sites.length > allowanceFor(reason))
      .map(
        ([reason, sites]) =>
          `${sites.length}× "${reason.slice(0, 70)}…" — first at ${sites[0].file}:${sites[0].line}`
      )

    // If these really are one failure shape, add them to FAMILIES with the
    // reason. Otherwise write what each site actually does — that is the whole
    // point of the annotation.
    expect(offenders).toEqual([])
  })
})
