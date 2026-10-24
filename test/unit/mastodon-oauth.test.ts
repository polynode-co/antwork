/**
 * Antwork registers itself once per Mastodon server and reuses that client.
 */
const apps: Record<string, Record<string, unknown>> = {}
const createConflict = { next: false }
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name !== 'mastodon_apps') throw new Error(`unexpected collection ${name}`)
      return {
        doc: (id: string) => ({
          get: async () => ({ exists: id in apps, data: () => apps[id] }),
          set: async (data: Record<string, unknown>) => {
            apps[id] = data
          },
          create: async (data: Record<string, unknown>) => {
            if (createConflict.next) {
              createConflict.next = false
              apps[id] = { host: id, clientId: 'winner', clientSecret: 'winner-secret', redirectUri: 'x', scopes: 'y' }
              throw Object.assign(new Error('ALREADY_EXISTS'), { code: 6 })
            }
            if (id in apps) throw new Error('ALREADY_EXISTS')
            apps[id] = data
          },
          delete: async () => {
            delete apps[id]
          },
        }),
      }
    },
  }),
}))
jest.mock('node:dns/promises', () => ({ lookup: async () => [{ address: '93.184.216.34', family: 4 }] }))

import {
  MASTODON_SCOPES,
  buildAuthorizeUrl,
  forgetStoredApp,
  getOrRegisterApp,
  newPkcePair,
  readStoredApp,
  supportsPkce,
} from '@/lib/platforms/mastodon/oauth'
import crypto from 'crypto'

const fetchMock = jest.fn()
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
let registrations = 0

beforeEach(() => {
  for (const key of Object.keys(apps)) delete apps[key]
  registrations = 0
  process.env.APP_URL = 'https://antwork.io'
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.pathname === '/api/v1/apps') {
      registrations += 1
      const form = new URLSearchParams(String(init?.body))
      expect(form.get('redirect_uris')).toBe('https://antwork.io/api/socials/mastodon/callback')
      expect(form.get('scopes')).toBe(MASTODON_SCOPES)
      expect(form.get('client_name')).toBe('Antwork')
      return json({ client_id: `cid-${registrations}`, client_secret: `secret-${registrations}` })
    }
    if (url.pathname === '/.well-known/oauth-authorization-server') {
      return url.hostname === 'new.example'
        ? json({ code_challenge_methods_supported: ['S256'] })
        : json({ error: 'Not found' }, 404)
    }
    throw new Error(`unexpected fetch ${url}`)
  })
  global.fetch = fetchMock as unknown as typeof fetch
})

describe('getOrRegisterApp', () => {
  it('registers on first use and caches by host', async () => {
    const first = await getOrRegisterApp('https://m.example')
    expect(first).toMatchObject({ host: 'm.example', clientId: 'cid-1', clientSecret: 'secret-1' })
    expect(apps['m.example']).toMatchObject({ clientId: 'cid-1', scopes: MASTODON_SCOPES })

    const second = await getOrRegisterApp('https://m.example')
    expect(second.clientId).toBe('cid-1')
    expect(registrations).toBe(1)
    expect(await readStoredApp('m.example')).toMatchObject({ clientId: 'cid-1' })
  })

  it('registers again when the cached client was made for another callback URL', async () => {
    await getOrRegisterApp('https://m.example')
    process.env.APP_URL = 'https://dev.antwork.io'
    fetchMock.mockImplementationOnce(async () => json({ client_id: 'cid-dev', client_secret: 's-dev' }))
    const again = await getOrRegisterApp('https://m.example')
    expect(again.clientId).toBe('cid-dev')
    expect(apps['m.example'].redirectUri).toBe('https://dev.antwork.io/api/socials/mastodon/callback')
  })

  it('uses the client stored first when two connects race', async () => {
    createConflict.next = true
    const app = await getOrRegisterApp('https://m.example')
    expect(app.clientId).toBe('winner')
  })

  it('forgets a client the server no longer knows', async () => {
    await getOrRegisterApp('https://m.example')
    await forgetStoredApp('m.example')
    expect(await readStoredApp('m.example')).toBeNull()
  })
})

describe('PKCE', () => {
  it('is used only where the server publishes S256', async () => {
    expect(await supportsPkce('https://new.example')).toBe(true)
    expect(await supportsPkce('https://old.example')).toBe(false)
  })

  it('puts the S256 challenge of the verifier on the authorize URL', () => {
    const { verifier, challenge } = newPkcePair()
    expect(crypto.createHash('sha256').update(verifier).digest('base64url')).toBe(challenge)
    const url = new URL(
      buildAuthorizeUrl({ origin: 'https://m.example', clientId: 'cid', redirectUri: 'https://antwork.io/cb', state: 's', codeChallenge: challenge }),
    )
    expect(url.origin + url.pathname).toBe('https://m.example/oauth/authorize')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: 'code',
      client_id: 'cid',
      redirect_uri: 'https://antwork.io/cb',
      scope: MASTODON_SCOPES,
      state: 's',
      code_challenge: challenge,
      code_challenge_method: 'S256',
    })
  })
})
