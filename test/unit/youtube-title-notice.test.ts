import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * The derived-title notice is only true while the title is actually derived.
 *
 * It tells the user "YouTube builds the video title from the first 100
 * characters of your post, so it will be titled <quote>". That was accurate
 * for as long as there was no title field. Now there is one, and the notice
 * kept firing: a post published from dev on 2026-09-07 was told it would be
 * titled "BODY TEXT - if this sentence is the video title…" while the video
 * that reached YouTube was titled "TITLE FIELD WINS - Antwork long-form test".
 *
 * A specific, quoted, wrong prediction is worse than no notice at all, because
 * a user who reads it goes and rewrites the opening of their post for nothing.
 */

describe('the composer suppresses the notice once a title is set', () => {
  const bar = readFileSync(
    join(process.cwd(), 'src/components/workspace/compose/validation-bar.tsx'),
    'utf8'
  )

  it('reads the account\'s own title before deciding to warn', () => {
    expect(bar).toContain("youtubeConfigs[platformId]?.title?.trim()")
  })

  it('skips the derivation entirely when there is an explicit title', () => {
    const block = bar.slice(
      bar.indexOf('const hasExplicitTitle'),
      bar.indexOf('const overallValid')
    )
    expect(block).toMatch(/hasExplicitTitle\s*\?\s*null/)
    expect(block).toContain('getDerivedTitleWarning(platformName, platformText)')
  })

  it('recomputes when the title changes, not only when the text does', () => {
    // Without youtubeConfigs in the dependency array the notice would persist
    // from the render before the title was typed.
    const deps = bar.slice(bar.indexOf('}, [selectedPlatforms'), bar.indexOf('])', bar.indexOf('}, [selectedPlatforms')))
    expect(deps).toContain('youtubeConfigs')
  })

  it('is still advisory, never a publish blocker', () => {
    // The notice must not creep into overallValid: an unusual title is a
    // matter of taste, and blocking on taste is how a composer becomes
    // unusable.
    const overall = bar.slice(bar.indexOf('const overallValid'), bar.indexOf('return {', bar.indexOf('const overallValid')))
    expect(overall).not.toContain('titleNotice')
    expect(overall).not.toContain('derivedTitle')
  })
})
