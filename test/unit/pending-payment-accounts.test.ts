import { FieldValue } from 'firebase-admin/firestore';
import { readFileSync } from 'fs'
import { join } from 'path'

/**
 * The pending-payment state machine.
 *
 *   connect (over allowance) -> pending_payment  [tokens held, CANNOT publish]
 *   checkout completed       -> billable
 *   checkout expired         -> abandoned        [tokens discarded]
 *
 * The account document is written immediately rather than parked in
 * `oauth_sessions`, because those carry a 10-minute TTL and a user who goes to
 * find their wallet will blow through it. The Checkout session's own 24h life
 * is the TTL instead.
 */

const PUBLISH = readFileSync(
  join(process.cwd(), 'src/app/api/posts/publish/[platform]/route.ts'),
  'utf8'
)
const WEBHOOK = readFileSync(join(process.cwd(), 'src/lib/webhook-processing.ts'), 'utf8')
const SUBS = readFileSync(
  join(process.cwd(), 'src/lib/billing/account-subscription.ts'),
  'utf8'
)

describe('pending-payment accounts', () => {
  it('cannot publish', () => {
    // THE security property. `isActive` alone is not enough: cron/refresh-tokens
    // sets it back to true after a successful refresh, which would quietly make
    // an unpaid account publishable.
    //
    // Since 2026-10-08 the check is its own branch, ahead of `accountUsable`,
    // so an unpaid account gets an unpaid message rather than "reconnect"; a
    // comped owner (unlimited allowance) is the one exemption.
    expect(PUBLISH).toContain(
      "let unpaid = account?.billingState === 'pending_payment' || account?.billingState === 'abandoned'"
    )
    const branch = PUBLISH.indexOf('if (account && unpaid) {')
    expect(branch).toBeGreaterThan(-1)
    expect(branch).toBeLessThan(PUBLISH.indexOf('const accountUsable'))
    expect(PUBLISH.slice(branch, branch + 1600)).toContain('return NextResponse.json(')
  })

  it('activates on checkout completion, keyed on the flow marker', () => {
    expect(WEBHOOK).toContain('ACCOUNT_BILLING_FLOW')
    expect(WEBHOOK).toContain('activatePendingAccounts')
    // Must not fall through to the plan-upgrade path, which would overwrite a
    // grandfathered `plan` with whatever the usage price resolves to.
    // Anchored on the CHECKOUT SESSION's marker specifically. A bare
    // `flow === ACCOUNT_BILLING_FLOW` also matches the subscription-handler
    // guard added later, which sits earlier in the file.
    const branch = WEBHOOK.slice(
      WEBHOOK.indexOf('checkoutSession.metadata?.flow === ACCOUNT_BILLING_FLOW')
    )
    expect(branch.slice(0, 200)).toContain('return')
  })

  it('resolves quantity by counting Firestore, not by trusting the id list', () => {
    // This is what makes a duplicate webhook delivery safe — there is no
    // event-id ledger in this file.
    const fn = WEBHOOK.slice(
      WEBHOOK.indexOf('async function activatePendingAccounts'),
      WEBHOOK.indexOf('async function handleCheckoutExpired')
    )
    expect(fn).toContain('syncAccountQuantity(userId)')
    expect(fn).not.toContain('pending_account_ids')
  })

  it('discards tokens when a checkout expires', () => {
    // The transition moved into `account-billing.ts` when the nightly sweep in
    // `cron/billing-reconcile` became its second trigger — one module names the
    // states, so the assertion follows it there rather than pinning a literal
    // to one of the two call sites.
    const fn = WEBHOOK.slice(WEBHOOK.indexOf('async function handleCheckoutExpired'))
    expect(fn).toContain('abandonedAccountFields()')

    const helper = readFileSync(
      join(process.cwd(), 'src/lib/socials/account-billing.ts'),
      'utf8'
    ).slice(0)
    const transition = helper.slice(helper.indexOf('export function abandonedAccountFields'))
    expect(transition).toContain("billingState: 'abandoned' as const")
    for (const field of ['accessToken', 'refreshToken', 'mainAccessToken']) {
      expect(transition).toContain(`${field}: FieldValue.delete()`)
    }
  })

  it('only expires the session the account was actually waiting on', () => {
    const fn = WEBHOOK.slice(WEBHOOK.indexOf('async function handleCheckoutExpired'))
    expect(fn).toContain('pendingCheckoutSessionId !== checkoutSession.id')
  })

  it('stores the usage subscription separately from the plan subscription', () => {
    // A grandfathered user can hold both; one must not clobber the other.
    expect(WEBHOOK).toContain('accountSubscriptionId')
    expect(SUBS).toContain('accountSubscriptionId')
  })

  it('carries firebase_uid on both the session and the subscription', () => {
    // Every webhook handler resolves the user from customer metadata and
    // silently no-ops without it.
    const fn = SUBS.slice(SUBS.indexOf('createAccountCheckoutSession'))
    expect(fn).toMatch(/metadata:\s*\{[\s\S]*?firebase_uid/)
    expect(fn).toMatch(/subscription_data:\s*\{[\s\S]*?firebase_uid/)
  })

  it('uses subscription mode, which is what makes later charges off-session', () => {
    const fn = SUBS.slice(SUBS.indexOf('createAccountCheckoutSession'))
    expect(fn).toContain("mode: 'subscription'")
    // Not a SetupIntent: Checkout attaches the payment method as the
    // subscription default with a merchant-initiated mandate.
    expect(fn).not.toContain('setup_intent')
  })
})
