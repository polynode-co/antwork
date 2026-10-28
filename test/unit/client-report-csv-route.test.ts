/**
 * `GET /api/client/[token]/report/csv`: the client report as a CSV. The link
 * must have the `report` scope with the owner on a plan with reports (both
 * through `resolveReportLink`), the month must be one the page offers, the
 * route is rate limited before it reads anything, and it answers an
 * attachment.
 */
import { NextRequest } from 'next/server'

const resolveClientLinkToken = jest.fn()
jest.mock('@/lib/client-links/client-links', () => ({
  resolveClientLinkToken: (...a: unknown[]) => resolveClientLinkToken(...a),
}))
let reports = true
const hasFeature = jest.fn(async () => reports)
jest.mock('@/lib/billing/agency-features', () => ({ hasFeature: (...a: unknown[]) => hasFeature(...(a as [])) }))

const store: Record<string, unknown> = { ws1: { name: 'Nighthawk Pizza', settings: { defaultPostingSchedule: { timezone: 'UTC' } } } }
const postsGet = jest.fn(async () => ({
  docs: [
    {
      id: 'p1',
      data: () => ({
        workspaceId: 'ws1',
        accountId: 'li',
        platform: 'linkedin',
        status: 'published',
        publishedAt: new Date(Date.UTC(2026, 9, 2, 10)),
        content: { text: '=SUM(A1) launch day', mediaUrls: [] },
        platformMetrics: { linkedin: { metrics: { impressions: 500, likes: 10 }, fetchedAt: new Date(), platformPostId: 'x' } },
      }),
    },
  ],
}))
function chain(get: () => Promise<unknown>): Record<string, unknown> {
  const q: Record<string, unknown> = { get }
  q.where = () => q
  q.orderBy = () => q
  q.limit = () => q
  return q
}
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) =>
      name === 'workspaces'
        ? { doc: (id: string) => ({ get: async () => ({ data: () => store[id] }) }) }
        : name === 'posts'
          ? chain(postsGet)
          : chain(async () => ({ docs: [{ id: 'li', data: () => ({ platform: 'linkedin', accountHandle: 'nighthawk-li' }) }] })),
  }),
  getAdminAuth: () => ({ getUser: async () => ({ displayName: 'Iker' }) }),
}))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: async () => new Response(JSON.stringify({ code: 'failed' }), { status: 500 }),
}))

import { GET } from '@/app/api/client/[token]/report/csv/route'
import { __resetRateLimitForTests } from '@/lib/rate-limit'

const TOKEN = 't'.repeat(43)
const LINK = { id: 'link1', workspaceId: 'ws1', ownerId: 'owner', scopes: ['review', 'report'] }

function call(query = '?month=2026-10', ip = '203.0.113.9') {
  const request = new NextRequest(`https://app.test/api/client/${TOKEN}/report/csv${query}`, {
    headers: { 'x-forwarded-for': ip },
  })
  return GET(request, { params: Promise.resolve({ token: TOKEN }) })
}

beforeEach(() => {
  jest.clearAllMocks()
  __resetRateLimitForTests()
  reports = true
  jest.useFakeTimers({ now: Date.UTC(2026, 10, 10), doNotFake: ['nextTick', 'setImmediate'] })
  resolveClientLinkToken.mockImplementation(async (_t: string, scope?: string) =>
    scope && !LINK.scopes.includes(scope) ? null : LINK
  )
})
afterEach(() => jest.useRealTimers())

it('downloads the month as a CSV attachment', async () => {
  const res = await call()
  expect(res.status).toBe(200)
  expect(resolveClientLinkToken).toHaveBeenCalledWith(TOKEN, 'report')
  expect(hasFeature).toHaveBeenCalledWith('owner', 'reports')
  expect(res.headers.get('content-type')).toContain('text/csv')
  expect(res.headers.get('content-disposition')).toBe('attachment; filename="antwork-report-nighthawk-pizza-2026-10.csv"')
  const body = await res.text()
  expect(body.split('\n')).toHaveLength(2)
  // Formula injection is guarded, and the account column is the handle.
  expect(body).toContain(`"'=SUM(A1) launch day"`)
  expect(body).toContain('"nighthawk-li"')
})

it('answers 404 for a link without the report scope', async () => {
  resolveClientLinkToken.mockResolvedValue(null)
  const res = await call()
  expect(res.status).toBe(404)
  expect(postsGet).not.toHaveBeenCalled()
})

it('answers 404 when the owner plan has no reports', async () => {
  reports = false
  const res = await call()
  expect(res.status).toBe(404)
  expect(postsGet).not.toHaveBeenCalled()
})

it('refuses a month the page does not offer', async () => {
  const res = await call('?month=2020-01')
  expect(res.status).toBe(400)
  expect((await res.json()).code).toBe('invalid_month')
})

it('is rate limited per caller before any read', async () => {
  for (let i = 0; i < 30; i++) expect((await call()).status).toBe(200)
  resolveClientLinkToken.mockClear()
  const res = await call()
  expect(res.status).toBe(429)
  expect(res.headers.get('retry-after')).toBeTruthy()
  expect(resolveClientLinkToken).not.toHaveBeenCalled()
  // Another caller is unaffected.
  expect((await call('?month=2026-10', '198.51.100.4')).status).toBe(200)
})
