import { readFileSync } from 'fs'
import { join } from 'path'

/**
 * A `setState` updater must be pure.
 *
 * React calls updater functions during render — it re-runs them on a re-render,
 * and twice under StrictMode — so anything a caller puts inside one runs during
 * render too. `compose-canvas.tsx` had `onDraftUpdate(...)` inside four of them,
 * which meant picking an account or pasting an image called setState on the
 * PARENT mid-render:
 *
 *   Cannot update a component (`ComposePage`) while rendering a different
 *   component (`ComposeCanvas`)
 *     at ComposePage.useCallback[handleDraftUpdate] (compose/page.tsx:1181)
 *     at ComposeCanvas.useCallback[handlePlatformAdd] (compose-canvas.tsx:1087)
 *
 * Source-text, because the failure is a render-phase one: a rendering test
 * would need the whole compose tree plus a Firestore draft to reach the call,
 * and the shape is what actually reappears when someone adds a fifth handler.
 */

const CANVAS = readFileSync(
  join(process.cwd(), 'src/components/workspace/compose-canvas.tsx'),
  'utf8'
)

/**
 * Every `setX(prev => { ... })` block body in the file, with comments removed.
 *
 * Concise arrow bodies — `setX(prev => [...prev, y])` — cannot contain a
 * statement, so they are pure by construction and are not collected.
 */
function blockUpdaterBodies(source: string): string[] {
  // A block comment opens with `/*` followed by a space, a newline or a second
  // `*`. The MIME glob in `'video/*,application/pdf'` is none of those — and
  // pairing it with the next `*/` used to blank out everything from that
  // constant to the first doc comment below it, including two updaters that
  // did exactly what this test forbids.
  const stripped = source.replace(/\/\*[\s*][\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  const bodies: string[] = []
  const opener = /set[A-Z]\w*\(\s*\(?\s*\w+\s*\)?\s*=>\s*\{/g

  let match: RegExpExecArray | null
  while ((match = opener.exec(stripped)) !== null) {
    // Walk braces from the updater's opening `{` to its match.
    let depth = 0
    let i = match.index + match[0].length - 1
    const start = i
    for (; i < stripped.length; i += 1) {
      if (stripped[i] === '{') depth += 1
      else if (stripped[i] === '}') {
        depth -= 1
        if (depth === 0) break
      }
    }
    bodies.push(stripped.slice(start, i + 1))
  }
  return bodies
}

describe('compose canvas state updaters are pure', () => {
  const BODIES = blockUpdaterBodies(CANVAS)

  it('finds the updaters', () => {
    // If this drops to zero the walker has broken and every case below passes
    // for the wrong reason. Three block-bodied updaters remain; the rest are
    // concise arrows, which cannot hold a statement.
    expect(BODIES.length).toBeGreaterThanOrEqual(3)
  })

  it('would catch an impure updater', () => {
    // Proves the walker and the patterns actually bite, rather than passing
    // because they match nothing.
    const planted = blockUpdaterBodies(`
      setThing(prev => {
        const updated = [...prev, 1]
        onDraftUpdate({ accountId: 'x' })
        return updated
      })
    `)
    expect(planted).toHaveLength(1)
    expect(/onDraftUpdate\s*\(/.test(planted[0])).toBe(true)
  })

  it('is not blinded by a MIME glob', () => {
    // `image/*` is not a comment opener. When the stripper treated it as one,
    // it swallowed everything up to the next `*/` — which put the impure
    // updaters below the constant out of the walker's sight.
    const planted = blockUpdaterBodies(`
      const ACCEPT = 'image/*,video/*'
      setThing(prev => {
        onDraftUpdate({ accountId: 'x' })
        return prev
      })
      /** a later doc comment */
    `)
    expect(planted).toHaveLength(1)
    expect(/onDraftUpdate\s*\(/.test(planted[0])).toBe(true)
  })

  it.each([
    ['persists to the parent', /onDraftUpdate\s*\(/],
    ['toasts', /toast\s*\.\s*\w+\s*\(/],
    ['reports an error', /report(HandledError|ClientFailure)\s*\(/],
    ['fetches', /\bfetch\s*\(/],
  ])('no updater %s', (_label, pattern) => {
    const offenders = BODIES.filter((body) => pattern.test(body))
    expect(offenders).toEqual([])
  })

  it('keeps the platform ref current in both modes', () => {
    // `handlePlatformRemove` reads `editPlatformsRefLocal.current` right after
    // updating, to decide what to persist. That only holds if the setter writes
    // the ref on every path — it used to do so in review mode only, leaving the
    // compose branch stale until the next render.
    const setter = CANVAS.slice(
      CANVAS.indexOf('const setEditPlatforms = React.useCallback'),
      CANVAS.indexOf('const [keptMediaUrls,')
    )
    expect(setter).toContain('editPlatformsRefLocal.current = newValue')
    // Resolved once, at the call, rather than handed to React as a function it
    // may run again during render.
    expect(setter).toContain(
      "const newValue = typeof value === 'function' ? value(editPlatformsRefLocal.current) : value"
    )
  })

  it('still persists the account the user picked', () => {
    // The fix moves the write out of the updater. It must not lose it — a
    // silent failure here means the account looks selected and is gone on
    // reload, which is why the original had no toast to notice.
    const add = CANVAS.slice(
      CANVAS.indexOf('const handlePlatformAdd = React.useCallback'),
      CANVAS.indexOf('/** Split an account off the shared body')
    )
    expect(add).toContain('onDraftUpdate({ accountId:')
    expect(add).toContain('compose_canvas.draft_account_add')
  })

  it.each([
    ['add', 'const handlePlatformAdd = React.useCallback', '/** Split an account off the shared body'],
    ['remove', 'const handlePlatformRemove = React.useCallback', '// If no post in review mode'],
  ])('reports the whole selection upward on %s', (_label, from, to) => {
    // The picker is multi-select. A draft document still holds ONE account, so
    // `onDraftUpdate` can only speak for a single-account selection — the page
    // learns about the rest through `onAccountsChange`. Losing this call is
    // silent in exactly the same way the draft persist was: the chips look
    // right and the send goes to one account.
    const handler = CANVAS.slice(CANVAS.indexOf(from), CANVAS.indexOf(to))
    expect(handler).toContain('onAccountsChange?.(next)')
  })
})
