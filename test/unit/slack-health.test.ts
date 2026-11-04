/**
 * A Slack channel publishes with the connecting person's user token, which
 * does not expire but dies when they revoke the app, leave the Slack
 * workspace or are deactivated. Its health is `auth.test`, asked each night.
 */
const writes: Array<[string, Record<string, unknown>]> = []
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({ doc: (id: string) => ({ update: async (d: Record<string, unknown>) => void writes.push([id, d]) }) }),
  }),
}))

import type { SocialAccount } from '@/types/database'
import { checkAccountHealth } from '@/lib/services/connection-health-service'

const account = {
  id: 'acc1',
  platform: 'slack',
  accountId: 'T1',
  accountName: 'Acme',
  accessToken: 'xoxp-user',
  // The placeholder the connect writes: a user token has no expiry.
  expiresAt: new Date(Date.now() + 10 * 365 * 24 * 3600 * 1000),
} as unknown as SocialAccount
let answer: Record<string, unknown> | 'down' | 503
const fetchMock = jest.fn()

beforeEach(() => {
  answer = { ok: true, user_id: 'U1', team_id: 'T1', team: 'Acme', url: 'https://acme.slack.com/' }
  fetchMock.mockReset()
  global.fetch = fetchMock as unknown as typeof fetch
  fetchMock.mockImplementation(async (input: string, init?: RequestInit) => {
    expect(String(input)).toBe('https://slack.com/api/auth.test')
    expect((init?.headers as Record<string, string>).authorization).toBe('Bearer xoxp-user')
    if (answer === 'down') throw new TypeError('fetch failed')
    if (answer === 503) return new Response('unavailable', { status: 503 })
    return new Response(JSON.stringify(answer))
  })
})

describe('Slack connection health', () => {
  it('is healthy while auth.test answers for the token', async () => {
    expect(await checkAccountHealth(account)).toMatchObject({ isHealthy: true, tokenHealthStatus: 'healthy' })
  })

  it.each(['token_revoked', 'invalid_auth', 'account_inactive', 'token_expired'])(
    'needs reconnection once Slack answers %s',
    async (error) => {
      answer = { ok: false, error }
      expect(await checkAccountHealth(account)).toMatchObject({ isHealthy: false, tokenHealthStatus: 'needs_reconnection' })
    }
  )

  it('needs reconnection with no token at all, without asking Slack', async () => {
    expect(await checkAccountHealth({ ...account, accessToken: '' })).toMatchObject({ tokenHealthStatus: 'needs_reconnection' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('upgrades a legacy per-channel account in place on a healthy check, and leaves a new one alone', async () => {
    writes.length = 0
    const legacy = { ...account, id: 'Ex4mpleSlackAcct0001', accountId: 'C0EXAMPLE01', slackChannelName: 'new-channel', slackTeamId: 'T1', slackTeamName: 'Polynode' } as unknown as SocialAccount
    expect(await checkAccountHealth(legacy)).toMatchObject({ isHealthy: true })
    expect(writes).toEqual([[
      'Ex4mpleSlackAcct0001',
      { defaultChannelId: 'C0EXAMPLE01', defaultChannelName: 'new-channel', slackLegacyChannelId: 'C0EXAMPLE01', accountId: 'T1', accountName: 'Polynode' },
    ]])
    writes.length = 0
    await checkAccountHealth(account)
    expect(writes).toEqual([])
  })

  it('does not condemn the channel when Slack cannot be reached or rate-limits', async () => {
    answer = 'down'
    expect(await checkAccountHealth(account)).toMatchObject({ isHealthy: true })
    answer = 503
    expect(await checkAccountHealth(account)).toMatchObject({ isHealthy: true })
    answer = { ok: false, error: 'ratelimited' }
    expect(await checkAccountHealth(account)).toMatchObject({ isHealthy: true })
  })
})
