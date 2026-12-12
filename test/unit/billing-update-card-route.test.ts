/**
 * GET /api/billing/update-card (`billing/card-update-token.ts`): a signed link
 * opens Stripe's page for the customer it names, with no sign-in, and nothing
 * else: the open invoice's page while a renewal is unpaid, otherwise a portal
 * session on the `payment_method_update` flow. A bad link goes to `/billing`.
 */

const invoicesList = jest.fn()
const sessionsCreate = jest.fn()
jest.mock('stripe', () =>
  jest.fn().mockImplementation(() => ({
    invoices: { list: invoicesList },
    billingPortal: { sessions: { create: sessionsCreate } },
  }))
)

let users: Record<string, Record<string, unknown> | undefined> = {}
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: () => ({ doc: (id: string) => ({ get: async () => ({ data: () => users[id] }) }) }) }),
}))
jest.mock('@/lib/stripe-retry', () => ({ retryStripeCall: (fn: () => unknown) => fn() }))
jest.mock('@/lib/stripe-portal-config-ids', () => ({ getPortalConfigId: () => 'bpc_test' }))
const reported: string[] = []
jest.mock('@/lib/server-error-reporting', () => ({
  reportServerError: async (_e: unknown, scope: string) => {
    reported.push(scope)
  },
}))

import { GET } from '@/app/api/billing/update-card/route'
import { mintCardUpdateToken } from '@/lib/billing/card-update-token'
import { __resetRateLimitForTests } from '@/lib/rate-limit'

const inAnHour = () => Math.floor(Date.now() / 1000) + 3600

const open = (token: string | null, ip = '203.0.113.7') => {
  const url = new URL('https://antwork.io/api/billing/update-card')
  if (token !== null) url.searchParams.set('t', token)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return GET({ nextUrl: url, headers: new Headers({ 'x-forwarded-for': ip }) } as any)
}

beforeEach(() => {
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  process.env.STRIPE_SECRET_KEY = 'sk_test_x'
  process.env.APP_URL = 'https://antwork.io'
  delete process.env.ANTWORK_BILLING_OFF
  __resetRateLimitForTests()
  invoicesList.mockReset().mockResolvedValue({ data: [] })
  sessionsCreate.mockReset().mockResolvedValue({ url: 'https://billing.stripe.com/p/session/s1' })
  reported.length = 0
  users = { u1: { stripeCustomerId: 'cus_1' }, u2: { stripeCustomerId: 'cus_2' }, nobody: {} }
})

describe('GET /api/billing/update-card', () => {
  it("opens a payment_method_update portal session for the token's customer", async () => {
    const res = await open(mintCardUpdateToken('u1', inAnHour()))
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('https://billing.stripe.com/p/session/s1')
    expect(invoicesList).toHaveBeenCalledWith({ customer: 'cus_1', status: 'open', limit: 10 })
    expect(sessionsCreate).toHaveBeenCalledTimes(1)
    expect(sessionsCreate).toHaveBeenCalledWith({
      customer: 'cus_1',
      return_url: 'https://antwork.io/billing',
      flow_data: { type: 'payment_method_update' },
      configuration: 'bpc_test',
    })
  })

  it("sends an unpaid renewal to its invoice's page, where the new card pays it", async () => {
    invoicesList.mockResolvedValue({
      data: [
        { id: 'in_0', hosted_invoice_url: null, amount_remaining: 100 },
        { id: 'in_1', hosted_invoice_url: 'https://invoice.stripe.com/i/in_1', amount_remaining: 1900 },
      ],
    })
    const res = await open(mintCardUpdateToken('u1', inAnHour()))
    expect(res.headers.get('location')).toBe('https://invoice.stripe.com/i/in_1')
    expect(sessionsCreate).not.toHaveBeenCalled()
  })

  it.each([
    ['no token', null],
    ['garbage', 'abc.def'],
    ['expired', mintCardUpdateToken('u1', Math.floor(Date.now() / 1000) - 1)],
    ['forged', mintCardUpdateToken('u1', 2_000_000_000, 'not-our-secret')],
  ])('sends %s to the signed-in billing page without calling Stripe', async (_name, token) => {
    const res = await open(token)
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('https://antwork.io/billing')
    expect(invoicesList).not.toHaveBeenCalled()
    expect(sessionsCreate).not.toHaveBeenCalled()
  })

  it('needs a Stripe customer on the user', async () => {
    const res = await open(mintCardUpdateToken('nobody', inAnHour()))
    expect(res.headers.get('location')).toBe('https://antwork.io/billing')
    expect(sessionsCreate).not.toHaveBeenCalled()
  })

  it('reports a Stripe failure and still lands on the billing page', async () => {
    sessionsCreate.mockRejectedValue(new Error('stripe down'))
    const res = await open(mintCardUpdateToken('u1', inAnHour()))
    expect(res.headers.get('location')).toBe('https://antwork.io/billing')
    expect(reported).toEqual(['api.billing.update_card'])
  })

  it('limits one user, and one address', async () => {
    const token = mintCardUpdateToken('u1', inAnHour())
    const statuses: number[] = []
    for (let i = 0; i < 11; i++) statuses.push((await open(token, `198.51.100.${i}`)).status)
    expect(statuses.slice(0, 10).every((s) => s === 303)).toBe(true)
    expect(statuses[10]).toBe(429)

    __resetRateLimitForTests()
    const fromOne: number[] = []
    for (let i = 0; i < 21; i++) fromOne.push((await open('bad.token', '192.0.2.1')).status)
    expect(fromOne[20]).toBe(429)
  })

  it('is not there with billing off', async () => {
    process.env.ANTWORK_BILLING_OFF = 'true'
    const res = await open(mintCardUpdateToken('u1', inAnHour()))
    expect(res.status).toBe(404)
  })
})
