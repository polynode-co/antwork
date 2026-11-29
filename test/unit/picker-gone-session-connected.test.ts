/**
 * #3607: a LinkedIn connect finished, and its `?select=linkedin&sessionId=…`
 * address was opened again 14 hours later in a new browser session. The
 * accounts read answered 404 and the picker said "Please connect again" about
 * an account that was connected.
 */
// The spent store is browser-only (it no-ops when `window` is undefined); jest runs in node.
;(globalThis as { window?: unknown }).window = globalThis

import { readFileSync } from 'fs'
import { join } from 'path'
import { resolveGonePickerSession } from '@/lib/connections/gone-picker-session'
import { isPickerSessionSpent } from '@/lib/connections/pending-picker'

it('a gone session on a platform already connected here is not called a failure', async () => {
  const outcome = await resolveGonePickerSession({
    platform: 'linkedin',
    sessionId: 'gone-1',
    readAccounts: async () => [{ platform: 'youtube' }, { platform: 'linkedin' }],
  })
  expect(outcome).toBe('already_connected')
  expect(isPickerSessionSpent('gone-1')).toBe(true)
})

it('with no account on that platform the link is still said to have expired', async () => {
  const outcome = await resolveGonePickerSession({
    platform: 'linkedin',
    sessionId: 'gone-2',
    readAccounts: async () => [{ platform: 'youtube' }],
  })
  expect(outcome).toBe('expired')
  expect(isPickerSessionSpent('gone-2')).toBe(true)
})

it('a failed accounts read falls back to the expired message', async () => {
  const outcome = await resolveGonePickerSession({
    platform: 'linkedin',
    sessionId: 'gone-3',
    readAccounts: async () => {
      throw new Error('offline')
    },
  })
  expect(outcome).toBe('expired')
  expect(isPickerSessionSpent('gone-3')).toBe(true)
})

it('the picker routes a 404 through it, and only the expired case says connect again', () => {
  const modal = readFileSync(join(process.cwd(), 'src/components/connections/account-picker-modal.tsx'), 'utf8')
  const branch = modal.slice(modal.indexOf('if (response.status === 404) {'))
  const body = branch.slice(0, branch.indexOf('if (!response.ok)'))
  expect(body).toContain('resolveGonePickerSession(')
  expect(body).toContain('fetchWorkspaceAccounts(user, workspaceId)')
  expect(body).toMatch(/if \(outcome === 'expired'\) \{[\s\S]*?toast\.error\(t\('errors\.sessionMissing'\)\)/)
  expect(body).toContain('onClose()')
  expect(body).toContain('return')
})
