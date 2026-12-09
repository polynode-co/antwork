/**
 * The guards in front of the testimonial endpoint.
 *
 * The endpoint is signed in only, which replaced a honeypot, a fill timer and
 * a per-IP rate limit. Two things are worth pinning as a result: that an
 * unauthenticated caller gets nothing, and that nothing arriving here can
 * publish itself. `approved` is the only gate between someone's words and the
 * landing page, and the route must set it false whatever the body says.
 *
 * The document ID is the caller's UID, so a person has exactly one testimonial
 * and resubmitting replaces it. That is asserted directly, because it is the
 * reason no duplicate handling exists anywhere else.
 */

import { NextResponse } from 'next/server'
import { POST } from '@/app/api/testimonials/route'
import { sendAdminNotice } from '@/lib/admin-notice'
import { verifyAuthOrRespond } from '@/lib/api-auth'
import { __resetRateLimitForTests } from '@/lib/rate-limit'
import { TESTIMONIAL_LIMITS } from '@/lib/testimonial-limits'
import { grantReviewBonus } from '@/lib/billing/review-bonus-server'
import { captureServer } from '@/lib/server-analytics'

type WrittenDoc = Record<string, unknown>
const set = jest.fn(async (_doc: WrittenDoc) => undefined)
const doc = jest.fn(() => ({ set, get: async () => ({ data: () => ({ email: 'marta@estudio.example' }) }) }))
const collection = jest.fn(() => ({ doc }))

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({ collection })),
}))
jest.mock('@/lib/api-auth', () => ({
  verifyAuthOrRespond: jest.fn(async () => ({ userId: 'uid-123' })),
}))
jest.mock('@/lib/admin-notice', () => ({ sendAdminNotice: jest.fn(async () => undefined) }))
jest.mock('@/lib/billing/review-bonus-server', () => ({
  grantReviewBonus: jest.fn(async () => ({ ok: false, reason: 'not_in_trial' })),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (_e: unknown, _s: string, o: { body?: unknown } = {}) =>
    new Response(JSON.stringify(o.body ?? {}), { status: 500 })
  ),
}))

const notify = sendAdminNotice as jest.Mock
const auth = verifyAuthOrRespond as jest.Mock
const grant = grantReviewBonus as jest.Mock
const capture = captureServer as jest.Mock

const VALID = {
  name: 'Marta Ruiz',
  role: 'Founder',
  company: 'Estudio',
  text: 'I used to spend Sunday evening scheduling a week of posts. Now it is one message and I go do something else entirely.',
  rating: 5,
}

const post = (body: unknown) =>
  POST({
    json: async () => body,
    headers: new Headers(),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any)

/** The doc written by the first successful call. */
const written = (): WrittenDoc => set.mock.calls[0]![0]

describe('POST /api/testimonials', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    __resetRateLimitForTests()
    auth.mockResolvedValue({ userId: 'uid-123' })
  })

  it('stores a valid testimonial', async () => {
    const res = await post(VALID)
    expect(res.status).toBe(200)
    expect(set).toHaveBeenCalledTimes(1)
    expect(written()).toMatchObject({ name: 'Marta Ruiz', role: 'Founder', rating: 5, source: 'form' })
  })

  it('grants the review bonus on submission, whatever the rating, and says the new end', async () => {
    grant.mockResolvedValueOnce({ ok: true, trialEndsAt: Date.UTC(2026, 11, 12) })
    const res = await post({ ...VALID, rating: 1 })
    expect(res.status).toBe(200)
    expect(grant).toHaveBeenCalledWith('uid-123', { site: 'testimonial', link: null })
    expect(await res.json()).toEqual({ ok: true, reviewBonus: { trialEndsAt: '2026-12-12T00:00:00.000Z' } })
  })

  it.each([
    ['granted the bonus', { ok: true, trialEndsAt: Date.UTC(2026, 11, 12) }, true],
    ['not eligible', { ok: false, reason: 'not_in_trial' }, false],
  ])('captures testimonial_submitted on every submission (%s)', async (_, granted, bonus) => {
    grant.mockResolvedValueOnce(granted)
    expect((await post({ ...VALID, rating: 4, locale: 'es' })).status).toBe(200)
    expect(capture).toHaveBeenCalledWith('uid-123', 'testimonial_submitted', {
      rating: 4,
      locale: 'es',
      review_bonus: bonus,
    })
  })

  it('captures testimonial_submitted even when the bonus fails', async () => {
    grant.mockRejectedValueOnce(new Error('firestore down'))
    await post(VALID)
    expect(capture).toHaveBeenCalledWith('uid-123', 'testimonial_submitted', expect.objectContaining({ review_bonus: false }))
  })

  it('answers no bonus when the account is not eligible', async () => {
    const res = await post(VALID)
    expect(await res.json()).toEqual({ ok: true, reviewBonus: null })
  })

  it('keeps the testimonial when the bonus fails', async () => {
    grant.mockRejectedValueOnce(new Error('firestore down'))
    const res = await post(VALID)
    expect(res.status).toBe(200)
    expect(set).toHaveBeenCalledTimes(1)
    expect(await res.json()).toEqual({ ok: true, reviewBonus: null })
  })

  it('refuses an unauthenticated caller', async () => {
    // A real NextResponse, because the route branches on `instanceof
    // NextResponse` — the same shape `verifyAuthOrRespond` returns and the
    // pattern every other authed route in the app uses.
    auth.mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    const res = await post(VALID)
    expect(res.status).toBe(401)
    expect(set).not.toHaveBeenCalled()
  })

  // The load-bearing one. Everything else is hygiene; this is the gate.
  it('stores as unapproved even when the body asks to be approved', async () => {
    await post({ ...VALID, approved: true, approvedAt: new Date() })
    expect(written()).toMatchObject({ approved: false, approvedAt: null })
  })

  it('cannot be talked into a manual source', async () => {
    await post({ ...VALID, source: 'manual' })
    expect(written()).toMatchObject({ source: 'form' })
  })

  it('keys the document on the caller UID so a person has exactly one', async () => {
    await post(VALID)
    expect(doc).toHaveBeenCalledWith('uid-123')
    expect(written()).toMatchObject({ uid: 'uid-123' })
  })

  it('takes the email from the account and ignores one in the body', async () => {
    await post({ ...VALID, email: 'attacker@example.com' })
    expect(written()).toMatchObject({ email: 'marta@estudio.example' })
  })

  it.each([
    ['a missing name', { name: '' }, 'name'],
    ['a name past the limit', { name: 'x'.repeat(101) }, 'name'],
    ['a role past the limit', { role: 'x'.repeat(81) }, 'role'],
    ['a company past the limit', { company: 'x'.repeat(81) }, 'company'],
    ['a testimonial too short to be one', { text: 'great!' }, 'text'],
    ['a testimonial past the limit', { text: 'x'.repeat(601) }, 'text'],
    ['a rating outside the scale', { rating: 9 }, 'rating'],
    ['a fractional rating', { rating: 4.5 }, 'rating'],
  ])('refuses %s and names the field', async (_label, patch, field) => {
    const res = await post({ ...VALID, ...patch })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'invalid_fields', field })
    expect(set).not.toHaveBeenCalled()
  })

  it('accepts a testimonial with no role or company', async () => {
    const res = await post({ name: 'Ana', text: 'x'.repeat(60) })
    expect(res.status).toBe(200)
    expect(written()).toMatchObject({ role: null, company: null, rating: null })
  })

  it('accepts text of exactly the minimum length', async () => {
    const res = await post({ ...VALID, text: 'x'.repeat(TESTIMONIAL_LIMITS.text.min) })
    expect(res.status).toBe(200)
  })

  it('refuses text one character short of the minimum', async () => {
    const res = await post({ ...VALID, text: 'x'.repeat(TESTIMONIAL_LIMITS.text.min - 1) })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ field: 'text' })
  })

  it('refuses a body it cannot parse', async () => {
    const res = await POST({
      json: async () => { throw new SyntaxError('bad json') },
      headers: new Headers(),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any)
    expect(res.status).toBe(400)
    expect(set).not.toHaveBeenCalled()
  })

  it('bounds a runaway client rather than letting it spend writes in a loop', async () => {
    for (let i = 0; i < 10; i++) expect((await post(VALID)).status).toBe(200)
    const refused = await post(VALID)
    expect(refused.status).toBe(429)
    expect(Number(refused.headers.get('Retry-After'))).toBeGreaterThan(0)
    expect(set).toHaveBeenCalledTimes(10)
  })

  it('tells the admin, with the text and the command that publishes it', async () => {
    expect((await post(VALID)).status).toBe(200)
    const notice = notify.mock.calls.at(-1)?.[0]
    expect(notice).toMatchObject({ kind: 'testimonial_submitted', subject: expect.stringContaining('Marta Ruiz') })
    expect(notice.body).toContain(VALID.text)
    expect(notice.body).toContain('/api/admin/testimonials/uid-123')
  })

  it('reports a failed write rather than claiming success', async () => {
    set.mockRejectedValueOnce(new Error('firestore unavailable'))
    const res = await post(VALID)
    expect(res.status).toBe(500)
  })
})
