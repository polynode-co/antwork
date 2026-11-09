/**
 * Short connect links (`copyUrls` in MCP get_connection_urls): one document
 * per answer, and `GET /api/c/{code}/{platform}` forwarding to the landing
 * page with the query it holds, only while the token in it is valid.
 */

const docs: Record<string, Record<string, unknown>> = {}

jest.mock('firebase-admin/firestore', () => ({
  Timestamp: { fromMillis: (ms: number) => ({ toMillis: () => ms }) },
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({
      doc: (id: string) => ({
        set: async (data: Record<string, unknown>) => {
          docs[`${name}/${id}`] = data
        },
        get: async () => ({ exists: `${name}/${id}` in docs, data: () => docs[`${name}/${id}`] }),
      }),
    }),
  }),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))

import {
  CONNECT_SHORT_LINKS_COLLECTION,
  SHORT_CODE,
  mintConnectShortCode,
  resolveConnectShortCode,
} from '@/lib/connections/connect-short-links'
import { GET } from '@/app/api/c/[code]/[platform]/route'

const env = { ...process.env }
beforeAll(() => {
  process.env.APP_URL = 'https://antwork.io'
})
afterAll(() => {
  process.env = env
})

const open = async (code: string, platform: string) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const res = await GET({} as any, { params: Promise.resolve({ code, platform }) })
  return { status: res.status, location: res.headers.get('location') }
}

describe('connect short links', () => {
  it('saves the query under a 12-letter code, kept a day past the link for the expired redirect', async () => {
    const code = await mintConnectShortCode({ query: 'workspaceId=w1&mcpToken=t', workspaceId: 'w1', expiresAtMs: 1_000_000 })
    expect(code).toMatch(SHORT_CODE)
    const doc = docs[`${CONNECT_SHORT_LINKS_COLLECTION}/${code}`]
    expect(doc.query).toBe('workspaceId=w1&mcpToken=t')
    expect((doc.expiresAt as { toMillis: () => number }).toMillis()).toBe(1_000_000)
    expect((doc.expireAt as { toMillis: () => number }).toMillis()).toBe(1_000_000 + 86_400_000)
  })

  it('answers the query until the token expires, then the workspace to sign in to', async () => {
    const code = await mintConnectShortCode({ query: 'q=1', workspaceId: 'w1', expiresAtMs: 5_000 })
    expect(await resolveConnectShortCode(code, 4_999)).toEqual({ ok: true, query: 'q=1' })
    expect(await resolveConnectShortCode(code, 5_000)).toEqual({ ok: false, reason: 'expired', workspaceId: 'w1' })
    expect(await resolveConnectShortCode('ZZZZZZZZZZZZ')).toEqual({ ok: false, reason: 'unknown' })
    expect(await resolveConnectShortCode('../../etc')).toEqual({ ok: false, reason: 'unknown' })
  })

  it('forwards a live code to the landing page with its query', async () => {
    const code = await mintConnectShortCode({ query: 'workspaceId=w1&mcpToken=t', workspaceId: 'w1', expiresAtMs: Date.now() + 60_000 })
    expect(await open(code, 'instagram')).toEqual({
      status: 307,
      location: 'https://antwork.io/connect/instagram?workspaceId=w1&mcpToken=t',
    })
  })

  it('sends an expired code to sign in and restart the connect on its workspace, anything else to sign in', async () => {
    const code = await mintConnectShortCode({ query: 'q=1', workspaceId: 'w1', expiresAtMs: Date.now() - 1 })
    expect(await open(code, 'youtube')).toEqual({
      status: 307,
      location: `https://antwork.io/login?returnUrl=${encodeURIComponent('/workspace/w1/connections?connect=youtube')}`,
    })
    expect((await open('ZZZZZZZZZZZZ', 'youtube')).location).toBe('https://antwork.io/login')
    const live = await mintConnectShortCode({ query: 'q=1', workspaceId: 'w1', expiresAtMs: Date.now() + 60_000 })
    expect((await open(live, 'not-a-platform')).location).toBe('https://antwork.io/login')
  })
})
