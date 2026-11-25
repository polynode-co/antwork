/**
 * Who can reach the partner program's routes (#3401): the partner page answers
 * a partner only, the admin routes the admin token only, and the public routes
 * (a link click, an application) record without moving anything. The
 * application's notice is a mock here: no email leaves a test.
 */
import { NextRequest, NextResponse } from 'next/server'
import { PartnerFirestore } from '../utils/partner-firestore'

let db: PartnerFirestore
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn() }))
jest.mock('firebase-admin/firestore', () => ({
  ...jest.requireActual('firebase-admin/firestore'),
  FieldValue: { serverTimestamp: () => 'now', increment: (n: number) => ({ __increment: n }) },
}))
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => db }))
jest.mock('@/lib/api-auth', () => ({ verifyAuthOrRespond: jest.fn() }))
jest.mock('@/lib/admin-notice', () => ({ sendAdminNotice: jest.fn(async () => undefined) }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (error: unknown) => {
    throw error
  }),
}))

import { verifyAuthOrRespond } from '@/lib/api-auth'
import { sendAdminNotice } from '@/lib/admin-notice'
import { __resetRateLimitForTests } from '@/lib/rate-limit'
import { GET as partnerPage } from '@/app/api/user/partner/route'
import { GET as adminList, POST as adminMake } from '@/app/api/admin/partners/route'
import { GET as payoutReport, POST as markPaid } from '@/app/api/admin/partners/payouts/route'
import { POST as click } from '@/app/api/partners/click/route'
import { POST as apply } from '@/app/api/partners/apply/route'

const auth = verifyAuthOrRespond as jest.Mock
const PARTNER = 'PartnerUid0123456789abcd'
const CUSTOMER = 'CustomerUid0123456789abc'
const TOKEN = 'admin-token-for-tests-0123456789'

const request = (url: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) =>
  new NextRequest(new URL(url, 'https://antwork.io'), {
    method: init.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  })
const admin = { authorization: `Bearer ${TOKEN}` }

beforeEach(() => {
  db = new PartnerFirestore()
  db.seed('partners', 'maker-jane', { slug: 'maker-jane', uid: PARTNER, active: true, clicks: 0 })
  db.seed('users', PARTNER, { email: 'partner@example.com', partner: { slug: 'maker-jane' } })
  db.seed('users', CUSTOMER, { email: 'buyer@example.com' })
  process.env.ADMIN_API_TOKEN = TOKEN
  __resetRateLimitForTests()
  jest.clearAllMocks()
})

describe('the partner page', () => {
  it('answers the partner with their link, code and figures', async () => {
    auth.mockResolvedValue({ userId: PARTNER })
    const res = await partnerPage(request('/api/user/partner'))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ code: 'maker-jane', link: expect.stringMatching(/\?via=maker-jane$/), clicks: 0, signups: 0 })
  })

  it('answers anyone else 404, and a signed-out caller with the auth answer', async () => {
    auth.mockResolvedValue({ userId: CUSTOMER })
    expect((await partnerPage(request('/api/user/partner'))).status).toBe(404)
    auth.mockResolvedValue(NextResponse.json({ error: 'unauthorized' }, { status: 401 }))
    expect((await partnerPage(request('/api/user/partner'))).status).toBe(401)
  })
})

describe('the admin routes', () => {
  it('refuse a caller without the admin token, or with a wrong one', async () => {
    const callers: Array<Record<string, string>> = [{}, { authorization: 'Bearer wrong-token-for-tests-012345678' }]
    for (const headers of callers) {
      expect((await adminList(request('/api/admin/partners', { headers }))).status).toBe(401)
      expect((await adminMake(request('/api/admin/partners', { method: 'POST', headers, body: { uid: CUSTOMER, slug: 'x-y-z' } }))).status).toBe(401)
      expect((await payoutReport(request('/api/admin/partners/payouts', { headers }))).status).toBe(401)
      expect((await markPaid(request('/api/admin/partners/payouts', { method: 'POST', headers, body: {} }))).status).toBe(401)
    }
    // A signed-in user's session is not the admin token either.
    auth.mockResolvedValue({ userId: PARTNER })
    expect((await payoutReport(request('/api/admin/partners/payouts'))).status).toBe(401)
  })

  it('make an account a partner, and refuse a slug that is taken', async () => {
    const res = await adminMake(request('/api/admin/partners', { method: 'POST', headers: admin, body: { email: 'Buyer@Example.com', slug: 'Buyer-Club' } }))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, slug: 'buyer-club', uid: CUSTOMER, code: 'buyer-club' })
    expect(db.read('partners', 'buyer-club')).toMatchObject({ uid: CUSTOMER, active: true, clicks: 0 })
    expect(db.read('users', CUSTOMER)?.partner).toMatchObject({ slug: 'buyer-club' })

    const taken = await adminMake(request('/api/admin/partners', { method: 'POST', headers: admin, body: { uid: CUSTOMER, slug: 'maker-jane' } }))
    expect(taken.status).toBe(409)
    expect(await taken.json()).toEqual({ error: 'slug_taken' })
  })

  it('serve the payout report as CSV and refuse a malformed mark-paid', async () => {
    const res = await payoutReport(request('/api/admin/partners/payouts', { headers: admin }))
    expect(res.headers.get('content-type')).toContain('text/csv')
    expect(await res.text()).toBe('partner_slug,partner_uid,email,currency,payable_minor,payable,entries\n')
    const bad = await markPaid(request('/api/admin/partners/payouts', { method: 'POST', headers: admin, body: { slug: 'maker-jane', currency: 'usd', amount: 7.25, reference: 'r', paidOn: '2026-12-01' } }))
    expect(bad.status).toBe(400)
    const none = await markPaid(request('/api/admin/partners/payouts', { method: 'POST', headers: admin, body: { slug: 'maker-jane', currency: 'usd', amount: 725, reference: 'r', paidOn: '2026-12-01' } }))
    expect(none.status).toBe(409)
    expect(await none.json()).toEqual({ error: 'nothing_payable' })
  })
})

describe('a partner link click', () => {
  it('counts the first click in a browser and keeps it in the cookie', async () => {
    const res = await click(request('/api/partners/click', { method: 'POST', body: { slug: 'Maker-Jane' } }))
    expect(res.status).toBe(204)
    expect(res.cookies.get('aw_partner')?.value).toMatch(/^maker-jane\.\d+$/)
    expect(res.cookies.get('aw_partner')?.httpOnly).toBe(true)
    expect(db.read('partners', 'maker-jane')?.clicks).toBe(1)

    const again = await click(
      request('/api/partners/click', { method: 'POST', body: { slug: 'maker-jane' }, headers: { cookie: `aw_partner=${res.cookies.get('aw_partner')!.value}` } })
    )
    expect(again.cookies.get('aw_partner')).toBeUndefined()
    expect(db.read('partners', 'maker-jane')?.clicks).toBe(1)
  })

  it('sets nothing for an unknown partner', async () => {
    const res = await click(request('/api/partners/click', { method: 'POST', body: { slug: 'nobody-here' } }))
    expect(res.status).toBe(204)
    expect(res.cookies.get('aw_partner')).toBeUndefined()
  })
})

describe('an application', () => {
  const valid = { name: 'Sam Creator', email: 'sam@example.com', link: 'https://example.com/newsletter', audience: 'Founders who read a weekly newsletter', message: '', elapsedMs: 8000, locale: 'es' }

  it('is recorded for a person to read, and notified through the existing admin notice', async () => {
    const res = await apply(request('/api/partners/apply', { method: 'POST', body: valid }))
    expect(res.status).toBe(200)
    const [[, saved]] = db.all('partner_applications')
    expect(saved).toMatchObject({ name: 'Sam Creator', email: 'sam@example.com', locale: 'es', status: 'new' })
    expect(sendAdminNotice).toHaveBeenCalledWith(expect.objectContaining({ kind: 'partner_application' }))
    // Nothing is approved: no partner was made.
    expect(db.all('partners')).toHaveLength(1)
  })

  it('names a field that fails, and records nothing from a bot', async () => {
    const bad = await apply(request('/api/partners/apply', { method: 'POST', body: { ...valid, email: 'not-an-email' } }))
    expect(bad.status).toBe(400)
    expect(await bad.json()).toEqual({ error: 'invalid_fields', field: 'email' })
    await apply(request('/api/partners/apply', { method: 'POST', body: { ...valid, company: 'bot inc' } }))
    await apply(request('/api/partners/apply', { method: 'POST', body: { ...valid, elapsedMs: 100 } }))
    expect(db.all('partner_applications')).toHaveLength(0)
    expect(sendAdminNotice).not.toHaveBeenCalled()
  })
})
