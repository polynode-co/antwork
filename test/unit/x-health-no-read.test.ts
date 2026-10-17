/**
 * X bills every user read ($0.010). The daily health check used to probe
 * `/2/users/me` for every connected X account, free or paid, to learn what the
 * next publish and the token refresh already find out. It no longer reads X.
 */
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: jest.fn(() => ({ collection: jest.fn() })) }))
jest.mock('@/lib/platforms/x/token', () => ({ isXTokenExpired: jest.fn(() => false) }))

import { checkAccountHealth } from '@/lib/services/connection-health-service'
import type { SocialAccount } from '@/types/database'

it('judges an unexpired X token healthy without calling X', async () => {
  const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async () => {
    throw new Error('no network in this test')
  })
  const account = {
    id: 'xacc',
    platform: 'x',
    accountName: 'Me',
    accessToken: 't',
    refreshToken: 'r',
    expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
  } as unknown as SocialAccount
  const result = await checkAccountHealth(account)
  expect(fetchSpy).not.toHaveBeenCalled()
  expect(result.tokenHealthStatus).not.toBe('needs_reconnection')
  expect(result.tokenHealthStatus).not.toBe('expired')
  fetchSpy.mockRestore()
})
