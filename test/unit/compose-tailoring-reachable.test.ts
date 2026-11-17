import { readFileSync } from 'fs'
import { join } from 'path'

/**
 * Writing a different caption per account must be reachable without failing first.
 *
 * The first version of this hid it twice over. The tab strip rendered only once
 * a fork existed, and the only control that could create a fork was a "Tailor
 * for X" button inside the character-limit error — so the ordinary case, a
 * different caption for LinkedIn and TikTok, required first writing something
 * too long. The feature was reachable only through failure.
 *
 * The second version moved the entry point onto the per-account character
 * counters. Also wrong, in a quieter way: "24 / 3,000" is a readout, and
 * nothing about a readout suggests clicking it opens a different copy.
 *
 * So the rules below are about DISCOVERABILITY, which is why they are worth a
 * test at all — every one of these regressions type-checked, passed the suite
 * and shipped.
 *
 * Source-text, like `compose-pure-updaters.test.ts`: there is no React test
 * environment in this project (jest runs on `jest-environment-node`), and the
 * thing being pinned is a render condition rather than behaviour reachable
 * from a pure function.
 */

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

const CANVAS = read('src/components/workspace/compose-canvas.tsx')
const VALIDATION_BAR = read('src/components/workspace/compose/validation-bar.tsx')
// The tabs live with the account picker, above the editor card.
const PICKER = read('src/components/workspace/compose/compose-account-picker.tsx')

/** The body of a top-level `function Name(` declaration. */
function functionBody(source: string, name: string): string {
  const start = source.indexOf(`function ${name}(`)
  expect(start).toBeGreaterThan(-1)
  const next = source.indexOf('\nfunction ', start + 1)
  const end = next === -1 ? source.length : next
  return source.slice(start, end)
}

describe('per-account copy is discoverable', () => {
  const tabs = functionBody(PICKER, 'ComposeCopyTabs')

  it('shows the tabs on how many accounts are selected, not on how many are tailored', () => {
    // The whole regression, in one line. Gating on `forkedTexts` means the
    // control that creates a fork is behind the fork existing.
    expect(tabs).toContain('if (accountIds.length <= 1) return null')
    expect(tabs).not.toMatch(/forkedAccountIds\.length === 0\s*\)?\s*return null/)
  })

  it('gives every selected account a tab, not only the tailored ones', () => {
    expect(tabs).toContain('accountIds.map(')
  })

  it('has no close control on a tab', () => {
    // An X beside an account name reads as "remove this account", which is a
    // different and much worse action than "stop writing separately for it".
    // That one belongs in the notice, spelled out.
    expect(tabs).not.toContain('<X ')
    expect(tabs).not.toMatch(/onRelink/)
  })

  it('says what the box you are typing in actually does', () => {
    const notice = functionBody(CANVAS, 'EditorScopeNotice')
    // The shared text, and an account that has diverged. An account still
    // following the shared text shows no line (redundant with its tab).
    expect(notice).toContain("t('scopeShared'")
    expect(notice).not.toContain("t('scopeFollowing'")
    expect(notice).toContain('if (!isForked) return null')
    expect(notice).toContain("t('scopeTailored'")
    expect(notice).toContain("t('useSharedText')")
  })

  it('mounts the tabs and the notice above the editor', () => {
    const start = CANVAS.indexOf('<ComposeCopyTabs')
    expect(start).toBeGreaterThan(-1)
    const editor = CANVAS.slice(start, CANVAS.indexOf('<PostContentEditor'))
    expect(editor).toContain('accountIds={editPlatforms}')
    expect(editor).toContain('<EditorScopeNotice')
  })

  it('does not put the affordance back on the character counters', () => {
    // They are status. Making them buttons is the version nobody could guess.
    const start = VALIDATION_BAR.indexOf('Per-platform character counts')
    expect(start).toBeGreaterThan(-1)
    const counters = VALIDATION_BAR.slice(start, VALIDATION_BAR.indexOf('function ReadinessList(', start))
    expect(counters).not.toMatch(/onClick=\{\(\) => onTailor\(/)
  })

  it('keeps the shortcut from the character-limit error', () => {
    // Not the only route any more, but still the right one from that error:
    // "too long for X" has one good answer and it is a shorter version for X.
    expect(VALIDATION_BAR).toContain("t('tailorFor'")
  })
})

describe('selecting an account tab does not fork it', () => {
  it('forks on the first keystroke, so browsing the tabs is free', () => {
    const onChange = CANVAS.slice(
      CANVAS.indexOf('<PostContentEditor'),
      CANVAS.indexOf('{/* Media Carousel')
    )
    // The fork is written in the editor's onChange, not in the tab's onSelect.
    expect(onChange).toContain('onPlatformTextsChange?.({ ...forkedTexts, [activeAccount]: newValue })')
    const tabs = functionBody(PICKER, 'ComposeCopyTabs')
    expect(tabs).not.toContain('onPlatformTextsChange')
  })

  it('an account tab answers to that account character limit', () => {
    const editor = CANVAS.slice(
      CANVAS.indexOf('<PostContentEditor'),
      CANVAS.indexOf('{/* Media Carousel')
    )
    expect(editor).toContain('selectedPlatforms={activeAccount ? [activeAccount] :')
  })
})
