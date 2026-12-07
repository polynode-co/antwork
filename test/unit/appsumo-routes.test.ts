/**
 * Who reaches the AppSumo routes (#2878): redeeming answers a signed-in
 * user, and only while the switch is on (`APPSUMO_REDEMPTION`, on in dev);
 * making codes and applying refunds answer the admin token only, switch or
 * not, so codes can be made and uploaded before the launch.
 */
import { NextRequest, NextResponse } from 'next/server'
import { PartnerFirestore } from '../utils/partner-firestore'

let db: PartnerFirestore
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => db }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/billing/pro-subscription', () => ({ enforcePlanAccountLimit: jest.fn(async () => ({ paused: 0, restored: 0 })) }))
jest.mock('@/lib/api-auth', () => ({ verifyAuthOrRespond: jest.fn() }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (error: unknown) => {
    throw error
  }),
}))

import { verifyAuthOrRespond } from '@/lib/api-auth'
import { __resetRateLimitForTests } from '@/lib/rate-limit'
import { POST as redeem } from '@/app/api/appsumo/redeem/route'
import { POST as makeCodes } from '@/app/api/admin/appsumo/codes/route'
import { POST as refunds } from '@/app/api/admin/appsumo/refunds/route'

const auth = verifyAuthOrRespond as jest.Mock
const BUYER = 'BuyerUid0123456789abcdef'
const TOKEN = 'admin-token-for-tests-0123456789'
const admin = { authorization: `Bearer ${TOKEN}` }
const ENV = { ...process.env }

const request = (url: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) =>
  new NextRequest(new URL(url, 'https://antwork.io'), {
    method: init.method ?? 'POST',
    headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  })

beforeEach(() => {
  db = new PartnerFirestore()
  db.seed('users', BUYER, { billingModel: 'plans', email: 'buyer@example.com' })
  process.env = { ...ENV, ADMIN_API_TOKEN: TOKEN, APPSUMO_REDEMPTION: 'on' }
  delete process.env.ANTWORK_BILLING_OFF
  __resetRateLimitForTests()
  jest.clearAllMocks()
  auth.mockResolvedValue({ userId: BUYER })
})

afterAll(() => {
  process.env = ENV
})

async function oneCode(): Promise<string> {
  const res = await makeCodes(request('/api/admin/appsumo/codes', { headers: admin, body: { count: 1, batch: 'test' } }))
  return ((await res.json()) as { codes: string[] }).codes[0]
}

describe('POST /api/appsumo/redeem', () => {
  it('redeems a code for the signed-in user', async () => {
    const code = await oneCode()
    const res = await redeem(request('/api/appsumo/redeem', { body: { code } }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ plan: 'pro', codes: 1, maxCodes: 4 })
  })

  it('names each refusal by its code', async () => {
    const code = await oneCode()
    await redeem(request('/api/appsumo/redeem', { body: { code } }))
    const again = await redeem(request('/api/appsumo/redeem', { body: { code } }))
    expect(again.status).toBe(409)
    expect(await again.json()).toMatchObject({ code: 'already_yours' })
    const bad = await redeem(request('/api/appsumo/redeem', { body: { code: 'nope' } }))
    expect(bad.status).toBe(400)
    expect(await bad.json()).toMatchObject({ code: 'invalid' })
    const empty = await redeem(request('/api/appsumo/redeem', { body: {} }))
    expect(await empty.json()).toMatchObject({ code: 'invalid' })
  })

  it('is not found while the switch is off', async () => {
    process.env.APPSUMO_REDEMPTION = 'off'
    const res = await redeem(request('/api/appsumo/redeem', { body: { code: 'AW-7K3M-Q9ZD-4HXP-2B8N' } }))
    expect(res.status).toBe(404)
  })

  it('answers a signed-out caller with the auth answer', async () => {
    auth.mockResolvedValue(NextResponse.json({ error: 'unauthorized' }, { status: 401 }))
    expect((await redeem(request('/api/appsumo/redeem', { body: { code: 'x' } }))).status).toBe(401)
  })

  it('slows down a caller guessing codes', async () => {
    const statuses: number[] = []
    for (let i = 0; i < 12; i++) {
      statuses.push((await redeem(request('/api/appsumo/redeem', { body: { code: `AW-0000-0000-0000-000${i % 10}` } }))).status)
    }
    expect(statuses).toContain(429)
  })
})

describe('the admin routes', () => {
  it('refuse a caller without the admin token', async () => {
    const callers: Array<Record<string, string>> = [{}, { authorization: 'Bearer wrong-token-for-tests-012345678' }]
    for (const headers of callers) {
      expect((await makeCodes(request('/api/admin/appsumo/codes', { headers, body: { count: 1 } }))).status).toBe(401)
      expect((await refunds(request('/api/admin/appsumo/refunds', { headers, body: { codes: [] } }))).status).toBe(401)
    }
  })

  it('make codes with the switch off too', async () => {
    process.env.APPSUMO_REDEMPTION = 'off'
    const res = await makeCodes(request('/api/admin/appsumo/codes', { headers: admin, body: { count: 5, batch: 'launch' } }))
    expect(res.status).toBe(200)
    const body = (await res.json()) as { codes: string[]; batch: string }
    expect(body.codes).toHaveLength(5)
    expect(body.batch).toBe('launch')
  })

  it('refuse a count outside 1 to 10,000', async () => {
    expect((await makeCodes(request('/api/admin/appsumo/codes', { headers: admin, body: { count: 0 } }))).status).toBe(400)
    expect((await makeCodes(request('/api/admin/appsumo/codes', { headers: admin, body: { count: 10_001 } }))).status).toBe(400)
  })

  it('apply a refund list and count each outcome', async () => {
    const code = await oneCode()
    await redeem(request('/api/appsumo/redeem', { body: { code } }))
    const res = await refunds(request('/api/admin/appsumo/refunds', { headers: admin, body: { codes: [code, 'nonsense'] } }))
    expect(res.status).toBe(200)
    const body = (await res.json()) as { summary: Record<string, number>; results: Array<{ outcome: string }> }
    expect(body.summary).toEqual({ refunded: 1, invalid: 1 })
    expect(body.results.map((r) => r.outcome)).toEqual(['refunded', 'invalid'])
  })

  it('refuse a refund list that is not a list', async () => {
    expect((await refunds(request('/api/admin/appsumo/refunds', { headers: admin, body: { codes: 'AW-1' } }))).status).toBe(400)
  })
})
