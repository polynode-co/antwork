import type Stripe from 'stripe';
import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { PAID_PLAN_NAMES, paidPlanOf, publicPlanId } from './entitlements';
import { PAST_DUE_GRACE_DAYS, invoiceFirstAttemptMs, pastDueGraceEnd } from './past-due';
import { localDayFacts, localMomentFacts, userTimeZone } from './trial-deadline';

/**
 * The "your payment didn't go through" email (`emails/lifecycle/payment-failed.ts`):
 * `payment_failed_notice`, the trigger of its PostHog workflow, on the first
 * failure of each renewal invoice. Stripe retries a failed invoice several
 * times and every retry fires `invoice.payment_failed`; the user hears once
 * per invoice (`pastDueNotifiedInvoice`), not once per retry.
 *
 * The event carries what the email and the banner say: the plan, when the
 * grace ends on the reader's clock, and where to fix it. That link is the
 * invoice's own Stripe page (`hosted_invoice_url`), where a new card pays the
 * invoice at once without signing in; it is also kept on the user
 * (`proPastDueInvoiceUrl`) for the banner's button. Without it, the plan page.
 */

const BILLING_URL = 'https://antwork.io/billing';

/** Which subscription failed: a plan (`proPastDueSince`) or the old model (`subscriptionPastDueSince`). */
type PastDueModel = 'plans' | 'legacy';

export async function notifyPaymentFailed(
  userId: string,
  invoice: Pick<Stripe.Invoice, 'id' | 'hosted_invoice_url'> &
    Partial<Pick<Stripe.Invoice, 'status_transitions' | 'created'>>,
  subscription: Pick<Stripe.Subscription, 'status'>,
  model: PastDueModel,
  nowMs: number = Date.now()
): Promise<boolean> {
  // A first checkout whose card fails is `incomplete`, not a renewal.
  if (subscription.status !== 'past_due' || !invoice.id) return false;
  const ref = getAdminDb().collection('users').doc(userId);
  const user = (await ref.get()).data() ?? {};
  if (user.pastDueNotifiedInvoice === invoice.id) return false;

  // The failure can arrive before the subscription's own update, which is
  // what stamps the start of the grace; whichever lands first stamps it, from
  // the invoice's first attempt rather than from now.
  const sinceField = model === 'plans' ? 'proPastDueSince' : 'subscriptionPastDueSince';
  const since = user[sinceField] ?? null;
  const startMs = Math.min(invoiceFirstAttemptMs(invoice) ?? nowMs, nowMs);
  const graceEndMs = pastDueGraceEnd(since ?? startMs)!;

  const plan = model === 'plans' ? paidPlanOf(user) : null;
  const planName = plan ? PAID_PLAN_NAMES[plan] : 'Pro';
  const updateUrl = invoice.hosted_invoice_url || BILLING_URL;
  const timeZone = await userTimeZone(user, userId);

  await captureServer(userId, EVENTS.PAYMENT_FAILED_NOTICE, {
    billing_model: model,
    plan: plan ?? 'pro',
    plan_id: plan ? publicPlanId(plan) : 'pro',
    plan_name: planName,
    invoice_id: invoice.id,
    grace_days: PAST_DUE_GRACE_DAYS,
    grace_ends_at: new Date(graceEndMs).toISOString(),
    // "December 17" and "December 17 at 09:30 (Madrid time)", on the reader's clock.
    ...localDayFacts('grace_end', graceEndMs, timeZone, nowMs),
    ...localMomentFacts('grace_end', graceEndMs, timeZone, nowMs),
    update_card_url: updateUrl,
    billing_url: BILLING_URL,
  });

  await ref.update({
    pastDueNotifiedInvoice: invoice.id,
    ...(since ? {} : { [sinceField]: Timestamp.fromMillis(startMs) }),
    ...(model === 'plans' && invoice.hosted_invoice_url ? { proPastDueInvoiceUrl: invoice.hosted_invoice_url } : {}),
  });
  return true;
}
