/**
 * Public routes with no user to key on are rate-limited by IP (#3643): the
 * reviewer sign-in (a guessable secret), both image proxies and link metadata
 * (outbound fetches a caller names), and the data-deletion request (it emails
 * any address). Each one answers 429 with `Retry-After` past its budget, keeps
 * its own bucket, and does not limit a caller it cannot identify.
 */
import { NextRequest } from 'next/server'
import { __resetRateLimitForTests } from '@/lib/rate-limit'
import { limitByIp } from '@/lib/ip-rate-limit'

jest.mock('@/lib/firebase-admin', () => ({
  initializeAdmin: () => undefined,
  getAdminAuth: () => ({ createCustomToken: async () => 'minted', getUser: async () => ({}) }),
  getAdminDb: () => ({}),
  getAdminStorage: () => ({}),
  canSignUrls: async () => false,
}))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: () => new Response(JSON.stringify({ error: 'failed' }), { status: 500 }),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: async () => undefined }))
jest.mock('@/services/email-service', () => ({ EmailService: {} }))
jest.mock('@/lib/ssrf-safe-fetch', () => ({
  ssrfSafeFetch: jest.fn(),
  SsrfError: class SsrfError extends Error {},
}))

import { POST as reviewerPOST } from '@/app/api/auth/reviewer/route'
import { GET as proxyGET } from '@/app/api/image/proxy/route'
import { GET as proxyExternalGET } from '@/app/api/image/proxy-external/route'
import { GET as linkMetadataGET } from '@/app/api/link/metadata/route'
import { POST as deletionPOST } from '@/app/api/data-deletion-request/route'

const IP = '203.0.113.7'
const OTHER_IP = '198.51.100.9'

function request(path: string, ip: string | null, init: { method?: string; body?: unknown } = {}): NextRequest {
  const headers = new Headers({ 'Content-Type': 'application/json' })
  if (ip) headers.set('x-forwarded-for', ip)
  return new NextRequest(`https://antwork.io${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
}

type Call = (ip: string | null) => Promise<Response>

/** Each route, its budget, and one call that never reaches a real dependency. */
const ROUTES: Array<{ name: string; limit: number; call: Call }> = [
  {
    name: 'reviewer sign-in',
    limit: 10,
    call: (ip) => reviewerPOST(request('/api/auth/reviewer', ip, { method: 'POST', body: { token: 'wrong' } })),
  },
  { name: 'image proxy', limit: 600, call: (ip) => proxyGET(request('/api/image/proxy', ip)) },
  { name: 'external image proxy', limit: 60, call: (ip) => proxyExternalGET(request('/api/image/proxy-external', ip)) },
  { name: 'link metadata', limit: 30, call: (ip) => linkMetadataGET(request('/api/link/metadata', ip)) },
  {
    name: 'data-deletion request',
    limit: 3,
    call: (ip) => deletionPOST(request('/api/data-deletion-request', ip, { method: 'POST', body: {} })),
  },
]

const original = { ...process.env }

beforeEach(() => {
  __resetRateLimitForTests()
  process.env.REVIEWER_ACCESS_SECRET = 'a-long-enough-reviewer-secret-value'
  process.env.REVIEWER_ACCESS_UID = 'reviewer-uid'
  jest.spyOn(console, 'log').mockImplementation(() => undefined)
  jest.spyOn(console, 'warn').mockImplementation(() => undefined)
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => {
  process.env = { ...original }
  jest.restoreAllMocks()
})

describe.each(ROUTES)('$name', ({ limit, call }) => {
  it('answers until the budget is spent, then 429 with Retry-After', async () => {
    for (let i = 0; i < limit; i++) {
      expect((await call(IP)).status).not.toBe(429)
    }
    const limited = await call(IP)
    expect(limited.status).toBe(429)
    expect(Number(limited.headers.get('Retry-After'))).toBeGreaterThan(0)
  })

  it('keeps one IP from spending another IP’s budget', async () => {
    for (let i = 0; i <= limit; i++) await call(IP)
    expect((await call(OTHER_IP)).status).not.toBe(429)
  })

  it('does not limit a caller with no IP', async () => {
    for (let i = 0; i <= limit; i++) {
      expect((await call(null)).status).not.toBe(429)
    }
  })
})

describe('the routes keep separate buckets', () => {
  it('a spent data-deletion budget leaves link metadata open for the same IP', async () => {
    for (let i = 0; i <= 3; i++) await ROUTES[4].call(IP)
    expect((await ROUTES[4].call(IP)).status).toBe(429)
    expect((await ROUTES[3].call(IP)).status).not.toBe(429)
  })
})

describe('the reviewer sign-in when it is off', () => {
  it('answers 404, never 429, so the limiter does not reveal the route', async () => {
    delete process.env.REVIEWER_ACCESS_SECRET
    for (let i = 0; i <= 20; i++) {
      expect((await ROUTES[0].call(IP)).status).toBe(404)
    }
  })
})

describe('the proxies’ 429', () => {
  it.each([ROUTES[1], ROUTES[2]])('$name carries the sandboxing headers of every proxy answer', async ({ limit, call }) => {
    for (let i = 0; i < limit; i++) await call(IP)
    const limited = await call(IP)
    expect(limited.status).toBe(429)
    expect(limited.headers.get('Content-Security-Policy')).toBe("sandbox; default-src 'none'")
    expect(limited.headers.get('X-Content-Type-Options')).toBe('nosniff')
  })
})

describe('the data-deletion 429', () => {
  it('carries a sentence the page can show', async () => {
    for (let i = 0; i < 3; i++) await ROUTES[4].call(IP)
    const limited = await ROUTES[4].call(IP)
    await expect(limited.json()).resolves.toEqual({ error: 'Too many requests. Please try again later.' })
  })
})

describe('limitByIp', () => {
  it('answers rate_limited by default', async () => {
    const headers = new Headers({ 'x-forwarded-for': IP })
    expect(limitByIp(headers, 'scope', { count: 1, windowMs: 60_000 })).toBeNull()
    const limited = limitByIp(headers, 'scope', { count: 1, windowMs: 60_000 })
    expect(limited?.status).toBe(429)
    await expect(limited?.json()).resolves.toEqual({ error: 'rate_limited' })
  })

  it('reads the client from the right of a spoofed x-forwarded-for', () => {
    // The client can start the header; Google's LB appends the real address.
    const spoofed = (fake: string) => new Headers({ 'x-forwarded-for': `${fake}, ${IP}` })
    expect(limitByIp(spoofed('1.1.1.1'), 'scope', { count: 1, windowMs: 60_000 })).toBeNull()
    expect(limitByIp(spoofed('2.2.2.2'), 'scope', { count: 1, windowMs: 60_000 })?.status).toBe(429)
  })
})
