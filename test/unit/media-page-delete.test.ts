/**
 * The Media page's Delete (#3312): a second press while a delete ran asked
 * again for files the first request had removed, the 404 threw, and the whole
 * batch showed a delete error.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { mediaDeleteOutcome } from '@/lib/media/delete-outcome'

const PAGE = readFileSync(
  join(process.cwd(), 'src/app/[locale]/(app)/workspace/[workspaceId]/media/page.tsx'),
  'utf8'
)

describe('mediaDeleteOutcome', () => {
  it('counts an already deleted file (404) as deleted, so no error is shown', () => {
    expect(mediaDeleteOutcome(404)).toBe('deleted')
  })

  it('reads success as deleted and 409 as in use', () => {
    expect(mediaDeleteOutcome(200)).toBe('deleted')
    expect(mediaDeleteOutcome(409)).toBe('in_use')
  })

  it('still fails on anything else', () => {
    expect(mediaDeleteOutcome(403)).toBe('failed')
    expect(mediaDeleteOutcome(500)).toBe('failed')
  })
})

describe('the Media page while a delete runs', () => {
  const deleteFiles = PAGE.slice(PAGE.indexOf('const deleteFiles = async'), PAGE.indexOf('const downloadOne = async'))

  it('reads the delete answer through mediaDeleteOutcome', () => {
    expect(PAGE).toContain('mediaDeleteOutcome(response.status)')
  })

  it('ignores a second press and clears the guard when done', () => {
    expect(deleteFiles).toMatch(/if \(deletingRef\.current\) return/)
    expect(deleteFiles).toMatch(/finally \{\s*deletingRef\.current = false\s*setDeleting\(false\)/)
  })

  it('disables Delete and shows progress', () => {
    expect(PAGE).toMatch(/onClick=\{\(\) => void deleteFiles\(selectedFiles\)\}\s*disabled=\{deleting\}/)
    expect(PAGE).toContain("tSelection('deleting')")
  })
})
