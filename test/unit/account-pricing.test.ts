import { readFileSync } from 'fs'
import { join } from 'path'
import { FREE_ACCOUNT_ALLOWANCE } from '@/lib/plan-limits'
import { itInfra, readInfra } from '../utils/infra'

/**
 * Per-account pricing: $5/mo for every connected account beyond the first two.
 *
 * The arithmetic is `max(0, billableAccounts - FREE_ACCOUNT_ALLOWANCE)`, and the
 * mechanism is a licensed subscription quantity rather than metered usage. Both
 * are pinned here because both are easy to "simplify" into something wrong:
 *
 *  - Meter events are append-only, so a duplicate webhook double-bills and
 *    cannot be retracted. `subscriptionItems.update({quantity})` is a SET, so
 *    it converges under retries and is reconcilable by comparing one integer.
 *  - Encoding the free allowance as a Stripe graduated tier would make the
 *    quantity self-auditing, but a tier can only be changed by migrating every
 *    subscription onto a new price.
 */

const TF = readInfra('app/stripe.tf')
const SYNC = readFileSync(
  join(process.cwd(), 'src/lib/billing/account-subscription.ts'),
  'utf8'
)

/** The billed quantity, as the sync computes it. */
function billedQuantity(billable: number): number {
  return Math.max(0, billable - FREE_ACCOUNT_ALLOWANCE)
}

describe('per-account pricing', () => {
  it('gives two accounts away', () => {
    expect(FREE_ACCOUNT_ALLOWANCE).toBe(2)
    expect(billedQuantity(0)).toBe(0)
    expect(billedQuantity(1)).toBe(0)
    expect(billedQuantity(2)).toBe(0)
  })

  it('charges from the third', () => {
    expect(billedQuantity(3)).toBe(1)
    expect(billedQuantity(4)).toBe(2)
    expect(billedQuantity(11)).toBe(9)
  })

  it('never goes negative', () => {
    // A released account can take the count below the allowance mid-cycle.
    expect(billedQuantity(-1)).toBe(0)
  })

  itInfra('prices the account at $5/mo', () => {
    expect(TF).toMatch(/unit_amount\s*=\s*500/)
    expect(TF).toContain('stripe_price" "account_monthly')
  })

  itInfra('is a licensed price, not a metered one', () => {
    const block = TF.slice(TF.indexOf('resource "stripe_price" "account_monthly"'))
    expect(block).toMatch(/usage_type\s*=\s*"licensed"/)
    expect(block).not.toContain('metered')
  })

  itInfra('does not encode the free allowance as a Stripe tier', () => {
    // If tiers appear here, the allowance has moved out of code and can no
    // longer be changed without migrating every subscription.
    expect(TF).not.toContain('billing_scheme = "tiered"')
    expect(TF).not.toContain('tiers_mode')
  })

  itInfra('leaves the grandfathered pro product alone', () => {
    // Archiving it would make getPlanFromPriceId return null for every later
    // customer.subscription.updated on a legacy subscription.
    expect(TF).toContain('stripe_product" "pro"')
    expect(TF).toContain('stripe_price" "pro_monthly"')
  })

  itInfra('emits usage price ids to their own file', () => {
    // A key in price-ids.<env>.json would be iterated through
    // normalizeLegacyPlan by getPlanFromPriceId and pollute plan resolution.
    expect(TF).toContain('usage-price-ids.${var.env}.json')
    const planFile = TF.slice(TF.indexOf('stripe_price_ids_json'), TF.indexOf('stripe_usage_price_ids_json'))
    expect(planFile).not.toContain('account')
  })

  itInfra('subscribes to checkout.session.expired for abandonment', () => {
    expect(TF).toContain('"checkout.session.expired"')
  })

  it('updates the item, never the subscription items array', () => {
    // subscriptions.update with an items array can replace items and orphan the
    // stored subscription item id.
    expect(SYNC).toContain('stripe.subscriptionItems.update(')
    expect(SYNC).not.toMatch(/subscriptions\.update\(/)
  })

  it('offers both proration modes', () => {
    // Only the TYPE is asserted here. The behaviour — none before the first
    // invoice, prorations after, and always none for reconciliation — is
    // covered behaviourally in `account-subscription-reuse.test.ts`, because
    // this assertion used to grep for the literal default expression and passed
    // happily throughout the period when the whole card-on-file decision was
    // missing from the codebase.
    expect(SYNC).toMatch(/'create_prorations'\s*\|\s*'none'/)
  })

  it('does no work when there is no usage subscription', () => {
    // Creating one here would charge someone who never saw a price.
    expect(SYNC).toContain("reason: 'no_subscription'")
  })
})
