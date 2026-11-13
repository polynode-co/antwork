/**
 * Seeded demo accounts stay out of the nightly sweeps, and a refused Meta
 * refresh keeps Meta's reason (#2893).
 */
const update = jest.fn(async () => undefined)
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: () => ({ doc: () => ({ update }) }) }),
  getAdminStorage: () => ({}),
}))
jest.mock('@/lib/webhooks/emit', () => ({ emitAccountEvent: jest.fn(async () => undefined) }))

import { isSeededAccount, metaErrorReason } from '@/lib/socials/seeded-accounts'
import { refreshInstagramToken } from '@/lib/platforms/instagram/token'
import { refreshThreadsToken } from '@/lib/platforms/threads/token'
import type { SocialAccount } from '@/types/database'

const fetchMock = jest.fn()
beforeEach(() => {
  fetchMock.mockReset()
  update.mockClear()
  global.fetch = fetchMock as unknown as typeof fetch
  process.env.INSTAGRAM_CLIENT_SECRET = 'x'
  process.env.THREADS_CLIENT_SECRET = 'x'
})

describe('seeded demo accounts', () => {
  it('are recognised by their seedTag', () => {
    expect(isSeededAccount({ seedTag: 'claude-reviewer-multi' })).toBe(true)
    expect(isSeededAccount({ seedTag: '' })).toBe(false)
    expect(isSeededAccount({})).toBe(false)
    expect(isSeededAccount(undefined)).toBe(false)
  })
})

describe("Meta's reason", () => {
  it('is read from a Graph error body, and nothing else', () => {
    expect(
      metaErrorReason(JSON.stringify({ error: { message: 'Error validating access token: The user has not authorized application 123.', code: 190 } }))
    ).toBe('Error validating access token: The user has not authorized application 123.')
    expect(metaErrorReason('<html>bad gateway</html>')).toBeNull()
    expect(metaErrorReason(JSON.stringify({ error: {} }))).toBeNull()
  })

  const PASSWORD = {
    error: {
      message: 'Error validating access token: The session has been invalidated because the user changed their password or Facebook has changed the session for security reasons.',
      type: 'OAuthException',
      code: 190,
    },
  }

  it('rides along in the Instagram refresh error, which keeps its old wording', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(PASSWORD), { status: 400 }))
    const account = { id: 'a1', platform: 'instagram', accessToken: 'IGAAtoken', loginType: 'instagram_business_login' } as unknown as SocialAccount
    const error = await refreshInstagramToken(account).catch((e: Error) => e)
    expect(String((error as Error).message)).toMatch(/^Instagram access token has expired and cannot be refreshed\./)
    expect(String((error as Error).message)).toContain('(Instagram said: Error validating access token: The session has been invalidated because the user changed their password')
    expect((error as Error).message).not.toContain('IGAAtoken')
    expect(update).toHaveBeenCalledWith({ tokenHealthStatus: 'needs_reconnection' })
  })

  it('and in the Threads one', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(PASSWORD), { status: 400 }))
    const account = { id: 't1', platform: 'threads', accessToken: 'THtoken' } as unknown as SocialAccount
    const error = await refreshThreadsToken(account).catch((e: Error) => e)
    expect(String((error as Error).message)).toMatch(/^Threads access token has expired and cannot be refreshed\..*\(Threads said: Error validating access token/)
  })
})
