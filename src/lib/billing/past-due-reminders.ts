import Stripe from 'stripe';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { captureServer } from '@/lib/server-analytics';
import { reportServerError } from '@/lib/server-error-reporting';
import { EVENTS } from '@/lib/events';
import { retryStripeCall } from '@/lib/stripe-retry';
import { stripeSecretKey } from './billing-off';
import { PAID_PLAN_NAMES, paidPlanOf, publicPlanId } from './entitlements';
import { localDayFacts, localMomentFacts, userTimeZone } from './trial-deadline';
import { cardUpdateUrl } from './card-update-token';

/**
 * The two follow-ups to the "your payment didn't go through" email
 * (`past-due-notices.ts`), from the hourly sweep: a short reminder about
 * three days after it, and a last call the day before the grace ends, with
 * the date the plan pauses. Each is a PostHog workflow on
 * `payment_failed_reminder` (`stage`), the copy in
 * `emails/lifecycle/payment-failed-reminders.ts`.
 *
 * Three emails per failed invoice at most, and never one per Stripe retry:
 * the notice writes `pastDueEmails` with `sent: 1` for its invoice, each
 * follow-up raises `sent` before its event goes out, and nothing sends past
 * 3. A sweep that runs late enough to miss the reminder's window sends only
 * the last call.
 *
 * Before each follow-up the sweep asks Stripe about that invoice: paid, voided
 * or written off, a subscription no longer `past_due` (paid by another
 * invoice, cancelled, ended), or one set to cancel, and the record is dropped
 * with nothing sent. So a payment whose webhook has not landed yet still stops
 * the next email.
 */

const DAY = 86_400_000;

/** The reminder, this long after the first email. */
export const REMINDER_AFTER_MS = 3 * DAY;

/** The last call, this long before the grace ends. */
export const LAST_CALL_BEFORE_END_MS = 1 * DAY;

/** The most emails one failed invoice gets: the notice and the two follow-ups. */
export const MAX_EMAILS_PER_INVOICE = 3;

export type ReminderStage = 'reminder' | 'last_call';

/** `users.pastDueEmails`: the failed invoice the emails are about, and how many went. */
export interface PastDueEmails {
  invoiceId: string;
  model: 'plans' | 'legacy';
  notifiedAt: Timestamp;
  graceEndsAt: Timestamp;
  sent: number;
}

/**
 * Which follow-up is due now, if any. The last call wins once its window
 * opens, so a reminder that was never sent is skipped rather than sent the
 * same day; nothing is due once three have gone or the grace is over.
 */
export function dueReminder(
  record: { notifiedAtMs: number; graceEndsAtMs: number; sent: number },
  nowMs: number
): ReminderStage | null {
  const { notifiedAtMs, graceEndsAtMs, sent } = record;
  if (sent >= MAX_EMAILS_PER_INVOICE || nowMs >= graceEndsAtMs) return null;
  const lastCallAt = graceEndsAtMs - LAST_CALL_BEFORE_END_MS;
  if (nowMs >= lastCallAt) return 'last_call';
  if (sent < 2 && nowMs >= notifiedAtMs + REMINDER_AFTER_MS) return 'reminder';
  return null;
}

/** The emails this invoice will have had once `stage` goes. */
const sentAfter = (stage: ReminderStage) => (stage === 'reminder' ? 2 : MAX_EMAILS_PER_INVOICE);

function subscriptionIdOf(invoice: Stripe.Invoice): string | null {
  const sub = invoice.parent?.subscription_details?.subscription;
  if (!sub) return null;
  return typeof sub === 'string' ? sub : sub.id;
}

/**
 * Whether the invoice is still unpaid on a subscription still trying to
 * collect it. Anything else (paid, void, uncollectible; a subscription
 * active again, cancelled, ended, or set to cancel) ends the follow-ups.
 */
export async function stillOwed(stripe: Stripe, invoiceId: string): Promise<{ owed: false } | { owed: true; invoice: Stripe.Invoice }> {
  const invoice = await retryStripeCall(() => stripe.invoices.retrieve(invoiceId));
  if (invoice.status !== 'open') return { owed: false };
  const subscriptionId = subscriptionIdOf(invoice);
  if (!subscriptionId) return { owed: false };
  const subscription = await retryStripeCall(() => stripe.subscriptions.retrieve(subscriptionId));
  if (subscription.status !== 'past_due' || subscription.cancel_at_period_end || subscription.cancel_at) {
    return { owed: false };
  }
  return { owed: true, invoice };
}

const millis = (value: unknown): number | null =>
  value && typeof value === 'object' && 'toMillis' in value ? (value as Timestamp).toMillis() : null;

/**
 * The hourly sweep's part: every user with a failed invoice whose grace has
 * not ended, and a follow-up due. `stripe` for tests; otherwise from the
 * secret key, and without one (billing off) nothing runs.
 */
export async function sweepPastDueReminders(
  { nowMs = Date.now(), stripe }: { nowMs?: number; stripe?: Stripe } = {}
): Promise<{ paymentReminders: number; paymentLastCalls: number; paymentRemindersStopped: number }> {
  const result = { paymentReminders: 0, paymentLastCalls: 0, paymentRemindersStopped: 0 };
  const key = stripe ? null : stripeSecretKey();
  if (!stripe && !key) return result;
  const client = stripe ?? new Stripe(key!, { apiVersion: '2026-11-18.endive' });

  const snapshot = await getAdminDb()
    .collection('users')
    .where('pastDueEmails.graceEndsAt', '>', Timestamp.fromMillis(nowMs))
    .get();

  for (const doc of snapshot.docs) {
    const user = doc.data();
    const record = user.pastDueEmails as PastDueEmails | undefined;
    const notifiedAtMs = millis(record?.notifiedAt);
    const graceEndsAtMs = millis(record?.graceEndsAt);
    if (!record?.invoiceId || notifiedAtMs === null || graceEndsAtMs === null) continue;
    const sent = typeof record.sent === 'number' ? record.sent : 1;
    const stage = dueReminder({ notifiedAtMs, graceEndsAtMs, sent }, nowMs);
    if (!stage) continue;

    try {
      const check = await stillOwed(client, record.invoiceId);
      if (!check.owed) {
        await doc.ref.update({ pastDueEmails: FieldValue.delete() });
        result.paymentRemindersStopped += 1;
        continue;
      }
      // Counted before the event: a run that fails after this sends one
      // email fewer, never one more.
      await doc.ref.update({ 'pastDueEmails.sent': sentAfter(stage) });

      const plan = record.model === 'plans' ? paidPlanOf(user) : null;
      const timeZone = await userTimeZone(user, doc.id);
      const hosted = check.invoice.hosted_invoice_url || 'https://antwork.io/billing';
      await captureServer(doc.id, EVENTS.PAYMENT_FAILED_REMINDER, {
        stage,
        email_number: sentAfter(stage),
        billing_model: record.model,
        plan: plan ?? 'pro',
        plan_id: plan ? publicPlanId(plan) : 'pro',
        plan_name: plan ? PAID_PLAN_NAMES[plan] : 'Pro',
        invoice_id: record.invoiceId,
        grace_ends_at: new Date(graceEndsAtMs).toISOString(),
        ...localDayFacts('grace_end', graceEndsAtMs, timeZone, nowMs),
        ...localMomentFacts('grace_end', graceEndsAtMs, timeZone, nowMs),
        update_card_url: hosted,
        billing_update_url: cardUpdateUrl(doc.id, graceEndsAtMs, nowMs) ?? hosted,
        billing_url: 'https://antwork.io/billing',
      });
      if (stage === 'reminder') result.paymentReminders += 1;
      else result.paymentLastCalls += 1;
    } catch (error) {
      await reportServerError(error, 'billing.past_due_reminder_sweep', { distinctId: doc.id });
    }
  }
  return result;
}
