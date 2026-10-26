/**
 * Instagram's checkpoint ("log in to www.instagram.com and follow the
 * instructions") is not a dead token. Read as one, the health check would mark
 * the account `expired`, refuse every post locally and email the owner "your
 * connection has expired", though the account validates healthy again once the
 * checkpoint is cleared, with no reconnect.
 */

const update = jest.fn(async () => {})
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: () => ({ doc: () => ({ update }) }) }),
}))
jest.mock('@/lib/log', () => ({ log: { info: jest.fn(), warn: jest.fn() } }))

const CHECKPOINT_BODY =
  '{"error":{"message":"Error validating access token: You cannot access the app till you log in to www.instagram.com and follow the instructions given.","type":"OAuthException","code":190,"error_subcode":0}}'
const SESSION_DEAD_BODY =
  '{"error":{"message":"Error validating access token: The session has been invalidated because the user changed their password or Facebook has changed the session for security reasons.","type":"OAuthException","code":190}}'

const refreshInstagramToken = jest.fn()
jest.mock('@/lib/platforms/instagram/token', () => ({
  ...jest.requireActual('@/lib/platforms/instagram/token'),
  refreshInstagramToken: (...a: unknown[]) => refreshInstagramToken(...a),
}))

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { refreshAccountToken } from '@/lib/services/token-refresh-service'
import { socialConnectionExpiring } from '@/lib/emails/lifecycle/social-connection-expiring'
import type { SocialAccount } from '@/types/database'

const account = {
  id: 'a1',
  platform: 'instagram',
  accountName: 'example.clips',
  accessToken: 'IGAA-token',
  expiresAt: new Date(Date.now() + 40 * 86_400_000),
  isActive: true,
} as unknown as SocialAccount

const written = () => (update.mock.calls.at(-1) as unknown as [Record<string, unknown>])[0]

describe('a refresh refused by the checkpoint', () => {
  beforeEach(() => update.mockClear())

  it('keeps the account publishable and records the checkpoint', async () => {
    refreshInstagramToken.mockRejectedValue(new Error(`Failed to refresh Instagram token: ${CHECKPOINT_BODY}`))
    const result = await refreshAccountToken(account)
    expect(result.success).toBe(false)
    expect(written().tokenHealthStatus).toBe('healthy')
    expect(written()).toHaveProperty('instagramCheckpointAt')
  })

  it('still condemns a session Meta really invalidated', async () => {
    refreshInstagramToken.mockRejectedValue(new Error(`Instagram access token has expired and cannot be refreshed. Please reconnect your Instagram account. ${SESSION_DEAD_BODY}`))
    await refreshAccountToken(account)
    expect(written().tokenHealthStatus).not.toBe('healthy')
  })
})

describe('the health check and the email', () => {
  it('tags the event so the email can tell a checkpoint from an expiry', () => {
    const route = readFileSync(join(process.cwd(), 'src/app/api/cron/health-check/route.ts'), 'utf8')
    expect(route).toContain('instagram_checkpoint: checkpoint')
  })

  it('says to open Instagram, not to reconnect, and the test survives the href', () => {
    const email = JSON.stringify(socialConnectionExpiring)
    expect(email).toContain('{% if event.properties.instagram_checkpoint %}')
    expect(email).toContain('Open Instagram')
    expect(email).toContain('https://www.instagram.com/')
  })
})
