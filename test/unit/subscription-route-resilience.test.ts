import { readFileSync } from 'fs'
import { join } from 'path'

/**
 * `/api/user/subscription` must not 500.
 *
 * `SubscriptionProvider.fetchSubscription` throws on ANY non-OK response, and
 * it wraps the authenticated app shell — so a 500 here does not degrade one
 * feature, it puts an error overlay in front of the whole product.
 *
 * Every read in that route is therefore written to swallow its own failure and
 * return something usable. `getBillingModel` was added later and was the one
 * that did not, which made a transient Firestore error fatal where it had
 * previously been invisible.
 */
const ROUTE = readFileSync(
  join(process.cwd(), 'src/app/api/user/subscription/route.ts'),
  'utf8'
)
const MODEL = readFileSync(
  join(process.cwd(), 'src/lib/billing/billing-model.ts'),
  'utf8'
)
const CONTEXT = readFileSync(
  join(process.cwd(), 'src/contexts/subscription-context.tsx'),
  'utf8'
)

describe('subscription route resilience', () => {
  it('is fronted by a client that throws on any non-OK response', () => {
    // The premise. If this stops being true the rule below can relax.
    expect(CONTEXT).toContain('Failed to fetch subscription data')
  })

  it('reads the billing model without being able to throw', () => {
    const fn = MODEL.slice(MODEL.indexOf('export async function getBillingModel'))
    expect(fn).toContain('try {')
    expect(fn).toContain('catch')
    // Degrades to the safe answer rather than propagating.
    expect(fn).toMatch(/return 'legacy'/)
  })

  it('degrades to legacy, which refuses rather than charges', () => {
    // The direction matters: `usage` would open a checkout for someone whose
    // billing model could not be confirmed.
    const fn = MODEL.slice(MODEL.indexOf('export async function getBillingModel'))
    const catchBlock = fn.slice(fn.indexOf('catch'))
    expect(catchBlock).toContain("return 'legacy'")
    expect(catchBlock).not.toContain("return 'usage'")
  })

  it('still reports the failure rather than hiding it', () => {
    expect(MODEL).toContain('billing.get_billing_model')
  })

  it('reads the card-on-file flag without being able to throw either', () => {
    const fn = ROUTE.slice(ROUTE.indexOf('async function hasAccountSubscription'))
    expect(fn).toContain('try {')
    expect(fn).toContain('catch')
    // False, not true: false mislabels a button, true promises no payment step
    // and then opens Stripe.
    expect(fn.slice(fn.indexOf('catch'))).toContain('return false')
    expect(fn).toContain('billing.has_account_subscription')
  })

  it('every await in the route is a call that handles its own errors', () => {
    // Catches a future addition made the same way this one was.
    const body = ROUTE.slice(ROUTE.indexOf('export async function GET'))
    const awaits = body.match(/await [A-Za-z][\w.]*\(/g) ?? []
    const allowed = [
      'await verifyAuthOrRespond(',
      'await SubscriptionService.',
      'await getBillingModel(',
      // Same contract as `getBillingModel`: try/catch, reports, and returns the
      // DEFAULT allowance rather than unlimited.
      'await getAccountAllowance(',
      'await hasAccountSubscription(',
      // Free/Pro plans summary: try/catch, reports, returns null.
      'await getPlansSummary(',
    ]
    for (const call of awaits) {
      expect(
        `${call} :: ${allowed.some((a) => call.startsWith(a.slice(0, a.length - 1)))}`
      ).toBe(`${call} :: true`)
    }
  })
})
