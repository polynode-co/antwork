/**
 * The guards in front of the testimonial endpoint.
 *
 * This route is open to strangers and the text it accepts is destined for the
 * landing page, so two things are worth pinning: which requests reach the
 * write, and — the one that actually matters — that nothing arriving here can
 * publish itself. `approved` is the only gate between a stranger's words and
 * the front page, and the route must set it to false whatever the body says.
 *
 * Firestore and the notification email are both mocked. What is under test is
 * the shape of what reaches them.
 */

import { POST } from '@/app/api/testimonials/route'
import { EmailService } from '@/services/email-service'
import { getAdminDb } from '@/lib/firebase-admin'
import { __resetRateLimitForTests } from '@/lib/rate-limit'
import { TESTIMONIAL_LIMITS } from '@/lib/testimonial-limits'

const add = jest.fn(async () => ({ id: 'doc-1' }))

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({ collection: () => ({ add }) })),
}))
jest.mock('@/services/email-service', () => ({
  EmailService: { sendTestimonialNotification: jest.fn(async () => undefined) },
}))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (_e: unknown, _s: string, o: { body?: unknown } = {}) =>
    new Response(JSON.stringify(o.body ?? {}), { status: 500 })
  ),
}))

const notify = EmailService.sendTestimonialNotification as jest.Mock

const VALID = {
  name: 'Marta Ruiz',
  email: 'marta@estudio.example',
  role: 'Founder',
  company: 'Estudio',
  text: 'I used to spend Sunday evening scheduling a week of posts. Now it is one message and I go and do something else entirely.',
  rating: 5,
  elapsedMs: 30_000,
}

// Each test gets its own IP so the limiter's per-key counting does not leak
// between them.
let ipCounter = 0
const post = (body: unknown, ip = `198.51.100.${++ipCounter}`) =>
  POST({
    json: async () => body,
    headers: new Headers({ 'x-forwarded-for': ip }),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any)

describe('POST /api/testimonials', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    __resetRateLimitForTests()
  })

  it('stores a valid testimonial', async () => {
    const res = await post(VALID)
    expect(res.status).toBe(200)
    expect(add).toHaveBeenCalledTimes(1)
    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Marta Ruiz', role: 'Founder', rating: 5, source: 'form' })
    )
  })

  // The load-bearing one. Everything else here is hygiene; this is the gate.
  it('stores as unapproved even when the body asks to be approved', async () => {
    await post({ ...VALID, approved: true, approvedAt: new Date() })
    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({ approved: false, approvedAt: null })
    )
  })

  it('cannot be talked into a manual source', async () => {
    // `source` distinguishes what we transcribed from what a stranger sent.
    await post({ ...VALID, source: 'manual' })
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ source: 'form' }))
  })

  it('swallows a filled honeypot without storing', async () => {
    const res = await post({ ...VALID, website: 'https://acme.example' })
    // 200, not 400: a bot that learns which shape gets rejected can adapt.
    expect(res.status).toBe(200)
    expect(add).not.toHaveBeenCalled()
  })

  it('swallows a submit that arrived too fast to have been written', async () => {
    const res = await post({ ...VALID, elapsedMs: 200 })
    expect(res.status).toBe(200)
    expect(add).not.toHaveBeenCalled()
  })

  it('rejects a direct POST that omits the fill time entirely', async () => {
    const { elapsedMs: _drop, ...noTiming } = VALID
    await post(noTiming)
    expect(add).not.toHaveBeenCalled()
  })

  it.each([
    ['a missing name', { name: '' }, 'name'],
    ['a name past the limit', { name: 'x'.repeat(101) }, 'name'],
    ['an address that is not one', { email: 'not-an-address' }, 'email'],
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
    expect(add).not.toHaveBeenCalled()
  })

  it('accepts a testimonial with no email, role or company', async () => {
    // Only words and a name are required; the rest is a nicety, and demanding
    // an address turns away someone who was willing to say something kind.
    const res = await post({ name: 'Ana', text: 'x'.repeat(60), elapsedMs: 30_000 })
    expect(res.status).toBe(200)
    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({ email: null, role: null, company: null, rating: null })
    )
  })

  it('accepts text of exactly the minimum length', async () => {
    const res = await post({ ...VALID, text: 'x'.repeat(TESTIMONIAL_LIMITS.text.min) })
    expect(res.status).toBe(200)
    expect(add).toHaveBeenCalledTimes(1)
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
    expect(add).not.toHaveBeenCalled()
  })

  it('rate limits a repeating sender and says how long to wait', async () => {
    const ip = '203.0.113.52'
    for (let i = 0; i < 3; i++) expect((await post(VALID, ip)).status).toBe(200)

    const refused = await post(VALID, ip)
    expect(refused.status).toBe(429)
    expect(Number(refused.headers.get('Retry-After'))).toBeGreaterThan(0)
    expect(add).toHaveBeenCalledTimes(3)
  })

  it("does not let one sender consume another sender's budget", async () => {
    const ip = '203.0.113.53'
    for (let i = 0; i < 4; i++) await post(VALID, ip)
    expect((await post(VALID, '203.0.113.54')).status).toBe(200)
  })

  it('still succeeds when the notification email fails', async () => {
    // The testimonial is already saved. A mail problem must not tell someone
    // who just wrote something kind that it was lost.
    notify.mockRejectedValueOnce(new Error('Resend refused'))
    const res = await post(VALID)
    expect(res.status).toBe(200)
  })

  it('reports a failed write rather than claiming success', async () => {
    add.mockRejectedValueOnce(new Error('firestore unavailable'))
    const res = await post(VALID)
    expect(res.status).toBe(500)
    expect(getAdminDb).toHaveBeenCalled()
  })
})
