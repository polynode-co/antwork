/**
 * "Connect Facebook" from someone Meta already holds a grant for asks Meta to
 * show the Page picker again (`auth_type=rerequest`); otherwise Meta reuses
 * the Pages ticked the first time and a second Page can never be added.
 */
type Doc = Record<string, unknown>
let accounts: Doc[] = []
let failRead = false
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => {
      type Query = { where: (f: string, op: string, v: unknown) => Query; limit: () => Query; get: () => Promise<unknown> }
      const query = (filters: Array<[string, unknown]>): Query => ({
        where: (field, _op, value) => query([...filters, [field, value]]),
        limit: () => query(filters),
        get: async () => {
          if (failRead) throw new Error('read failed')
          const docs = accounts.filter((a) => filters.every(([f, v]) => a[f] === v))
          return { empty: docs.length === 0, docs }
        },
      })
      return query([])
    },
  }),
}))
jest.mock('@/lib/socials/connect-auth', () => ({
  resolveConnectPrincipal: async () => ({ ok: true, principal: { userId: 'u1', workspaceId: 'ws1', surface: 'web' } }),
  connectAuthFailureResponse: jest.fn(),
}))
jest.mock('@/lib/socials/connect-limit-precheck', () => ({ refuseConnectAtAccountLimit: async () => null }))
jest.mock('@/lib/socials/facebook-no-pages', () => ({ recentlyFoundNoFacebookPages: async () => false }))
jest.mock('@/lib/socials/facebook-login-variant', () => ({
  ...jest.requireActual('@/lib/socials/facebook-login-variant'),
  facebookLoginVariant: async () => ({ variant: 'facebook', source: 'flag' }),
}))
jest.mock('@/lib/social-connect-analytics', () => ({ captureSocialConnectStarted: jest.fn() }))

import { NextRequest } from 'next/server'
import { GET as connect } from '@/app/api/socials/facebook/connect/route'

const authType = async (query = '') => {
  const res = await connect(new NextRequest(`https://antwork.io/api/socials/facebook/connect?${query}`))
  return new URL(res.headers.get('location') as string).searchParams.get('auth_type')
}

beforeEach(() => {
  accounts = []
  failRead = false
  process.env.APP_URL = 'https://antwork.io'
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  process.env.FACEBOOK_CLIENT_ID = 'fb-client'
})

describe('Facebook connect: the Page picker comes back after a first grant', () => {
  it('a first-ever connect keeps the plain dialog', async () => {
    expect(await authType()).toBeNull()
  })

  it('the workspace already has a Facebook Page: rerequest', async () => {
    accounts = [{ workspaceId: 'ws1', platform: 'facebook', connectedBy: 'someone-else' }]
    expect(await authType()).toBe('rerequest')
  })

  it('this person connected a Page in another workspace: rerequest', async () => {
    accounts = [{ workspaceId: 'ws2', platform: 'facebook', connectedBy: 'u1' }]
    expect(await authType()).toBe('rerequest')
  })

  it('other platforms do not count', async () => {
    accounts = [{ workspaceId: 'ws1', platform: 'instagram', connectedBy: 'u1' }]
    expect(await authType()).toBeNull()
  })

  it('an explicit account switch still forces the login screen', async () => {
    accounts = [{ workspaceId: 'ws1', platform: 'facebook', connectedBy: 'u1' }]
    expect(await authType('switchAccount=true')).toBe('reauthenticate')
  })

  it('a failed read falls back to the plain dialog', async () => {
    failRead = true
    expect(await authType()).toBeNull()
  })
})
