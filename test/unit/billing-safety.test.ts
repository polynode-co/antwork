import { readFileSync } from 'fs'
import { join } from 'path'

/**
 * Two latent hazards in the billing path, pinned so they cannot return.
 *
 * Both are harmless-ish while `plan` only gates feature limits. Both become
 * money once `plan` drives what a customer is charged, which is why they are
 * fixed before the pay-per-account work rather than during it.
 *
 *  - `handleSubscriptionDeleted` used to call `downgradeToFreePlan` from the
 *    `catch` around its "does this customer have another active subscription?"
 *    read. A transient Stripe error therefore demoted a paying customer. The
 *    old comment described the hazard instead of fixing it.
 *
 *    Throwing instead is safe: `customer.subscription.deleted` is in
 *    CRITICAL_WEBHOOK_EVENTS, so the route answers 500 and Stripe retries with
 *    backoff for up to three days.
 *
 *  - `clearSubscriptionData` set `plan: 'pro'` — "Reset to paid tier" — on
 *    `customer.deleted`, the exact opposite of `downgradeToFreePlan`, which
 *    every other cancellation path uses.
 */

const WEBHOOK = readFileSync(
  join(process.cwd(), 'src/lib/webhook-processing.ts'),
  'utf8'
)
const SUBSCRIPTION_SERVICE = readFileSync(
  join(process.cwd(), 'src/services/subscription-service.ts'),
  'utf8'
)
const STRIPE_CONFIG = readFileSync(join(process.cwd(), 'src/lib/stripe-config.ts'), 'utf8')

/** The `catch` guarding the "other active subscriptions" lookup. */
function otherSubscriptionsCatch(): string {
  const anchor = WEBHOOK.indexOf("'stripe.check_other_subscriptions'")
  expect(anchor).toBeGreaterThan(-1)
  const start = WEBHOOK.lastIndexOf('} catch', anchor)
  expect(start).toBeGreaterThan(-1)
  // Far enough past the anchor to include the whole handler branch.
  return WEBHOOK.slice(start, anchor + 400)
}

describe('billing safety invariants', () => {
  it('never downgrades from the failure branch of the subscription lookup', () => {
    const block = otherSubscriptionsCatch()
    expect(block).not.toContain('downgradeToFreePlan')
  })

  it('rethrows instead, so Stripe retries the critical event', () => {
    expect(otherSubscriptionsCatch()).toContain('throw checkError')
    // The retry only happens because this event is classified critical.
    expect(STRIPE_CONFIG).toContain('customer.subscription.deleted')
  })

  it('clears a deleted customer to the free plan, not a paid one', () => {
    const start = SUBSCRIPTION_SERVICE.indexOf('static async clearSubscriptionData')
    expect(start).toBeGreaterThan(-1)
    const block = SUBSCRIPTION_SERVICE.slice(start, start + 1200)
    expect(block).toContain("subscriptionStatus: 'canceled'")
    expect(block).toContain("plan: 'free'")
    expect(block).not.toMatch(/plan:\s*'pro'/)
  })

  it('carries no dead metered-billing code', () => {
    // These targeted the pre-Meters usage-records API via a cast, had zero call
    // sites, and would be the wrong mechanism for per-account billing anyway —
    // that is a quantity on a subscription item, not a usage event.
    for (const dead of [
      'hasMeteredPriceItem',
      'addMeteredPriceItem',
      'recordUsageToStripe',
      'getCurrentUsagePeriod',
    ]) {
      expect(SUBSCRIPTION_SERVICE).not.toContain(dead)
    }
    expect(SUBSCRIPTION_SERVICE).not.toContain('usageRecords')
  })
})
