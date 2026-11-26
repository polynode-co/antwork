/**
 * #3456: the Facebook picker's accounts route returned the session's accounts
 * whole, and each Facebook Page in the session carries its access token (the
 * select route reads it from there). Every Page token reached the browser.
 *
 * Every picker accounts route now sends only the row the picker draws. The
 * sessions below carry every token field a callback writes, per account and at
 * the top level; none may appear anywhere in a response.
 */
let session: Record<string, unknown> | undefined

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'oauth_sessions') {
        return { doc: () => ({ get: async () => ({ exists: session !== undefined, data: () => session }) }) }
      }
      const query = { where: () => query, get: async () => ({ docs: [] }) }
      return query
    },
  }),
}))
jest.mock('@/lib/client-links/picker-auth', () => ({ pickerActorOrRespond: async () => 'owner-1' }))
jest.mock('@/lib/quota-helpers', () => ({ accountRoomBeforeRefusal: async () => 2 }))
jest.mock('@/lib/platforms/gated-server', () => ({ canUsePlatformById: async () => true }))

import { NextRequest } from 'next/server'
import { GET as facebookAccounts } from '@/app/api/socials/facebook/accounts/route'
import { GET as linkedinAccounts } from '@/app/api/socials/linkedin/accounts/route'
import { GET as youtubeAccounts } from '@/app/api/socials/youtube/accounts/route'
import { GET as googleBusinessAccounts } from '@/app/api/socials/google_business/accounts/route'
import { pickerAccountsForBrowser } from '@/lib/socials/picker-accounts'

const SECRETS = ['page-token-1', 'page-token-2', 'user-token', 'refresh-token']

/** An account as a callback stores it, with every credential field we have seen. */
const account = (id: string | number, n: number) => ({
  id,
  name: `Account ${n}`,
  handle: `account${n}`,
  type: 'page',
  profileImageUrl: `https://storage.example/${n}.png`,
  accessToken: `page-token-${n}`,
  access_token: `page-token-${n}`,
  refreshToken: 'refresh-token',
  googleBusinessAccountName: 'accounts/1',
})

const ROUTES = [
  ['facebook', facebookAccounts],
  ['linkedin', linkedinAccounts],
  ['youtube', youtubeAccounts],
  ['google_business', googleBusinessAccounts],
] as const

describe.each(ROUTES)('%s accounts route', (platform, GET) => {
  beforeEach(() => {
    session = {
      platform,
      userId: 'owner-1',
      workspaceId: 'ws-1',
      accessToken: 'user-token',
      refreshToken: 'refresh-token',
      accounts: [account(1, 1), account('2', 2)],
    }
  })

  it('sends no access or refresh token to the browser', async () => {
    const response = await GET(
      new NextRequest(`http://localhost/api/socials/${platform}/accounts?sessionId=${platform}_${Date.now()}`)
    )
    expect(response.status).toBe(200)
    const body = await response.text()
    for (const secret of SECRETS) expect(body).not.toContain(secret)
    expect(body).not.toMatch(/token/i)

    // The picker still gets everything it draws.
    const data = JSON.parse(body) as { accounts: unknown[] }
    expect(data.accounts).toEqual([
      { id: '1', name: 'Account 1', handle: 'account1', type: 'page', profileImageUrl: 'https://storage.example/1.png' },
      { id: '2', name: 'Account 2', handle: 'account2', type: 'page', profileImageUrl: 'https://storage.example/2.png' },
    ])
  })
})

describe('pickerAccountsForBrowser', () => {
  it('keeps a null picture and omits fields the account does not have', () => {
    expect(pickerAccountsForBrowser([{ id: 7, name: 'Shop', type: 'organization', profileImageUrl: null }])).toEqual([
      { id: '7', name: 'Shop', type: 'organization', profileImageUrl: null },
    ])
  })

  it('answers an empty list for a session without accounts', () => {
    expect(pickerAccountsForBrowser(undefined)).toEqual([])
  })
})
