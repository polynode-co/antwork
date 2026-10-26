/**
 * `POST /api/internal/api-keys/[keyId]/usage`: the REST API's policy for a
 * key, asked by the agent service for the same key on `/mcp`.
 *
 * One key, one budget: the subscription check and the `api_usage` daily count
 * are the same functions `authenticateApiV1` runs, and a refusal counts
 * nothing, as on REST.
 */
import { POST } from '@/app/api/internal/api-keys/[keyId]/usage/route'
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth'
import { verifySubscriptionAccess } from '@/lib/api-auth'
import { clearApiUsageCache, DAILY_CALL_LIMIT } from '@/lib/api-v1/rate-limit'

jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => 'agent') }))
jest.mock('@/lib/api-auth', () => ({ verifySubscriptionAccess: jest.fn() }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })),
}))

let stored: number
const sets: Array<{ id: string; data: Record<string, unknown> }> = []
jest.mock('firebase-admin/firestore', () => ({
  FieldValue: { increment: (n: number) => ({ __increment: n }) },
  Timestamp: { fromDate: (d: Date) => d },
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: (id: string) => ({
        get: async () => ({ exists: stored > 0, data: () => ({ count: stored }) }),
        set: async (data: Record<string, unknown>) => {
          sets.push({ id, data })
        },
      }),
    }),
  }),
}))

const KEY = '0123456789abcdef'
const report = (body: unknown, keyId = KEY) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  POST({ json: async () => body } as any, { params: Promise.resolve({ keyId }) })
const json = async (res: Response) => ({ status: res.status, body: await res.json() })

beforeEach(() => {
  jest.clearAllMocks()
  clearApiUsageCache()
  sets.length = 0
  stored = 0
  ;(verifySubscriptionAccess as jest.Mock).mockResolvedValue({ hasAccess: true })
})

it('refuses a caller without the agent service OIDC token', async () => {
  ;(verifyGoogleOidcRequest as jest.Mock).mockResolvedValueOnce(null)
  expect((await report({ ownerId: 'u1', calls: 1 })).status).toBe(401)
  expect(sets).toEqual([])
})

it('counts the reported calls into api_usage in one increment', async () => {
  const { status, body } = await json(await report({ ownerId: 'u1', calls: 7 }))
  expect(status).toBe(200)
  expect(body).toEqual({ allowed: true, limit: DAILY_CALL_LIMIT, remaining: DAILY_CALL_LIMIT - 7 })
  expect(sets).toHaveLength(1)
  expect(sets[0].id).toMatch(new RegExp(`^${KEY}_\\d{4}-\\d{2}-\\d{2}$`))
  expect(sets[0].data).toMatchObject({ keyId: KEY, count: { __increment: 7 } })
  expect(verifySubscriptionAccess).toHaveBeenCalledWith('u1')
})

it('refuses an owner without an active subscription, and counts nothing', async () => {
  ;(verifySubscriptionAccess as jest.Mock).mockResolvedValue({ hasAccess: false })
  const { status, body } = await json(await report({ ownerId: 'u1', calls: 3 }))
  expect(status).toBe(200)
  expect(body).toMatchObject({ allowed: false, code: 'subscription_inactive' })
  expect(sets).toEqual([])
})

it('refuses once the daily ceiling is reached, with when to come back, and counts nothing', async () => {
  stored = DAILY_CALL_LIMIT
  const { body } = await json(await report({ ownerId: 'u1', calls: 1 }))
  expect(body).toMatchObject({ allowed: false, code: 'rate_limit_daily', retryAfterSeconds: expect.any(Number) })
  expect(sets).toEqual([])
})

it.each([
  [{ ownerId: 'u1', calls: 0 }, KEY],
  [{ ownerId: 'u1', calls: 1.5 }, KEY],
  [{ ownerId: 'u1', calls: 100_000 }, KEY],
  [{ calls: 1 }, KEY],
  [{ ownerId: 'u1', calls: 1 }, 'not-a-key-id'],
  [null, KEY],
])('refuses a malformed report %j for %s', async (body, keyId) => {
  expect((await report(body, keyId)).status).toBe(400)
  expect(sets).toEqual([])
})
