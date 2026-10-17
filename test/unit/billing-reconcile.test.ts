import { readFileSync } from 'fs'
import { join } from 'path'

/**
 * The job that makes every swallowed `syncAccountQuantity` failure defensible.
 *
 * Each write path that moves a billable account calls `syncAccountQuantity`,
 * catches a failure, reports it, and lets the user's action succeed anyway —
 * disconnecting an account should not fail because Stripe timed out. Those
 * catches are only defensible if something comes back and repairs the quantity.
 *
 * Until this existed, nothing did. SIX comments across the billing code and one
 * test name asserted a nightly reconciliation that had never been written, and
 * nothing ever ran it.
 */
/**
 * Strip comments before asserting on structure.
 *
 * Every positional assertion below was first written against raw source and
 * failed, because the comments EXPLAINING each rule quote the very identifiers
 * being asserted on. A test that reads prose is not testing the code.
 */
const stripComments = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

const ROUTE_RAW = readFileSync(
  join(process.cwd(), 'src/app/api/cron/billing-reconcile/route.ts'),
  'utf8'
)
const ROUTE = ROUTE_RAW
const SCHEDULER = readFileSync(join(process.cwd(), 'terraform/app/cloud_scheduler.tf'), 'utf8')
const METRICS = readFileSync(join(process.cwd(), 'terraform/app/logging_metrics.tf'), 'utf8')

describe('billing reconciliation', () => {
  it('never back-charges for our own drift', () => {
    // THE MONEY PROPERTY. A drift is our defect; the corrected quantity takes
    // effect from the next invoice rather than billing a partial month for a
    // period the customer was under-billed through no fault of theirs.
    // Every quantity change is unprorated now, so the route needs no option;
    // `account-subscription-reuse.test.ts` holds the sync to `none`.
    expect(ROUTE).toContain('syncAccountQuantity(doc.id)')
    expect(ROUTE).not.toContain('create_prorations')
  })

  it('selects subscribers with the field-exists idiom, not a null comparison', () => {
    // `where('accountSubscriptionId', '!=', null)` returns ZERO documents
    // against real data, verified against dev Firestore. It would have made the
    // whole job a silent no-op reporting success forever — the exact failure
    // class it exists to prevent.
    expect(ROUTE).toContain("orderBy('accountSubscriptionId')")
    expect(ROUTE).not.toMatch(/accountSubscriptionId'\s*,\s*'!='/)
  })

  it('is authenticated as a scheduler job', () => {
    expect(ROUTE).toContain('verifyCloudSchedulerRequest')
    expect(ROUTE).toContain("export const dynamic = 'force-dynamic'")
  })

  it('does not abandon the remaining users when one fails', () => {
    // A single persistently broken subscription is precisely what this job is
    // for; it must not stop the run.
    const loop = ROUTE.slice(ROUTE.indexOf('for (const doc of subscribed.docs)'))
    expect(loop.slice(0, 1200)).toContain('catch')
    expect(loop.slice(0, 1200)).toContain('billing.reconcile_user')
  })

  it('reports a repair as a defect, not as routine work', () => {
    // A repair means a sync failed silently and a customer was billed the wrong
    // amount until tonight.
    expect(ROUTE).toContain("event: 'billing_drift_repaired'")
    expect(ROUTE).toContain('log.warn')
    expect(METRICS).toContain('billing_drift_repaired')
  })

  it('joins the existing cron metrics instead of inventing its own', () => {
    // `google_logging_metric.cron_run_count` extracts jsonPayload.event =
    // "cron_run_completed" with a `job` label. A bespoke event name would need a
    // parallel metric.
    expect(ROUTE).toContain("event: 'cron_run_completed'")
    expect(ROUTE).toContain("job: 'billing_reconcile'")
  })

  it('stays clear of the dead-run policy', () => {
    // The dead-run alert fires on attempted>0 AND updated=0. For this job that is
    // the HEALTHY outcome — looked at everyone, changed nothing — so it must not
    // emit those fields or it would alert every night.
    const code = stripComments(ROUTE)
    expect(code).not.toMatch(/\battempted\b/)
    expect(code).not.toMatch(/\bupdated:/)
  })

  it('is scheduled away from the midnight cluster', () => {
    const job = SCHEDULER.slice(SCHEDULER.indexOf('"billing_reconcile"'))
    expect(job).toContain('/api/cron/billing-reconcile')
    expect(job).toContain('oidc_token')
    // metrics_refresh ticks on the hour and daily_rollup at 00:30; a slow
    // rollup must not delay the job that moves money.
    expect(job.slice(0, 600)).toMatch(/schedule\s*=\s*"0 3 \* \* \*"/)
  })

  it('releases pending accounts and discards their tokens', () => {
    // Backstop for a checkout.session.expired webhook that never arrived.
    // Holding an unpaid user's platform credentials indefinitely sits badly
    // against Meta and LinkedIn's terms.
    const fn = ROUTE.slice(ROUTE.indexOf('async function releaseStalePending'))
    expect(fn).toContain("billingState', '==', 'pending_payment'")
    // Shares the webhook's transition rather than restating it: `billingState`
    // has one module allowed to name its states, and this is the second trigger
    // for the same one.
    expect(fn).toContain('abandonedAccountFields()')
    expect(fn).not.toContain("billingState: 'abandoned'")
  })

  it('can be run without touching Stripe', () => {
    // The job moves money. Being able to look before it does is worth a branch.
    expect(ROUTE).toContain("dryRun")
  })
})

/**
 * A per-account invoice is not a plan event.
 *
 * Without the guard, an unpaid $5 seat writes the plan-level
 * `subscriptionStatus: 'past_due'` and `subscriptionPastDueSince`, which starts
 * the seven-day clock in `verifySubscriptionAccess` and then denies the user ALL
 * API access. A grandfathered user holding both subscriptions has the two
 * statuses overwrite one field.
 */
describe('invoice payment handlers ignore per-account subscriptions', () => {
  const WEBHOOK = readFileSync(join(process.cwd(), 'src/lib/webhook-processing.ts'), 'utf8')

  // Sliced to the next function boundary rather than a fixed character count.
  // A magic window silently truncates when the handler grows, and `indexOf`
  // then returns -1 — which reads as "the guard is first" and passes for the
  // wrong reason. `assertContains` below closes the same hole from the other
  // side.
  const body = (name: string) => {
    const start = WEBHOOK.indexOf(`async function ${name}(`)
    expect(start).toBeGreaterThan(-1)
    const next = WEBHOOK.indexOf('\nasync function ', start + 1)
    return stripComments(WEBHOOK.slice(start, next === -1 ? undefined : next))
  }

  it.each(['handlePaymentSucceeded', 'handlePaymentFailed'])(
    '%s guards before resolving the customer',
    (name) => {
      const fn = body(name)
      expect(fn).toContain('isAccountBillingSubscription(subscription)')
      // Both must be present before the indexes mean anything: a missing
      // needle is -1, which would satisfy `toBeLessThan` by accident.
      expect(fn).toContain('customers.retrieve')
      // Before the customer lookup, which is where the plan logic begins.
      expect(fn.indexOf('isAccountBillingSubscription')).toBeLessThan(
        fn.indexOf('customers.retrieve')
      )
    }
  )

  it('leaves the plan grace clock alone for per-account failures', () => {
    const fn = body('handlePaymentFailed')
    const guardAt = fn.indexOf('isAccountBillingSubscription')
    const clockAt = fn.indexOf('subscriptionPastDueSince')
    if (clockAt > -1) expect(guardAt).toBeLessThan(clockAt)
  })
})

/**
 * The "N accounts waiting on payment" button must resolve N accounts.
 *
 * It passed the single id whose row it was rendered on, so a user who had
 * abandoned three earlier checkouts saw $5 for four accounts — and the webhook
 * activated all four anyway, because `activatePendingAccounts` counts documents
 * rather than trusting the session's id list.
 */
describe('resume-checkout resolves the whole pending set', () => {
  const SOURCE = require('fs').readFileSync(
    require('path').join(process.cwd(), 'src/app/api/socials/[accountId]/resume-checkout/route.ts'),
    'utf8'
  ) as string

  it('queries every pending account for the user', () => {
    expect(SOURCE).toContain("where('billingState', '==', 'pending_payment')")
    expect(SOURCE).toContain("where('ownerId', '==', userId)")
  })

  it('no longer passes only the clicked account', () => {
    expect(SOURCE).not.toContain('pendingAccountIds: [params.accountId]')
  })

  it('still falls back rather than sending an empty list', () => {
    // The clicked row was verified pending above, so the query should always
    // include it — but an empty array would price the checkout at the floor.
    expect(SOURCE).toContain('pendingAccountIds.length ? pendingAccountIds : [params.accountId]')
  })
})
