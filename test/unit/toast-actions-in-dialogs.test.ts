/**
 * #3597: at the workspace limit, Create workspace answered with a toast whose
 * "See plans" could not be pressed. A modal Radix dialog sets
 * `pointer-events: none` on body and the toaster sits outside the dialog, so
 * the press fell through to the overlay; the toast then faded, leaving a filled
 * form with no reason shown.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

describe('toast actions while a dialog is open', () => {
  it('the toaster takes pointer events back from a modal dialog', () => {
    expect(read('src/styles/globals.css')).toMatch(/\[data-sonner-toaster\]\s*\{\s*pointer-events:\s*auto;/)
  })

  it('the create-workspace dialog says the limit inside itself, with the plans link', () => {
    const modal = read('src/components/workspace/create-workspace-modal.tsx')
    expect(modal).not.toMatch(/toast\.error\(t\('limitReached'\)/)
    expect(modal).toMatch(/\{limitReached && \(/)
    expect(modal).toMatch(/upgradeHref\(\{ plan: 'builder', reason: 'workspaces' \}\)/)
  })
})
