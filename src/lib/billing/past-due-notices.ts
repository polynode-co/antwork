import type Stripe from 'stripe';
import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { PAID_PLAN_NAMES, paidPlanOf, publicPlanId } from './entitlements';
import { PAST_DUE_GRACE_DAYS, invoiceFirstAttemptMs, pastDueGraceEnd } from './past-due';
import { localDayFacts, localMomentFacts, userTimeZone } from './trial-deadline';
import { cardUpdateUrl } from './card-update-token';
import type { PastDueEmails } from './past-due-reminders';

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
 * The email's button uses `billing_update_url`, a signed link that opens the
 * open invoice's page, or Stripe's card form once nothing is unpaid, when it is
 * clicked (`card-update-token.ts`), so a link opened days later still lands
 * on the right page.
 *
 * It is the first of three emails per invoice: `past-due-reminders.ts` sends
 * a reminder about three days later and a last call the day before the grace
 * ends, both only while the invoice is still open.
 */

const BILLING_URL = 'https://antwork.io/billing';

/** Which subscription failed: a plan (`proPastDueSince`) or the old model (`subscriptionPastDueSince`). */
type PastDueModel = 'plans' | 'legacy';

type FailedInvoice = Pick<Stripe.Invoice, 'id' | 'hosted_invoice_url'> &
  Partial<Pick<Stripe.Invoice, 'status_transitions' | 'created'>>;

/** What a failed renewal is about: the plan, and when its grace ends. */
export interface PaymentFailedFacts {
  plan: string;
  planId: string;
  planName: string;
  /** Epoch ms. */
  graceEndMs: number;
  /** `proPastDueSince` / `subscriptionPastDueSince` as stored, `null` before the first stamp. */
  since: unknown;
  /** Where the grace counts from when nothing is stamped yet: the invoice's first attempt. */
  startMs: number;
}

/**
 * The plan and grace end of a failed renewal, from the user document. Shared
 * by the customer's notice (below) and the `payment_failed` event, which feeds
 * the internal alert, so both name the same plan and the same date.
 */
export function paymentFailedFacts(
  user: Record<string, unknown>,
  invoice: Partial<Pick<Stripe.Invoice, 'status_transitions' | 'created'>>,
  model: PastDueModel,
  nowMs: number = Date.now()
): PaymentFailedFacts {
  // The failure can arrive before the subscription's own update, which is
  // what stamps the start of the grace; whichever lands first stamps it, from
  // the invoice's first attempt rather than from now.
  const sinceField = model === 'plans' ? 'proPastDueSince' : 'subscriptionPastDueSince';
  const since = user[sinceField] ?? null;
  const startMs = Math.min(invoiceFirstAttemptMs(invoice) ?? nowMs, nowMs);
  const graceEndMs = pastDueGraceEnd(since ?? startMs) ?? pastDueGraceEnd(startMs)!;
  const plan = model === 'plans' ? paidPlanOf(user) : null;
  return {
    plan: plan ?? 'pro',
    planId: plan ? publicPlanId(plan) : 'pro',
    planName: plan ? PAID_PLAN_NAMES[plan] : 'Pro',
    graceEndMs,
    since,
    startMs,
  };
}

/**
 * `paymentFailedFacts` for a user by id, for the `payment_failed` event.
 * `null` when the user document is missing.
 */
export async function readPaymentFailedFacts(
  userId: string,
  invoice: Partial<Pick<Stripe.Invoice, 'status_transitions' | 'created'>>,
  model: PastDueModel,
  nowMs: number = Date.now()
): Promise<PaymentFailedFacts | null> {
  const snap = await getAdminDb().collection('users').doc(userId).get();
  return snap.exists ? paymentFailedFacts(snap.data() ?? {}, invoice, model, nowMs) : null;
}

export async function notifyPaymentFailed(
  userId: string,
  invoice: FailedInvoice,
  subscription: Pick<Stripe.Subscription, 'status'>,
  model: PastDueModel,
  nowMs: number = Date.now()
): Promise<boolean> {
  // A first checkout whose card fails is `incomplete`, not a renewal.
  if (subscription.status !== 'past_due' || !invoice.id) return false;
  const ref = getAdminDb().collection('users').doc(userId);
  const user = (await ref.get()).data() ?? {};
  if (user.pastDueNotifiedInvoice === invoice.id) return false;

  const sinceField = model === 'plans' ? 'proPastDueSince' : 'subscriptionPastDueSince';
  const { plan, planId, planName, graceEndMs, since, startMs } = paymentFailedFacts(user, invoice, model, nowMs);
  const updateUrl = invoice.hosted_invoice_url || BILLING_URL;
  const timeZone = await userTimeZone(user, userId);

  await captureServer(userId, EVENTS.PAYMENT_FAILED_NOTICE, {
    billing_model: model,
    plan,
    plan_id: planId,
    plan_name: planName,
    invoice_id: invoice.id,
    grace_days: PAST_DUE_GRACE_DAYS,
    grace_ends_at: new Date(graceEndMs).toISOString(),
    // "December 17" and "December 17 at 09:30 (Madrid time)", on the reader's clock.
    ...localDayFacts('grace_end', graceEndMs, timeZone, nowMs),
    ...localMomentFacts('grace_end', graceEndMs, timeZone, nowMs),
    update_card_url: updateUrl,
    // Stripe's card form for this customer, no Antwork sign-in
    // (`card-update-token.ts`); the button's link. The invoice page without a
    // signing secret.
    billing_update_url: cardUpdateUrl(userId, graceEndMs, nowMs) ?? updateUrl,
    billing_url: BILLING_URL,
  });

  await ref.update({
    pastDueNotifiedInvoice: invoice.id,
    // What the two follow-ups read (`past-due-reminders.ts`): this invoice,
    // when its first email went, and when its grace ends. One email so far.
    pastDueEmails: {
      invoiceId: invoice.id,
      model,
      notifiedAt: Timestamp.fromMillis(nowMs),
      graceEndsAt: Timestamp.fromMillis(graceEndMs),
      sent: 1,
    } satisfies PastDueEmails,
    ...(since ? {} : { [sinceField]: Timestamp.fromMillis(startMs) }),
    ...(model === 'plans' && invoice.hosted_invoice_url ? { proPastDueInvoiceUrl: invoice.hosted_invoice_url } : {}),
  });
  return true;
}
