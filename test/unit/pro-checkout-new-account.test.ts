/**
 * An account seconds old can buy a plan (#3097).
 *
 * On 2026-11-19 someone opened a "Start Pro" link, signed up, and one second
 * later `POST /api/billing/pro/checkout` answered 409 `pro_not_available`.
 * Their `users/{uid}` document was written three seconds after that. A missing
 * document has no `createTime`, the billing model read it as `legacy`, and the
 * route refuses anything that is not `plans`. They did not try again.
 *
 * A signed-in user with no document is a brand-new account, born no earlier
 * than now.
 */
const userSnapshot = jest.fn()
const createProCheckoutSession = jest.fn()
const verifyAuthOrRespond = jest.fn()

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({ doc: () => ({ get: async () => userSnapshot() }) }),
  }),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn() }))
jest.mock('@/lib/api-auth', () => ({
  verifyAuthOrRespond: (...a: unknown[]) => verifyAuthOrRespond(...(a as [])),
}))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })),
}))
jest.mock('@/lib/billing/pro-subscription', () => ({
  AlreadyOnProError: class AlreadyOnProError extends Error {},
  CompedPlanError: class CompedPlanError extends Error {},
  createProCheckoutSession: (...a: unknown[]) => createProCheckoutSession(...(a as [])),
}))
jest.mock('@/lib/billing/plans-price-ids', () => ({
  arePlansPricesConfigured: () => true,
  isPlanPriceConfigured: () => true,
}))

import { getBillingModel, resolveBillingModel, userDocBirthMs } from '@/lib/billing/billing-model'
import { POST } from '@/app/api/billing/pro/checkout/route'

const LAUNCH = '2026-10-29T00:00:00Z'
const missing = { exists: false, createTime: undefined, data: () => undefined }
const born = (iso: string, data: Record<string, unknown> = {}) => ({
  exists: true,
  createTime: { toMillis: () => Date.parse(iso) },
  data: () => data,
})

const ENV = process.env.PLANS_LAUNCHED_AT
beforeEach(() => {
  jest.clearAllMocks()
  process.env.PLANS_LAUNCHED_AT = LAUNCH
  verifyAuthOrRespond.mockResolvedValue({ userId: 'new-uid', decodedToken: { uid: 'new-uid', email: 'new@example.com' } })
  createProCheckoutSession.mockResolvedValue({ url: 'https://checkout.stripe.test/c/1', sessionId: 'cs_1' })
})
afterAll(() => {
  if (ENV === undefined) delete process.env.PLANS_LAUNCHED_AT
  else process.env.PLANS_LAUNCHED_AT = ENV
})

describe('userDocBirthMs', () => {
  it('dates a document that does not exist yet as born now', () => {
    expect(userDocBirthMs(missing, 1_800_000_000_000)).toBe(1_800_000_000_000)
  })

  it('keeps the server createTime for a document that exists', () => {
    expect(userDocBirthMs(born('2026-09-01T00:00:00Z'), 1_800_000_000_000)).toBe(Date.parse('2026-09-01T00:00:00Z'))
    // Existing, with no createTime to read: unknown, as before.
    expect(userDocBirthMs({ exists: true, createTime: null })).toBeNull()
  })
})

describe('getBillingModel', () => {
  it('puts an account with no document yet on plans, once plans have launched', async () => {
    userSnapshot.mockResolvedValue(missing)
    expect(await getBillingModel('new-uid')).toBe('plans')
  })

  it('does not put it on plans where plans have not launched', async () => {
    delete process.env.PLANS_LAUNCHED_AT
    userSnapshot.mockResolvedValue(missing)
    expect(await getBillingModel('new-uid')).toBe('usage')
  })

  it('leaves every existing account where it was', async () => {
    userSnapshot.mockResolvedValue(born('2026-08-01T00:00:00Z', {}))
    expect(await getBillingModel('old')).toBe('legacy')
    userSnapshot.mockResolvedValue(born('2026-09-15T00:00:00Z', { billingModel: 'usage' }))
    expect(await getBillingModel('usage')).toBe('usage')
    userSnapshot.mockResolvedValue(born('2026-11-10T00:00:00Z', {}))
    expect(await getBillingModel('plans')).toBe('plans')
  })

  it('still reads absence with no birth date as legacy, for the documents that predate the field', () => {
    expect(resolveBillingModel(undefined, null)).toBe('legacy')
  })
})

describe('POST /api/billing/pro/checkout, for an account whose document is not written yet', () => {
  const checkout = (body: unknown) =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    POST({ json: async () => body, headers: new Headers() } as any)

  it('opens Stripe Checkout, with the email on the sign-in token', async () => {
    userSnapshot.mockResolvedValue(missing)
    const res = await checkout({ plan: 'pro', interval: 'month', returnPath: '/billing' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ url: 'https://checkout.stripe.test/c/1' })
    expect(createProCheckoutSession).toHaveBeenCalledWith({
      userId: 'new-uid',
      userEmail: 'new@example.com',
      plan: 'builder',
      interval: 'month',
      returnPath: '/billing',
      promoCode: undefined,
      // No load-balancer country here: shown in USD (#3411).
      currency: 'usd',
    })
  })

  it('prefers the email the account stores once it has one', async () => {
    userSnapshot.mockResolvedValue(born('2026-11-19T13:15:47Z', { email: 'stored@example.com' }))
    await checkout({ plan: 'business', interval: 'year' })
    expect(createProCheckoutSession).toHaveBeenCalledWith(
      expect.objectContaining({ userEmail: 'stored@example.com', plan: 'business', interval: 'year' })
    )
  })

  it('still refuses an account that is on another pricing model', async () => {
    userSnapshot.mockResolvedValue(born('2026-09-15T00:00:00Z', { billingModel: 'usage', email: 'a@example.com' }))
    const res = await checkout({ plan: 'pro', interval: 'month' })
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('pro_not_available')
    expect(createProCheckoutSession).not.toHaveBeenCalled()
  })

  it('still asks for an email when neither the account nor the token has one', async () => {
    verifyAuthOrRespond.mockResolvedValue({ userId: 'new-uid', decodedToken: { uid: 'new-uid' } })
    userSnapshot.mockResolvedValue(missing)
    const res = await checkout({ plan: 'pro', interval: 'month' })
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('pro_no_email')
  })
})
