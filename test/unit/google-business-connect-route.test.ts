/**
 * The Google Business Profile connect: the start (`google_business/connect`)
 * and Google's redirect (`google-business/callback`, the URI registered on the
 * OAuth clients). The callback lists every location the Google user manages
 * and hands them to the picker; nothing is written to `social_accounts` there
 * outside onboarding.
 */
const sessions: Record<string, Record<string, unknown>> = {}
const added: Array<Record<string, unknown>> = []
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'workspaces') {
        return { doc: () => ({ update: jest.fn(), get: async () => ({ exists: true, data: () => ({ ownerId: 'u1' }) }) }) }
      }
      if (name === 'oauth_sessions') {
        return {
          doc: (id: string) => ({
            set: async (d: Record<string, unknown>) => void (sessions[id] = d),
            get: async () => ({ exists: id in sessions, data: () => sessions[id] }),
            delete: async () => void delete sessions[id],
          }),
        }
      }
      const query = { where: () => query, limit: () => query, get: async () => ({ empty: true, docs: [] }) }
      return {
        ...query,
        add: async (doc: Record<string, unknown>) => {
          added.push(doc)
          return { id: 'new' }
        },
      }
    },
  }),
}))
const captureFailed = jest.fn()
const captureConnected = jest.fn()
const captureStarted = jest.fn()
jest.mock('@/lib/social-connect-analytics', () => ({
  captureSocialConnected: (...a: unknown[]) => captureConnected(...a),
  captureSocialConnectFailed: (...a: unknown[]) => captureFailed(...a),
  captureSocialConnectStarted: (...a: unknown[]) => captureStarted(...a),
  redirectWithConnectFailure: jest.fn(async (args: { redirectUrl: string; reason: string }) => {
    captureFailed(args)
    return Response.redirect(args.redirectUrl)
  }),
  reportSocialCallbackError: jest.fn(),
}))
jest.mock('@/lib/socials/connect-auth', () => ({
  resolveConnectPrincipal: async () => ({ ok: true, principal: { userId: 'u1', workspaceId: 'ws1', surface: 'web' } }),
  connectAuthFailureResponse: jest.fn(),
}))
jest.mock('@/lib/socials/connect-attempts', () => ({ markConnectAttemptsAtPicker: jest.fn() }))
jest.mock('@/lib/workspace-naming', () => ({ nameWorkspaceAfterAccount: jest.fn() }))
jest.mock('@/lib/quota-helpers', () => ({
  checkSocialAccountLimit: jest.fn(async () => undefined),
  isAccountPaymentRequired: () => false,
  isSocialAccountLimitReached: () => false,
}))
jest.mock('@/lib/socials/provision-over-allowance', () => ({
  AccountCheckoutNeeded: class extends Error {},
  provisionPaidAccount: jest.fn(),
  gateReconnect: jest.fn(async () => null),
}))

// The allowlist itself is tested in google-business-gating.test.ts.
const allowed = new Set(['u1'])
jest.mock('@/lib/platforms/gated-server', () => ({
  canUsePlatformById: async (_platform: string, uid: string) => allowed.has(uid),
}))

const stored: Array<[string, string]> = []
jest.mock('@/lib/storage-admin', () => ({
  storeSocialProfileImage: jest.fn(async (url: string, _ws: string, _p: string, id: string) => {
    stored.push([id, url])
    return `https://firebasestorage.googleapis.com/v0/b/b/o/profile-${id}.jpg?alt=media`
  }),
}))
let pickerActor = 'u2'
jest.mock('@/lib/client-links/picker-auth', () => ({ pickerActorOrRespond: async () => pickerActor }))

import { NextRequest } from 'next/server'
import { GET as connect } from '@/app/api/socials/google_business/connect/route'
import { GET as callback } from '@/app/api/socials/google-business/callback/route'
import { GET as accounts } from '@/app/api/socials/google_business/accounts/route'
import { POST as select } from '@/app/api/socials/google_business/select/route'
import { signConnectState, verifyConnectState } from '@/lib/socials/oauth-state'

const fetchMock = jest.fn()
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

beforeEach(() => {
  for (const key of Object.keys(sessions)) delete sessions[key]
  added.length = 0
  stored.length = 0
  captureFailed.mockReset()
  captureConnected.mockReset()
  captureStarted.mockReset()
  process.env.APP_URL = 'https://antwork.io'
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  process.env.GOOGLE_BUSINESS_CLIENT_ID = 'gbp-client'
  process.env.GOOGLE_BUSINESS_CLIENT_SECRET = 'gbp-secret'
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.href === 'https://oauth2.googleapis.com/token') {
      const form = new URLSearchParams(String(init?.body))
      if (form.get('code') !== 'good-code') return json({ error: 'invalid_grant' }, 400)
      expect(form.get('redirect_uri')).toBe('https://antwork.io/api/socials/google-business/callback')
      expect(form.get('client_secret')).toBe('gbp-secret')
      return json({ access_token: 'at', refresh_token: 'rt', expires_in: 3599 })
    }
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer at')
    if (url.hostname === 'mybusiness.googleapis.com' && url.pathname.endsWith('/media')) {
      // Location 10 has a profile photo among its other photos; 20 has none.
      return url.pathname === '/v4/accounts/1/locations/10/media'
        ? json({
            mediaItems: [
              { googleUrl: 'https://lh3.googleusercontent.com/cover', locationAssociation: { category: 'COVER' } },
              { googleUrl: 'https://lh3.googleusercontent.com/profile', locationAssociation: { category: 'PROFILE' } },
            ],
          })
        : json({ mediaItems: [{ googleUrl: 'https://lh3.googleusercontent.com/food', locationAssociation: { category: 'FOOD_AND_DRINK' } }] })
    }
    if (url.origin + url.pathname === 'https://mybusinessaccountmanagement.googleapis.com/v1/accounts') {
      return json({ accounts: [{ name: 'accounts/1', type: 'PERSONAL' }, { name: 'accounts/2', type: 'LOCATION_GROUP' }] })
    }
    if (url.pathname === '/v1/accounts/1/locations') {
      expect(url.searchParams.get('readMask')).toContain('title')
      return url.searchParams.get('pageToken')
        ? json({ locations: [{ name: 'locations/20', title: 'Cafe Two', languageCode: 'es' }] })
        : json({
            locations: [{ name: 'locations/10', title: 'Cafe One', storefrontAddress: { addressLines: ['1 Main St'], locality: 'Madrid' } }],
            nextPageToken: 'p2',
          })
    }
    if (url.pathname === '/v1/accounts/2/locations') {
      // The same location under a group: offered once.
      return json({ locations: [{ name: 'locations/10', title: 'Cafe One' }] })
    }
    throw new Error(`unexpected fetch ${url}`)
  })
  global.fetch = fetchMock as unknown as typeof fetch
})

const req = (path: string) => new NextRequest(`https://antwork.io${path}`)
const state = (extra: Record<string, unknown> = {}) => signConnectState({ userId: 'u1', workspaceId: 'ws1', ...extra })!

describe('GET /api/socials/google_business/connect', () => {
  it('sends the browser to Google for business.manage, offline, with the registered redirect URI', async () => {
    const res = await connect(req('/api/socials/google_business/connect?workspaceId=ws1'))
    const location = new URL(res.headers.get('location')!)
    expect(location.origin + location.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    expect(location.searchParams.get('client_id')).toBe('gbp-client')
    expect(location.searchParams.get('scope')).toBe('https://www.googleapis.com/auth/business.manage')
    expect(location.searchParams.get('access_type')).toBe('offline')
    expect(location.searchParams.get('prompt')).toContain('consent')
    expect(location.searchParams.get('redirect_uri')).toBe('https://antwork.io/api/socials/google-business/callback')
    expect(verifyConnectState(location.searchParams.get('state'))).toMatchObject({ userId: 'u1', workspaceId: 'ws1' })
    expect(captureStarted).toHaveBeenCalledWith(expect.objectContaining({ platform: 'google_business' }))
  })

  it('refuses a user who is not on the allowlist, before Google', async () => {
    allowed.delete('u1')
    try {
      const res = await connect(req('/api/socials/google_business/connect?workspaceId=ws1'))
      expect(res.headers.get('location')).toBe(
        'https://antwork.io/workspace/ws1/connections?error=platform_unavailable&platform=google_business'
      )
      expect(captureStarted).not.toHaveBeenCalled()
    } finally {
      allowed.add('u1')
    }
  })

  it('says so when the client is not configured, before Google', async () => {
    delete process.env.GOOGLE_BUSINESS_CLIENT_ID
    const res = await connect(req('/api/socials/google_business/connect?workspaceId=ws1'))
    expect(res.headers.get('location')).toBe('https://antwork.io/workspace/ws1/connections?error=google_business_config_missing')
  })
})

describe('GET /api/socials/google-business/callback', () => {
  it('records a decline (or a user not on the Testing list) as a cancelled connect', async () => {
    const res = await callback(req(`/api/socials/google-business/callback?error=access_denied&state=${encodeURIComponent(state())}`))
    expect(res.headers.get('location')).toContain('error=connect_cancelled')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refuses a state minted for someone not on the allowlist, before the code is spent', async () => {
    const res = await callback(
      req(`/api/socials/google-business/callback?code=good-code&state=${encodeURIComponent(state({ userId: 'u2' }))}`)
    )
    expect(res.headers.get('location')).toContain('error=platform_unavailable')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refuses a state we did not sign, before the code is spent', async () => {
    await callback(req('/api/socials/google-business/callback?code=good-code&state=forged'))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('lists every location once, across accounts and pages, and opens the picker', async () => {
    const res = await callback(req(`/api/socials/google-business/callback?code=good-code&state=${encodeURIComponent(state())}`))
    const location = new URL(res.headers.get('location')!)
    expect(location.pathname).toBe('/workspace/ws1/connections')
    expect(location.searchParams.get('select')).toBe('google_business')
    const session = sessions[location.searchParams.get('sessionId')!]
    expect(session).toMatchObject({ platform: 'google_business', userId: 'u1', accessToken: 'at', refreshToken: 'rt' })
    expect(session.accounts).toEqual([
      {
        id: '10',
        name: 'Cafe One',
        handle: '1 Main St, Madrid',
        type: 'page',
        // The PROFILE photo, not the cover, copied into storage.
        profileImageUrl: 'https://firebasestorage.googleapis.com/v0/b/b/o/profile-10.jpg?alt=media',
        googleBusinessAccountName: 'accounts/1',
      },
      {
        id: '20',
        name: 'Cafe Two',
        type: 'page',
        // No profile photo on Google: the platform mark, never initials.
        profileImageUrl: 'https://antwork.io/google-business-logo.png',
        googleBusinessAccountName: 'accounts/1',
        languageCode: 'es',
      },
    ])
    expect(stored).toEqual([['10', 'https://lh3.googleusercontent.com/profile']])
    expect(added).toEqual([])
  })

  it('answers no_locations_found for a Google account that manages none', async () => {
    fetchMock.mockImplementation(async (input: string | URL) => {
      const url = String(input)
      if (url.startsWith('https://oauth2.googleapis.com/token')) return json({ access_token: 'at', refresh_token: 'rt' })
      return json({})
    })
    const res = await callback(req(`/api/socials/google-business/callback?code=good-code&state=${encodeURIComponent(state())}`))
    expect(res.headers.get('location')).toContain('error=no_locations_found')
  })

  it('answers locations_fetch_failed when Google refuses the listing', async () => {
    fetchMock.mockImplementation(async (input: string | URL) => {
      const url = String(input)
      if (url.startsWith('https://oauth2.googleapis.com/token')) return json({ access_token: 'at', refresh_token: 'rt' })
      return json({ error: { code: 403, status: 'PERMISSION_DENIED', message: 'API not enabled' } }, 403)
    })
    const res = await callback(req(`/api/socials/google-business/callback?code=good-code&state=${encodeURIComponent(state())}`))
    expect(res.headers.get('location')).toContain('error=locations_fetch_failed')
  })

  it('connects the only location at once during onboarding', async () => {
    fetchMock.mockImplementation(async (input: string | URL) => {
      const url = new URL(String(input))
      if (url.href === 'https://oauth2.googleapis.com/token') return json({ access_token: 'at', refresh_token: 'rt' })
      if (url.pathname === '/v1/accounts') return json({ accounts: [{ name: 'accounts/1' }] })
      // The media list failing costs the photo, not the connect.
      if (url.pathname.endsWith('/media')) return json({ error: { code: 403, status: 'PERMISSION_DENIED', message: 'no' } }, 403)
      return json({
        locations: [{ name: 'locations/10', title: 'Cafe One', languageCode: 'en-GB', storefrontAddress: { addressLines: ['1 Example Square'], locality: 'Bilbao' } }],
      })
    })
    const res = await callback(
      req(`/api/socials/google-business/callback?code=good-code&state=${encodeURIComponent(state({ onboarding: true }))}`)
    )
    expect(res.headers.get('location')).toContain('success=google_business_connected')
    expect(added).toHaveLength(1)
    expect(added[0]).toMatchObject({
      platform: 'google_business',
      accountId: '10',
      accountName: 'Cafe One',
      googleBusinessAccountName: 'accounts/1',
      googleBusinessLanguageCode: 'en-GB',
      // A location has no handle: the address is its own field, shown without "@".
      accountHandle: '',
      googleBusinessAddress: '1 Example Square, Bilbao',
      profileImageUrl: 'https://antwork.io/google-business-logo.png',
      refreshToken: 'rt',
      ownerId: 'u1',
    })
    expect(captureConnected).toHaveBeenCalledWith(expect.objectContaining({ platform: 'google_business' }))
  })
})

describe('the location picker routes', () => {
  it('refuse a signed-in user who is not on the allowlist', async () => {
    const list = await accounts(req('/api/socials/google_business/accounts?sessionId=s1'))
    expect(list.status).toBe(403)
    expect(await list.json()).toMatchObject({ code: 'platform_unavailable' })
    const pick = await select(
      new NextRequest('https://antwork.io/api/socials/google_business/select', {
        method: 'POST',
        body: JSON.stringify({ sessionId: 's1', selectedAccountIds: ['10'] }),
      })
    )
    expect(pick.status).toBe(403)
    expect(added).toEqual([])
  })
})

describe('POST /api/socials/google_business/select', () => {
  it('stores a picked location with no handle, its address apart, and its picture', async () => {
    pickerActor = 'u1'
    sessions.s1 = {
      platform: 'google_business',
      userId: 'u1',
      actorId: 'u1',
      workspaceId: 'ws1',
      accessToken: 'at',
      refreshToken: 'rt',
      accounts: [
        {
          id: '10',
          name: 'Example Advisors',
          handle: '1 Example Square, Bilbao',
          type: 'page',
          profileImageUrl: 'https://firebasestorage.googleapis.com/v0/b/b/o/profile-10.jpg?alt=media',
          googleBusinessAccountName: 'accounts/1',
          languageCode: 'es',
        },
      ],
    }
    try {
      const res = await select(
        new NextRequest('https://antwork.io/api/socials/google_business/select', {
          method: 'POST',
          body: JSON.stringify({ sessionId: 's1', selectedAccountIds: ['10'] }),
        })
      )
      expect(res.status).toBe(200)
      expect(added).toHaveLength(1)
      expect(added[0]).toMatchObject({
        platform: 'google_business',
        accountId: '10',
        accountName: 'Example Advisors',
        accountHandle: '',
        googleBusinessAddress: '1 Example Square, Bilbao',
        profileImageUrl: 'https://firebasestorage.googleapis.com/v0/b/b/o/profile-10.jpg?alt=media',
        googleBusinessAccountName: 'accounts/1',
      })
    } finally {
      pickerActor = 'u2'
    }
  })
})
