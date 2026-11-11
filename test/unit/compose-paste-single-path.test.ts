import { readFileSync } from 'fs'
import { join } from 'path'

/**
 * One paste, one attachment.
 *
 * Compose had two paste-to-upload paths: a document-level listener in
 * `compose-canvas.tsx` and an `onPaste` on the media carousel's scroll
 * container. Both ran for a single ⌘V, because React delegates its synthetic
 * events to the app root — which is *inside* `document` — so the carousel's
 * handler fired on the way up and the document listener fired after it.
 * `preventDefault()` does not stop propagation, so it stopped nothing: every
 * pasted screenshot was uploaded twice and attached twice.
 *
 * Source-text, for the same reason as `compose-pure-updaters.test.ts`: reaching
 * a real paste needs the whole compose tree, a workspace and a Firebase upload,
 * and what actually reappears is the shape — a second handler added next to the
 * first by someone who did not know the first was there.
 */

function read(path: string): string {
  return readFileSync(join(process.cwd(), path), 'utf8')
}

const CANVAS = read('src/components/workspace/compose-canvas.tsx')
const CAROUSEL = read('src/components/workspace/compose/media-carousel.tsx')
const HOOK = read('src/hooks/use-media-paste-drop.ts')

/**
 * Occurrences on code lines — a comment explaining the rule is not a breach of it.
 *
 * Line-based, deliberately. Stripping `/* … *\/` with a regex over this file
 * does not work: it holds the string `'image/*,application/pdf'`, whose `/*`
 * opens a comment that never closes until the next `*\/` hundreds of lines
 * later, taking the real code with it.
 */
function countOnCodeLines(source: string, pattern: RegExp): number {
  return source
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(line))
    .join('\n')
    .match(pattern)?.length ?? 0
}

describe('the compose surface reads the clipboard in exactly one place', () => {
  it('has a single clipboard reader, and it is the shared hook\'s document listener', () => {
    // Since #2712 every media surface pastes through `useMediaPasteDrop`.
    expect(countOnCodeLines(CANVAS, /clipboardData/g)).toBe(0)
    expect(countOnCodeLines(CANVAS, /useMediaPasteDrop\(/g)).toBe(1)
    expect(HOOK).toContain("document.addEventListener('paste'")
  })

  it('does not hand the carousel a second one', () => {
    expect(countOnCodeLines(CAROUSEL, /clipboardData/g)).toBe(0)
    expect(countOnCodeLines(CAROUSEL, /onPaste/g)).toBe(0)
  })

  it('bails when a handler nearer the target already claimed the paste', () => {
    // The guard that keeps this fixed if a nested handler is ever added back.
    expect(HOOK).toContain('if (event.defaultPrevented) return false')
  })
})

describe('pasting is discoverable', () => {
  it('names the shortcut beside the Add media tile', () => {
    expect(CAROUSEL).toContain("t('orPaste'")
    for (const locale of ['en', 'es']) {
      const messages = JSON.parse(read(`src/messages/${locale}.json`))
      expect(messages.compose.editor.media.orPaste).toContain('{shortcut}')
    }
  })

  it('resolves the shortcut after mount, so the server never guesses a platform', () => {
    // Rendering ⌘V or Ctrl+V during SSR is either a coin flip or a hydration
    // mismatch; the hint is simply absent until the client knows.
    expect(CAROUSEL).toContain('setPasteShortcut')
    expect(CAROUSEL).toMatch(/useState<string \| null>\(null\)/)
  })
})
