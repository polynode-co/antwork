/**
 * Deleting a post the list still shows after it was deleted elsewhere (an AI
 * through MCP `delete_post`, the REST API, another tab) answers 404 `Post not
 * found`. The posts list counted that as a failure and toasted "delete
 * failed" for a post that is gone, which is what the person asked for (#226).
 *
 * Every delete on the posts list reads the answer through `deleteLeftPostGone`:
 * a 404 is deleted, a 403 or 5xx is still a failure.
 */
import fs from 'fs'
import path from 'path'
import { deleteLeftPostGone } from '@/lib/posts/delete-outcome'

describe('deleteLeftPostGone', () => {
  it('counts a success as deleted', () => {
    expect(deleteLeftPostGone({ ok: true, status: 200 })).toBe(true)
  })

  it('counts a 404 (already deleted elsewhere) as deleted', () => {
    expect(deleteLeftPostGone({ ok: false, status: 404 })).toBe(true)
  })

  it.each([400, 401, 403, 500, 503, 0])('keeps %i a failure', (status) => {
    expect(deleteLeftPostGone({ ok: false, status })).toBe(false)
  })
})

describe('posts list delete paths', () => {
  const root = path.join(__dirname, '../..')
  const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8')

  it.each([
    'src/components/posts/tables/bulk-bar.tsx',
    'src/components/posts/tables/quick-actions.tsx',
    'src/app/[locale]/(app)/workspace/[workspaceId]/posts/page.tsx',
  ])('%s reads the delete answer through deleteLeftPostGone', (file) => {
    expect(read(file)).toMatch(/deleteLeftPostGone\(/)
  })

  it('the posts page re-reads the list quietly when the tab becomes visible', () => {
    const page = read('src/app/[locale]/(app)/workspace/[workspaceId]/posts/page.tsx')
    expect(page).toMatch(/addEventListener\('visibilitychange'/)
    expect(page).toMatch(/refreshPosts\(\{ quiet: true \}\)/)
  })
})
