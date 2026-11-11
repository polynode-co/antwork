/**
 * Posts renders its Ideas and Drafts tabs as one `BacklogView` slot, so a tab
 * switch changes `only` on a mounted list. Kept in state from the first tab,
 * it hid every draft after Ideas (and every idea after Drafts), 2026-11-11.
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

  it('gives the Ideas and Drafts tabs their own list instance', () => {
    expect(page).toMatch(/key="ideas"\s+only="ideas"/)
    expect(page).toMatch(/key="drafts"\s+only="drafts"/)
  })
})
