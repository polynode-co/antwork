import { readFileSync } from 'fs'
import { join } from 'path'

/**
 * Edit on a post with a version per network opens every version (2026-11-17).
 *
 * The page selected all of the post's accounts, but the canvas fed its picker
 * from `draftPost.accountId`, which names only the first: Edit on a LinkedIn +
 * X post showed LinkedIn alone. While the picker held fewer accounts than the
 * post, an effect deleting the copy of every unselected account wiped the
 * other versions' own text, and the next pick replaced the page's selection,
 * so a save dropped those versions.
 *
 * Source-text, like `compose-tailoring-reachable.test.ts`: there is no React
 * test environment here (jest runs on `jest-environment-node`).
 */

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

const CANVAS = read('src/components/workspace/compose-canvas.tsx')
const PAGE = read('src/app/[locale]/(app)/workspace/[workspaceId]/compose/page.tsx')

describe('compose picker shows every version of a loaded post', () => {
  it('the page hands its selection to the canvas', () => {
    expect(PAGE).toMatch(/selectedAccountIds=\{selectedPlatforms\}/)
  })

  it('the canvas follows that selection in compose mode', () => {
    expect(CANVAS).toMatch(/selectedAccountIds\?: string\[\]/)
    expect(CANVAS).toMatch(/const selectedAccountsKey = selectedAccountIds\?\.join\(','\)/)
  })

  it('a newly loaded draft takes the page selection before its single accountId', () => {
    expect(CANVAS).toMatch(/const pageSelection = selectedAccountIdsRef\.current/)
  })

  it('an account loses its own copy only when the user takes it off, never from an effect', () => {
    // The removed effect: `useEffect(() => { const orphaned = Object.keys(forkedTexts)...`.
    expect(CANVAS).not.toMatch(/useEffect\(\(\) => \{\s*const orphaned = Object\.keys\(forkedTexts\)/)
    expect(CANVAS).toMatch(/dropForksOutside\(ids\)/)
    expect(CANVAS).toMatch(/dropForksOutside\(editPlatformsRefLocal\.current\)/)
  })
})
