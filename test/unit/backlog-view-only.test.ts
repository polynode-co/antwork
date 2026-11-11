/**
 * `BacklogView` once filled Posts' Ideas and Drafts tabs from one slot, so a
 * tab switch changed `only` on a mounted list. Kept in state from the first
 * tab, it hid every draft after Ideas (and every idea after Drafts),
 * 2026-11-11. Since Posts v3 the Drafts tab is the posts table; Ideas keeps
 * its own keyed instance.
 */
import { readFileSync } from 'fs'
import { join } from 'path'

const view = readFileSync(join(process.cwd(), 'src/components/posts/backlog/backlog-view.tsx'), 'utf8')
const page = readFileSync(join(process.cwd(), 'src/app/[locale]/(app)/workspace/[workspaceId]/posts/page.tsx'), 'utf8')

describe('BacklogView `only`', () => {
  it('is read on every render, never only as the initial state', () => {
    expect(view).not.toMatch(/useState<Kind>\(only/)
    expect(view).toMatch(/const kind: Kind = only \?\? /)
  })

  it('gives the Ideas tab its own list instance', () => {
    expect(page).toMatch(/key="ideas"\s+only="ideas"/)
  })
})
