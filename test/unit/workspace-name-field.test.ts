/**
 * The step's connected screen lets the user rename the workspace in place.
 *
 * A workspace takes its first account's handle automatically (#1720), which is
 * what the AI calls the brand; this is the one-click fix where the user already
 * is, instead of a separate onboarding step AI-first signups never see.
 */
import { readFileSync } from 'fs'
import { join } from 'path'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
const FIELD = read('src/components/workspace/workspace-name-field.tsx')
const STEP = read('src/app/[locale]/(app)/setup/first-account/page.tsx')

describe('workspace name field', () => {
  it('sits on the connected screen only', () => {
    const start = STEP.indexOf('{connected ? (')
    const connected = STEP.slice(start, STEP.indexOf(') : (', start))
    expect(connected).toContain('<WorkspaceNameField client={clientStart} />')
  })

  it('renames through updateWorkspace, which bumps brandVersion', () => {
    expect(FIELD).toContain('DatabaseService.updateWorkspace(currentWorkspace.id, { name: next })')
  })

  it('re-reads the workspace on mount, after the callback renamed it on the server', () => {
    expect(FIELD.indexOf('void refreshData()')).toBeGreaterThan(-1)
  })

  it('counts renames and reports failures through the tiered helper', () => {
    expect(FIELD).toContain('EVENTS.WORKSPACE_RENAMED')
    expect(FIELD).toContain("reportClientFailure(error, 'workspace_name_field.save')")
  })

  it.each(['en', 'es'])('ships %s copy', (locale) => {
    const messages = JSON.parse(read(`src/messages/${locale}.json`))
    const copy = messages.firstAccount.connected.workspace
    for (const key of ['label', 'edit', 'save', 'cancel', 'hint', 'saved', 'failed', 'placeholder']) {
      expect(typeof copy[key]).toBe('string')
    }
  })
})
