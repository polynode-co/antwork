/**
 * The guards in front of the contact endpoint.
 *
 * This route is a way for anyone on the internet to put text in the founder's
 * inbox, so the checks that stand in front of the send are the thing worth
 * pinning. The send itself is mocked — what matters is exactly which requests
 * reach it.
 *
 * Context: until this route existed the form did not submit anywhere. It
 * awaited a fake delay, logged the payload, and showed a success toast, so
 * every message a visitor sent was dropped while they were told it arrived.
 */

import { POST } from '@/app/api/contact/route'
import { EmailService } from '@/services/email-service'
import { __resetRateLimitForTests } from '@/lib/rate-limit'
import { CONTACT_LIMITS } from '@/lib/contact-limits'

jest.mock('@/services/email-service', () => ({
  EmailService: { sendContactMessage: jest.fn() },
}))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (_e: unknown, _s: string, o: { body?: unknown } = {}) =>
    new Response(JSON.stringify(o.body ?? {}), { status: 500 })
  ),
}))

const send = EmailService.sendContactMessage as jest.Mock

const VALID = {
  name: 'Marta Ruiz',
  email: 'marta@estudio.example',
  subject: 'A question about pricing',
  message: 'I run a small studio and I want to know how per-account billing works.',
  type: 'general',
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

describe('POST /api/contact', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    __resetRateLimitForTests()
  })

  it('sends a valid message', async () => {
    const res = await post(VALID)
    expect(res.status).toBe(200)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Marta Ruiz', email: 'marta@estudio.example', type: 'general' })
    )
  })

  it('swallows a filled honeypot without sending', async () => {
    const res = await post({ ...VALID, company: 'Acme' })
    // 200, not 400: a bot that learns which shape gets rejected can adapt, and
    // there is no human on the other end to inform.
    expect(res.status).toBe(200)
    expect(send).not.toHaveBeenCalled()
  })

  it('swallows a submit that arrived too fast to have been typed', async () => {
    const res = await post({ ...VALID, elapsedMs: 200 })
    expect(res.status).toBe(200)
    expect(send).not.toHaveBeenCalled()
  })

  it('rejects a direct POST that omits the fill time entirely', async () => {
    const { elapsedMs: _drop, ...noTiming } = VALID
    await post(noTiming)
    expect(send).not.toHaveBeenCalled()
  })

  // The `field` matters as much as the 400. A generic "Failed to send message,
  // please try again" invites a retry of input that fails identically — which
  // is how a 10-character minimum reads to a visitor as a broken form.
  it.each([
    ['a missing name', { name: '' }, 'name'],
    ['a name past the limit', { name: 'x'.repeat(101) }, 'name'],
    ['an address that is not one', { email: 'not-an-address' }, 'email'],
    ['an address with no dot in the domain', { email: 'someone@localhost' }, 'email'],
    ['a missing subject', { subject: '' }, 'subject'],
    ['a message too short to be one', { message: 'hi' }, 'message'],
    ['a message past the limit', { message: 'x'.repeat(5001) }, 'message'],
    ['a topic outside the offered set', { type: 'urgent-crypto-offer' }, 'type'],
  ])('refuses %s and names the field', async (_label, patch, field) => {
    const res = await post({ ...VALID, ...patch })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'invalid_fields', field })
    expect(send).not.toHaveBeenCalled()
  })

  it('accepts a message of exactly the minimum length', async () => {
    // The boundary the reported bug sat one side of.
    const res = await post({ ...VALID, message: 'x'.repeat(CONTACT_LIMITS.message.min) })
    expect(res.status).toBe(200)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('refuses a message one character short of the minimum', async () => {
    const res = await post({ ...VALID, message: 'x'.repeat(CONTACT_LIMITS.message.min - 1) })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ field: 'message' })
  })

  it('accepts an address with a plus tag and a long TLD', async () => {
    // The shape check must not turn away real people with unusual addresses.
    const res = await post({ ...VALID, email: 'marta+antwork@studio.example' })
    expect(res.status).toBe(200)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('refuses a body it cannot parse', async () => {
    const res = await POST({
      json: async () => { throw new SyntaxError('bad json') },
      headers: new Headers(),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any)
    expect(res.status).toBe(400)
    expect(send).not.toHaveBeenCalled()
  })

  it('rate limits a repeating sender and says how long to wait', async () => {
    const ip = '203.0.113.42'
    for (let i = 0; i < 3; i++) expect((await post(VALID, ip)).status).toBe(200)

    const refused = await post(VALID, ip)
    expect(refused.status).toBe(429)
    expect(Number(refused.headers.get('Retry-After'))).toBeGreaterThan(0)
    expect(send).toHaveBeenCalledTimes(3)
  })

  it("does not let one sender consume another sender's budget", async () => {
    const ip = '203.0.113.43'
    for (let i = 0; i < 4; i++) await post(VALID, ip)
    expect((await post(VALID, '203.0.113.44')).status).toBe(200)
  })

  it('reports a refused send as a failure rather than claiming success', async () => {
    // The whole point of the change: a message that did not arrive must not be
    // answered with a success toast.
    send.mockRejectedValueOnce(new Error('Resend refused the contact message'))
    const res = await post(VALID)
    expect(res.status).toBe(500)
  })
})
