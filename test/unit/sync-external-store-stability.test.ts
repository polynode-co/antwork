import { readFileSync } from 'fs'
import { join } from 'path'

/**
 * `useSyncExternalStore` arguments must be stable across renders.
 *
 * The landing header's scroll store passed three inline arrows. React re-runs the store
 * effect whenever `subscribe` or `getSnapshot` changes identity, and that effect
 * re-reads the snapshot and forces another render if it disagrees with the one
 * just rendered. Mid-scroll `window.scrollY` is a moving target, so the two
 * reads could disagree every pass — render → effect → render, forever. React
 * capped it with "Maximum update depth exceeded" and the public error boundary
 * swallowed the whole landing page. It reproduced on `/` for a signed-in user
 * simply by scrolling.
 *
 * The rule is structural, so the test is too: every argument to
 * `useSyncExternalStore` must be a bare identifier — a module constant or an
 * import — never an inline function.
 */

// `landing-header.tsx` no longer holds the store — it moved to `use-scrolled.ts`
// when the header gained hysteresis, and the guard follows it there.
const FILES = [
  'src/components/landing/ai-native/use-scrolled.ts',
  'src/components/onboarding/install-panel.tsx',
]

/** The call's argument list, with nesting handled so a `?:` between two
 *  identifiers survives and an inline arrow does not slip through. */
function storeCallArgs(source: string): string[][] {
  const calls: string[][] = []
  let from = 0

  for (;;) {
    const at = source.indexOf('useSyncExternalStore(', from)
    if (at === -1) break
    // Skip prose: the import line and any mention inside a comment.
    const lineStart = source.lastIndexOf('\n', at) + 1
    const line = source.slice(lineStart, source.indexOf('\n', at))
    if (line.trimStart().startsWith('*') || line.includes('import ')) {
      from = at + 1
      continue
    }

    let depth = 0
    let i = source.indexOf('(', at)
    const start = i + 1
    const args: string[] = []
    let argStart = start

    for (; i < source.length; i++) {
      const ch = source[i]
      if (ch === '(' || ch === '[' || ch === '{') depth++
      else if (ch === ')' || ch === ']' || ch === '}') {
        depth--
        if (depth === 0) {
          args.push(source.slice(argStart, i))
          break
        }
      } else if (ch === ',' && depth === 1) {
        args.push(source.slice(argStart, i))
        argStart = i + 1
      }
    }

    calls.push(args.map((a) => a.trim()).filter(Boolean))
    from = i
  }

  return calls
}

describe('useSyncExternalStore arguments are stable', () => {
  const sources = FILES.map(
    (f) => [f, readFileSync(join(process.cwd(), f), 'utf8')] as const
  )

  it('finds the calls it means to guard', () => {
    const total = sources.reduce((n, [, src]) => n + storeCallArgs(src).length, 0)
    expect(total).toBeGreaterThanOrEqual(2)
  })

  it.each(sources)('%s passes no inline functions', (_file, src) => {
    for (const args of storeCallArgs(src)) {
      for (const arg of args) {
        expect(arg).not.toContain('=>')
        expect(arg).not.toMatch(/\bfunction\b/)
        // A bare identifier, or a ternary between two of them.
        expect(arg).toMatch(/^[A-Za-z_$][\w$]*(\s*\?\s*[\w$]+\s*:\s*[\w$]+)?$/)
      }
    }
  })
})
