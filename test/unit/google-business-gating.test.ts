/**
 * Google Business Profile is gated (src/lib/platforms/gated.ts):
 * allowlisted testers see and connect it,
 * everyone else is never told it exists.
 */
const authUsers: Record<string, { email?: string }> = {
  tester: { email: 'iker.gonzalez@antwork.io' },
  stranger: { email: 'someone@example.com' },
}
jest.mock('@/lib/firebase-admin', () => ({
  getAdminAuth: () => ({
    getUser: async (uid: string) => {
      if (!(uid in authUsers)) throw new Error('auth/user-not-found')
      return authUsers[uid]
    },
  }),
  getAdminDb: () => ({}),
}))
jest.mock('@/lib/workspaces/agent-workspace-reads', () => ({
  workspaceSocialAccountsForAgent: jest.fn(async () => []),
}))

import { GATED_PLATFORMS, PUBLIC_PLATFORMS, canUsePlatform } from '@/lib/platforms/gated'
import { canUsePlatformById } from '@/lib/platforms/gated-server'
import { CLIENT_CONNECT_PLATFORMS, isClientConnectPlatform } from '@/lib/client-links/platforms'
import { buildConnectLinks } from '@/lib/connections/connect-links'
import { publicPlatforms } from '@/lib/api-v1/platforms'

beforeAll(() => {
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  process.env.APP_URL = 'https://antwork.io'
})

describe('the gate', () => {
  it('holds Google Business Profile, and only it', () => {
    expect(GATED_PLATFORMS).toEqual(['google_business'])
    expect(PUBLIC_PLATFORMS).not.toContain('google_business')
    expect(PUBLIC_PLATFORMS).toHaveLength(12)
  })

  it('lets the allowlisted emails and the listed accounts through, case-insensitively', () => {
    expect(canUsePlatform('google_business', { uid: 'x', email: 'tester-1@example.com' })).toBe(true)
    expect(canUsePlatform('google_business', { uid: 'x', email: 'iker.gonzalez@antwork.io' })).toBe(true)
    // an allow-listed account, by id (scope-review.ts)
    expect(canUsePlatform('google_business', { uid: 'RedactedUid03000000000000000' })).toBe(true)
    expect(canUsePlatform('google_business', { uid: 'x', email: 'someone@example.com' })).toBe(false)
    expect(canUsePlatform('google_business', null)).toBe(false)
    expect(canUsePlatform('linkedin', null)).toBe(true)
  })

  it('reads the email from Firebase Auth on the server, and never lets a client link through', async () => {
    expect(await canUsePlatformById('google_business', 'tester')).toBe(true)
    expect(await canUsePlatformById('google_business', 'stranger')).toBe(false)
    expect(await canUsePlatformById('google_business', 'unknown')).toBe(false)
    expect(await canUsePlatformById('google_business', 'client:link1')).toBe(false)
    expect(await canUsePlatformById('x', 'stranger')).toBe(true)
  })

  it('is never offered on a client link', () => {
    expect(CLIENT_CONNECT_PLATFORMS).not.toContain('google_business')
    expect(isClientConnectPlatform('google_business')).toBe(false)
  })

  it('is left out of GET /api/v1/platforms, which answers everyone the same', () => {
    expect(publicPlatforms().map((p) => p.id)).not.toContain('google_business')
  })
})

describe('connect links (MCP get_connection_urls, REST connect-urls)', () => {
  it('give a tester the link and its requirement', async () => {
    const links = await buildConnectLinks('tester', 'ws1')
    expect(links.urls.google_business).toMatch(/^https:\/\/antwork\.io\/connect\/google_business\?/)
    expect(links.requirements.google_business).toContain('Google Business Profile')
    expect(links.notConnected).toContain('google_business')
  })

  it('never name it to anyone else, not even as coming soon', async () => {
    const links = await buildConnectLinks('stranger', 'ws1')
    expect(JSON.stringify({ ...links, accounts: [] })).not.toContain('google_business')
  })
})
