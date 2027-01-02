/**
 * The same OAuth callback URL requested again while the first request is still
 * running (#543). A provider may revoke the token it issued when its code comes
 * back, so a second exchange could leave the account unconnected. Runs the real
 * LinkedIn callback against a provider that does exactly that.
 */
import { readFileSync, readdirSync, existsSync } from 'fs'
import { join } from 'path'

const sessions = new Map<string, Record<string, unknown>>()
let createFails = false
const tick = () => new Promise((resolve) => setImmediate(resolve))

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'workspaces') {
        return { doc: () => ({ get: async () => ({ exists: true, data: () => ({ ownerId: 'u1' }) }) }) }
      }
      const query = { where: () => query, limit: () => query, get: async () => ({ empty: true, docs: [] }) }
      return {
        ...query,
        doc: (id: string) => ({
          create: async (d: Record<string, unknown>) => {
            await tick()
            if (createFails) throw Object.assign(new Error('unavailable'), { code: 14 })
            if (sessions.has(id)) throw Object.assign(new Error('exists'), { code: 6 })
            sessions.set(id, d)
          },
          set: async (d: Record<string, unknown>) => void sessions.set(id, d),
          update: async (d: Record<string, unknown>) => void sessions.set(id, { ...sessions.get(id), ...d }),
          get: async () => ({ exists: sessions.has(id), data: () => sessions.get(id) }),
          delete: async () => void sessions.delete(id),
        }),
      }
    },
  }),
}))
const captureFailed = jest.fn()
jest.mock('@/lib/social-connect-analytics', () => ({
  captureSocialConnected: jest.fn(),
  captureSocialConnectFailed: (...a: unknown[]) => captureFailed(...a),
  redirectWithConnectFailure: jest.fn(async (args: { redirectUrl: string }) => {
    captureFailed(args)
    return Response.redirect(args.redirectUrl)
  }),
  reportSocialCallbackError: jest.fn(),
}))
jest.mock('@/lib/socials/connect-attempts', () => ({ markConnectAttemptsAtPicker: jest.fn() }))
jest.mock('@/lib/workspace-naming', () => ({ nameWorkspaceAfterAccount: jest.fn() }))
jest.mock('@/lib/storage-admin', () => ({ storeSocialProfileImage: jest.fn(async () => undefined) }))

import { NextRequest } from 'next/server'
import { GET as callback } from '@/app/api/socials/linkedin/callback/route'
import { DUPLICATE_WAIT_MS, oncePerCode } from '@/lib/socials/callback-once'
import { signConnectState } from '@/lib/socials/oauth-state'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
/** code -> the token it was redeemed for, or null once a second use revoked it. */
const redeemed = new Map<string, string | null>()
let exchanges: string[] = []
let profileAnswer: (() => Response) | null = null

const linkedin = async (input: string | URL, init?: RequestInit) => {
  const url = String(input)
  await tick()
  if (url.endsWith('/oauth/v2/accessToken')) {
    const code = new URLSearchParams(String(init?.body)).get('code')!
    exchanges.push(code)
    if (redeemed.has(code)) {
      redeemed.set(code, null)
      return json({ error: 'invalid_grant' }, 400)
    }
    redeemed.set(code, `token-${code}`)
    return json({ access_token: `token-${code}`, expires_in: 3600 })
  }
  const token = (init?.headers as Record<string, string>).Authorization.replace('Bearer ', '')
  if (![...redeemed.values()].includes(token)) return json({ message: 'revoked', status: 401 }, 401)
  if (url === 'https://api.linkedin.com/v2/me') {
    return profileAnswer?.() ?? json({ id: 'p1', localizedFirstName: 'Test', localizedLastName: 'Person' })
  }
  return json({ elements: [] })
}

let n = 0
const newState = () => signConnectState({ workspaceId: 'ws1', userId: 'u1', attempt: n++ })!
const request = (code: string, state: string) =>
  new NextRequest(
    `https://app.test/api/socials/linkedin/callback?code=${code}&state=${encodeURIComponent(state)}`
  )
const locationOf = (res: Response) => res.headers.get('location')!
const pickers = () => [...sessions.keys()].filter((id) => id.startsWith('linkedin_'))

const originalFetch = global.fetch
beforeEach(() => {
  process.env.APP_URL = 'https://app.test'
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  sessions.clear()
  redeemed.clear()
  exchanges = []
  profileAnswer = null
  createFails = false
  captureFailed.mockReset()
  global.fetch = jest.fn(linkedin) as unknown as typeof fetch
  for (const level of ['log', 'warn', 'error'] as const) jest.spyOn(console, level).mockClear().mockImplementation(() => {})
})
afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
  global.fetch = originalFetch
})

describe('the LinkedIn callback requested twice', () => {
  it('exchanges the code once, and both requests reach the same picker', async () => {
    const state = newState()
    const [a, b] = await Promise.all([callback(request('c1', state)), callback(request('c1', state))])
    expect(exchanges).toEqual(['c1'])
    expect(pickers()).toHaveLength(1)
    expect(locationOf(a)).toBe(
      `https://app.test/workspace/ws1/connections?select=linkedin&sessionId=${pickers()[0]}`
    )
    expect(locationOf(b)).toBe(locationOf(a))
    expect(captureFailed).not.toHaveBeenCalled()
  })

  it('does not exchange again when the URL is reloaded later', async () => {
    const state = newState()
    const first = await callback(request('c1', state))
    const again = await callback(request('c1', state))
    expect(exchanges).toEqual(['c1'])
    expect(locationOf(again)).toBe(locationOf(first))
  })

  it('lets a retry with a new state and code through', async () => {
    await callback(request('c1', newState()))
    const retry = await callback(request('c2', newState()))
    expect(exchanges).toEqual(['c1', 'c2'])
    expect(pickers()).toHaveLength(2)
    expect(locationOf(retry)).toContain('select=linkedin')
  })

  it('still connects when the claim cannot be written', async () => {
    createFails = true
    expect(locationOf(await callback(request('c1', newState())))).toContain('select=linkedin')
  })

  it('claims nothing for a state we did not sign', async () => {
    await callback(request('c1', 'forged.state'))
    expect(sessions.size).toBe(0)
    expect(exchanges).toEqual([])
  })

  it('keeps the code, state, person and workspace out of the claim', async () => {
    const state = newState()
    await callback(request('secret-code', state))
    const [id, data] = [...sessions].find(([key]) => key.startsWith('callback_'))!
    expect(id).toMatch(/^callback_[0-9a-f]{64}$/)
    expect(Object.keys(data).sort()).toEqual(['createdAt', 'done', 'expiresAtTimestamp', 'kind', 'redirect'])
    expect(JSON.stringify(data)).not.toContain('secret-code')
  })
})

describe('oncePerCode', () => {
  it('sends a duplicate to the notice when the first never finishes', async () => {
    jest.useFakeTimers()
    const guarded = oncePerCode('linkedin', () => new Promise<Response>(() => {}))
    const state = newState()
    void guarded(request('c1', state))
    await jest.advanceTimersByTimeAsync(10)
    const duplicate = guarded(request('c1', state))
    await jest.advanceTimersByTimeAsync(DUPLICATE_WAIT_MS + 1000)
    expect(locationOf(await duplicate)).toBe('https://app.test/workspace/ws1/connections?notice=connect_duplicate')
  })

  it('releases the claim when the callback throws', async () => {
    const guarded = oncePerCode('linkedin', async () => {
      throw new Error('boom')
    })
    await expect(guarded(request('c1', newState()))).rejects.toThrow('boom')
    expect(sessions.size).toBe(0)
  })
})

describe('a refused LinkedIn profile', () => {
  const logged = () =>
    (console.warn as jest.Mock).mock.calls
      .map(([line]) => String(line))
      .find((line) => line.includes('Failed to fetch LinkedIn profile'))!

  it('logs the status and LinkedIn’s reason', async () => {
    profileAnswer = () => json({ serviceErrorCode: 65601, message: 'The token has been revoked', status: 401 }, 401)
    expect(locationOf(await callback(request('c1', newState())))).toContain('error=profile_fetch_failed')
    expect(JSON.parse(logged())).toMatchObject({
      severity: 'WARNING',
      status: 401,
      provider_error_description: 'The token has been revoked',
    })
  })

  it('never logs the token from a body it cannot parse', async () => {
    profileAnswer = () => new Response('<html>bad token-c1</html>', { status: 502 })
    await callback(request('c1', newState()))
    expect(JSON.parse(logged())).toMatchObject({ status: 502, body: '<html>bad [token]</html>' })
  })
})

it('guards every callback that redeems a code from the URL', () => {
  const dir = join(process.cwd(), 'src/app/api/socials')
  const unguarded = readdirSync(dir)
    .map((name) => join(dir, name, 'callback/route.ts'))
    .filter((path) => existsSync(path))
    .filter((path) => {
      const source = readFileSync(path, 'utf8')
      return source.includes("searchParams.get('code')") && !source.includes('export const GET = oncePerCode(')
    })
  expect(unguarded).toEqual([])
})
