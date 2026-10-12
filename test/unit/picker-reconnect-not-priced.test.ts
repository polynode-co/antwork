/**
 * A reconnect in the account picker is free, so the picker must not price it.
 *
 * On 2026-10-12 a user at his two free LinkedIn accounts reconnected his own
 * profile (its token was expiring) and the picker's button read "Continue to
 * payment". The server billed nothing: reconnecting a billable account is free.
 * The picker counted every ticked row as a new seat, and on a reauth the
 * accounts route deliberately leaves the reconnected account out of
 * `connectedAccountIds` so it can be ticked.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { newSeatsInSelection } from '@/lib/billing/account-allowance'

describe('newSeatsInSelection', () => {
  it('does not charge for reselecting an account that is already billable', () => {
    expect(newSeatsInSelection(['me'], new Set(['me', 'page']), 0)).toBe(0)
  })

  it('charges only the accounts that are new, past the free ones left', () => {
    expect(newSeatsInSelection(['me', 'new1', 'new2'], new Set(['me']), 1)).toBe(1)
  })

  it('charges a new account when no free slot is left', () => {
    expect(newSeatsInSelection(['new'], new Set(['me', 'page']), 0)).toBe(1)
  })

  it('never charges when the allowance is unlimited', () => {
    expect(newSeatsInSelection(['a', 'b', 'c'], new Set(), Infinity)).toBe(0)
  })
})

describe('account picker wiring', () => {
  const MODAL = readFileSync(
    join(process.cwd(), 'src/components/connections/account-picker-modal.tsx'),
    'utf8'
  )

  it('prices the selection through the helper, not the raw selection size', () => {
    expect(MODAL).toContain('newSeatsInSelection(selected, billableIds, remaining)')
    expect(MODAL).not.toContain('selected.size - remaining')
  })

  it("scopes the free-reconnect ids to the picker's platform", () => {
    expect(MODAL).toContain('doc.data().platform === platform')
  })
})
