/**
 * The per-account billing funnel is wired everywhere it can fire.
 *
 * The bug class here is ABSENCE, which no behavioural test catches: a path that
 * emits nothing passes every assertion about the paths that do. That is exactly
 * how the flow got into its previous state — `billing-analytics.ts` was correct,
 * well tested, and reachable from none of the live billing paths.
 *
 * Source-text on purpose, following `social-connect-coverage.test.ts`. Two of
 * these check ORDER rather than presence, because the original defect was an
 * emit that sat after the `throw` that skipped it.
 *
 * The stronger half of this guarantee is not here at all: `platform` and
 * `trigger` are REQUIRED on `createAccountCheckoutSession` and
 * `resolveSelectionBilling`, so a new caller cannot compile without answering
 * the question. These tests cover what the type system cannot see.
 */

import fs from 'fs'
import path from 'path'

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8')

const QUOTA = read('src/lib/quota-helpers.ts')
const CHECKOUT = read('src/lib/billing/account-subscription.ts')
const PROVISION = read('src/lib/socials/provision-over-allowance.ts')
const WEBHOOK = read('src/lib/webhook-processing.ts')
const RECONCILE = read('src/app/api/cron/billing-reconcile/route.ts')
const SOCIALS_TAB = read('src/components/workspace/socials-tab.tsx')
const DISCONNECT = read('src/app/api/socials/[accountId]/disconnect/route.ts')
const SIGNUP = read('src/lib/signup-event.ts')
const CONNECT = read('src/lib/social-connect-analytics.ts')

describe('paywall is recorded before the throw that leaves the function', () => {
  it('emits account_paywall_reached ahead of AccountPaymentRequiredError', () => {
    // THE ORDERING BUG. `checkSocialAccountLimit` recorded the ceiling refusal
    // and the legacy refusal, but the usage branch threw first and recorded
    // nothing — so the one decision point that leads to revenue was the only
    // one that was silent.
    const emit = QUOTA.indexOf('captureAccountPaywallReached({')
    const throwSite = QUOTA.indexOf('throw new AccountPaymentRequiredError')

    expect(emit).toBeGreaterThan(-1)
    expect(throwSite).toBeGreaterThan(-1)
    expect(emit).toBeLessThan(throwSite)
  })

  it('does not fold the paywall into quota_limit_reached', () => {
    // They mean opposite things. `quota_limit_reached` is documented as
    // tracking refusals; crossing the account allowance is a purchase, and
    // folding them would swamp the refusal metric with purchase intent and no schema change would show it.
    const paywallCall = QUOTA.slice(
      QUOTA.indexOf('captureAccountPaywallReached({'),
      QUOTA.indexOf('throw new AccountPaymentRequiredError')
    )
    expect(paywallCall).not.toContain('recordQuotaOutcome')
  })

  it('is not recorded by the pre-OAuth check, which the callback repeats', () => {
    // `connect-limit-precheck.ts` asks the same question before the provider;
    // the callback asks it again with the account in hand and records it then.
    expect(QUOTA).toMatch(/if \(!options\.preflight\) \{\s*await captureAccountPaywallReached\(\{/)
  })

  it('takes the platform, so the breakdown that matters exists', () => {
    expect(QUOTA).toMatch(/checkSocialAccountLimit\([\s\S]{0,400}?platform\?: string/)
  })
})

describe('every checkout goes through one instrumented choke point', () => {
  it('emits from createAccountCheckoutSession itself', () => {
    expect(CHECKOUT).toContain('captureAccountCheckoutStarted({')
  })

  it('emits only after Stripe returned a usable session', () => {
    // A session that never got a url is not a funnel entry — the function
    // throws and the user sees an error. Counting it would invent starts.
    const guard = CHECKOUT.indexOf('if (!session.url)')
    const emit = CHECKOUT.indexOf('captureAccountCheckoutStarted({')
    expect(guard).toBeGreaterThan(-1)
    expect(guard).toBeLessThan(emit)
  })

  it('emits after the duplicate-subscription guard, never before it', () => {
    // The money guard refuses rather than opening a second subscription. A
    // refusal is not a start.
    const guard = CHECKOUT.indexOf('DuplicateAccountSubscriptionError')
    const emit = CHECKOUT.indexOf('captureAccountCheckoutStarted({')
    expect(guard).toBeLessThan(emit)
  })

  it('is the only place a per-account checkout session is created', () => {
    // If a second creation site ever appears, the choke point stops being one
    // and every assertion above becomes partial. `pro-subscription.ts` opens
    // the Free/Pro plans' Pro checkout, a different product with its own
    // funnel event (`pro_checkout_started`), never a per-account one.
    const files = fs
      .readdirSync(path.join(process.cwd(), 'src/lib/billing'))
      .filter((f) => f.endsWith('.ts'))
    const creators = files.filter((f) =>
      read(`src/lib/billing/${f}`).includes('checkout.sessions.create')
    )
    // `x-credits.ts` sells X post and link credit packs, a one-off payment with its
    // own events (`x_link_credits_checkout_started`), never a per-account one.
    expect(creators).toEqual(['account-subscription.ts', 'pro-subscription.ts', 'x-credits.ts'])
    expect(read('src/lib/billing/pro-subscription.ts')).not.toContain('getAccountPriceId')
  })
})

describe('every caller declares which user action it is', () => {
  /**
   * The "ninth platform someone adds next year" guard, transplanted from
   * `social-connect-coverage.test.ts`. A hardcoded list fails when the set of
   * callers changes, which is the point: the new one has to be looked at.
   */
  const EXPECTED_CALLERS = [
    'src/app/api/socials/[accountId]/resume-checkout/route.ts',
    'src/app/api/socials/facebook/callback/route.ts',
    'src/app/api/socials/facebook/select/route.ts',
    'src/app/api/socials/google_business/select/route.ts',
    'src/app/api/socials/linkedin/select/route.ts',
    'src/app/api/socials/youtube/select/route.ts',
  ]

  const walk = (dir: string): string[] =>
    fs.readdirSync(path.join(process.cwd(), dir), { withFileTypes: true }).flatMap((e) => {
      const rel = `${dir}/${e.name}`
      return e.isDirectory() ? walk(rel) : rel.endsWith('.ts') ? [rel] : []
    })

  const callers = walk('src/app/api/socials').filter((f) =>
    read(f).includes('resolveSelectionBilling({')
  )

  it('finds exactly the callers this test knows about', () => {
    expect(callers.sort()).toEqual([...EXPECTED_CALLERS].sort())
  })

  it.each(EXPECTED_CALLERS.filter((f) => !f.includes('resume-checkout')))(
    '%s passes a trigger',
    (file) => {
      const call = read(file).slice(read(file).indexOf('resolveSelectionBilling({'))
      expect(call.slice(0, call.indexOf('})'))).toMatch(/trigger: '(account_select|resume_banner)'/)
    }
  )

  it('resume-checkout takes its trigger from the dialog, defaulting to the banner', () => {
    // The banner sends no body; PaywallDialog sends paywall_prompt (pay) or
    // paywall_swap (swap). Nothing else may reach the funnel.
    const route = read('src/app/api/socials/[accountId]/resume-checkout/route.ts')
    expect(route).toContain("body?.trigger === 'paywall_prompt' || body?.trigger === 'paywall_swap'")
    expect(route).toContain(": 'resume_banner'")
  })

  it('the OAuth callback path no longer opens a checkout; the dialog does', () => {
    const fn = PROVISION.slice(PROVISION.indexOf('export async function provisionPaidAccount'))
    expect(fn.slice(0, fn.indexOf('export async function gateReconnect'))).not.toContain(
      'createAccountCheckoutSession('
    )
    const tab = read('src/components/workspace/socials-tab.tsx')
    expect(tab).toContain("resumeCheckout(paywall.id, 'paywall_prompt')")
    expect(tab).toContain("JSON.stringify({ trigger: 'paywall_swap' })")
  })
})

describe('activation is emitted on every path that makes an account billable', () => {
  it('the webhook emits after the writes and after the quantity sync', () => {
    // Ordering matters for the number, not just for presence: emitting before
    // the sync would report a seat count the invoice then disagrees with.
    const sync = WEBHOOK.indexOf('await syncAccountQuantity(userId)')
    const emit = WEBHOOK.indexOf('captureAccountBillingActivated({')
    expect(sync).toBeGreaterThan(-1)
    expect(emit).toBeGreaterThan(sync)
  })

  it('reads the prior subscription id BEFORE the write that sets it', () => {
    // `is_first_payment` is the difference between "became a customer" and
    // "added a seat". The write below is the first thing to set the field, so
    // reading it afterwards would make every activation look like a first
    // payment — the most misleading thing this event could do.
    const read_ = WEBHOOK.indexOf('const hadSubscriptionBefore')
    const write = WEBHOOK.indexOf('accountSubscriptionId: subscriptionId')
    expect(read_).toBeGreaterThan(-1)
    expect(read_).toBeLessThan(write)
  })

  it('every silent-purchase path emits', () => {
    // The paths that make accounts live without a checkout: card on file
    // (twice, one per sync outcome) and an allowance that already covers them,
    // which is the comp. Each returns exactly what a free-tier connect
    // returns, so absence here is invisible in every other signal we have.
    const emits = PROVISION.split('captureAccountBillingActivated(').length - 1
    expect(emits).toBe(3)
  })

  it('only the nothing-to-bill path says no one paid', () => {
    // A comp or a paywall swap activates accounts without touching Stripe; the
    // card-on-file paths and the checkout webhook charge.
    expect(PROVISION.match(/isPayment: (true|false)/g)).toEqual(['isPayment: true', 'isPayment: false', 'isPayment: true'])
    const free = PROVISION.indexOf('billableQuantity(billable + pending, allowance) === 0')
    expect(PROVISION.indexOf('isPayment: false')).toBeGreaterThan(free)
    expect(PROVISION.indexOf('isPayment: false')).toBeLessThan(PROVISION.indexOf('getLiveAccountSubscription(input.userId)', free))
    expect(WEBHOOK).toContain('isPayment: true')
  })

  it('the selection path still emits when the quantity sync throws', () => {
    // The accounts ARE billable — the write happened — and the reconciler will
    // charge for them tonight. Dropping the event would lose the purchase
    // rather than lose one property of it.
    // Anchored FORWARD from the marker. The comped path above also ends in
    // `outcome: 'activated'`, so a plain `indexOf` for the return finds that
    // one and slices an empty range that passes nothing.
    const start = PROVISION.indexOf("'billing.quantity_sync_on_selection'")
    const branch = PROVISION.slice(
      start,
      PROVISION.indexOf("return { outcome: 'activated', quantity: null }", start)
    )
    expect(start).toBeGreaterThan(-1)
    expect(branch).toContain('activated(undefined)')
  })
})

/**
 * Abandonment has three paths and they are not redundant.
 *
 * `returned` is fast but lossy (ad blockers, closed tabs). `expired` is
 * reliable but a day late. `swept` only runs when the webhook never arrived, so
 * a rising `swept` share reads as a delivery problem rather than as more users
 * changing their minds. Losing any one of them silently narrows the funnel
 * without narrowing the number.
 */
describe('abandonment is captured on all three paths', () => {
  it('the expiry webhook emits', () => {
    const handler = WEBHOOK.slice(WEBHOOK.indexOf('async function handleCheckoutExpired'))
    expect(handler).toContain("reason: 'expired'")
  })

  it('the nightly sweep emits, grouped per owner rather than per document', () => {
    // This job sweeps every user at once. One event per document would report
    // a single person's abandonment as several, and the funnel counts people.
    expect(RECONCILE).toContain("reason: 'swept'")
    expect(RECONCILE).toContain('byOwner')
    const emit = RECONCILE.indexOf('captureAccountCheckoutAbandoned({')
    const loop = RECONCILE.indexOf('for (const [ownerId, entry] of byOwner)')
    expect(loop).toBeGreaterThan(-1)
    expect(emit).toBeGreaterThan(loop)
  })

  it('the browser emits on the cancel return', () => {
    const branch = SOCIALS_TAB.slice(SOCIALS_TAB.indexOf("case 'account_billing_cancelled'"))
    expect(branch.slice(0, branch.indexOf('break;'))).toContain(
      'EVENTS.ACCOUNT_CHECKOUT_ABANDONED'
    )
  })

  it('every billing return code reaches a case of its own', () => {
    // All four used to fall through to a generic toast, which told a user who
    // had just paid that their "social account connected" and a user who had
    // just declined that something broke.
    for (const code of [
      'account_billing_started',
      'account_billing_cancelled',
      'account_billing_unavailable',
      'account_added_to_subscription',
    ]) {
      expect(SOCIALS_TAB).toContain(`case '${code}':`)
    }
  })

  it('the paid return leg does NOT emit its own activation event', () => {
    // The webhook owns activation and does not need this page to load. A
    // browser copy would double-count every payment.
    const branch = SOCIALS_TAB.slice(SOCIALS_TAB.indexOf("case 'account_billing_started'"))
    expect(branch.slice(0, branch.indexOf('break;'))).not.toContain('trackEvent')
  })
})

describe('churn is captured for the per-account model', () => {
  it('disconnect emits, after the write and the sync', () => {
    // Ordering again: the seat count has to be the one after the release, or
    // the event describes the world as it was a moment before the churn.
    const sync = DISCONNECT.indexOf('await syncAccountQuantity(billingOwnerId)')
    const emit = DISCONNECT.indexOf('captureSocialAccountDisconnected({')
    expect(sync).toBeGreaterThan(-1)
    expect(emit).toBeGreaterThan(sync)
  })

  it('disconnect distinguishes a real release from an idempotent repeat', () => {
    const call = DISCONNECT.slice(DISCONNECT.indexOf('captureSocialAccountDisconnected({'))
    expect(call.slice(0, call.indexOf('});'))).toContain('alreadyReleased')
  })

  it('per-account dunning reports before the guard returns', () => {
    // THE PATTERN THIS WHOLE CHANGE IS ABOUT: a guard that correctly skips the
    // legacy entitlement writes was also skipping every signal, so the live
    // model was silent. Not handled is not the same as not reported.
    const handler = WEBHOOK.slice(WEBHOOK.indexOf('async function handlePaymentFailed'))
    const guard = handler.indexOf('if (isAccountBillingSubscription(subscription))')
    const emit = handler.indexOf('await capturePaymentFailed({')
    const ret = handler.indexOf('return;', guard)
    expect(guard).toBeGreaterThan(-1)
    expect(emit).toBeGreaterThan(guard)
    expect(emit).toBeLessThan(ret)
  })

  it('per-account dunning writes no subscription_status to the person', () => {
    // A grandfathered user holds both subscriptions, and the two statuses would
    // collide on one property — the analytics twin of the Firestore hazard the
    // guard itself exists for.
    const handler = WEBHOOK.slice(WEBHOOK.indexOf('async function handlePaymentFailed'))
    const call = handler.slice(handler.indexOf('await capturePaymentFailed({'))
    expect(call.slice(0, call.indexOf('});'))).not.toContain('subscriptionStatus')
  })
})

/**
 * The tier reaches people who never trigger a billing event.
 *
 * This is why people carried no tier: every billing emitter fires on a billing MOVEMENT, and
 * a user may never make one. Connect
 * two accounts, stay inside the allowance, never see a checkout — and without
 * these two writes that person is invisible to any paid/free split forever.
 */
describe('tier is written outside the billing paths', () => {
  it('signup stamps a tier on the new person', () => {
    const set = SIGNUP.slice(SIGNUP.indexOf('set: {'), SIGNUP.indexOf('setOnce: {'))
    expect(set).toContain('billing_model')
    expect(set).toContain('billable_accounts')
    expect(set).toContain('is_paying')
  })

  it('connect refreshes it with the per-user billable count', () => {
    // Per USER, not per workspace: `social_count` is workspace-scoped and
    // answers a different question, so reusing it would report the wrong
    // number for anyone with more than one workspace.
    expect(CONNECT).toContain('countBillableForPerson')
    // Against the user's own allowance, not the module default: a comped
    // account is never a payer, and this property is what every paid/free
    // funnel splits on. `billingPersonProperties` answers it for every model
    // (per-account against the allowance, Free/Pro plans from Pro).
    expect(CONNECT).toContain('billingPersonProperties(ctx.userId, billableAccounts, allowance)')
    expect(read('src/lib/billing/person-billing.ts')).toContain(
      'is_paying: isPayingForAccounts(billableAccounts, allowance)'
    )
  })

  it('a failed count costs one property, never the event', () => {
    // Same trade `countActiveAccounts` already makes. An OAuth callback must
    // not fail because a count did.
    const fn = CONNECT.slice(
      CONNECT.indexOf('async function countBillableForPerson'),
      CONNECT.indexOf('Activation step 2, the intent half')
    )
    expect(fn).toContain('return null')
  })
})
