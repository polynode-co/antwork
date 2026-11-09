/**
 * Refusals an AI could repeat instead of acting on: each says what to do next
 * and that the same call fails again.
 */
import { refusalFromIssues } from '@/lib/posts/account-guard'

describe('account_needs_reconnect', () => {
  it('carries the reauthUrl at the top and tells the AI to stop', () => {
    const refusal = refusalFromIssues(
      [{ issue: 'needs_reconnect', message: 'Reconnect it.', accountId: 'a1', platform: 'instagram', reauthUrl: 'https://antwork.io/reauth/a1' }],
      'schedule'
    )
    expect(refusal).toMatchObject({ error: 'account_needs_reconnect', reauthUrl: 'https://antwork.io/reauth/a1' })
    expect(String(refusal?.nextStep)).toMatch(/same answer/)
  })

  it('without a reauthUrl points to the account list and connect links', () => {
    const refusal = refusalFromIssues([{ issue: 'account_not_connected', message: 'Not connected.', accountId: 'gone' }], 'publish')
    expect(refusal).toMatchObject({ error: 'account_needs_reconnect' })
    expect(refusal).not.toHaveProperty('reauthUrl')
    expect(String(refusal?.nextStep)).toMatch(/get_connection_urls/)
  })
})
