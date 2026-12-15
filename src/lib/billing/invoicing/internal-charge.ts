import type Stripe from 'stripe';
import { getAdminDb } from '@/lib/firebase-admin';
import { isInternalEmail } from '@/lib/internal-accounts';

/**
 * Whether a Stripe charge was paid by one of our own accounts, for the
 * TicketBAI backfill and the reconcile's gap check (`ticketbai-backfill.ts`,
 * `reconcileTicketbaiInvoices`): those are not invoiced after the fact and
 * are not reported as a gap.
 *
 * The rule is the one analytics uses (`internal-accounts.ts`): Polynode's own
 * domain plus the addresses in `ACCESS_LISTS.internalEmails`, which come from
 * the environment and name nobody here. It is asked of every address the
 * charge has: its billing details, its receipt, its Stripe customer, and the
 * Antwork user who owns that customer (`users.stripeCustomerId`).
 *
 * A Stripe or Firestore failure throws: a charge is never taken for a
 * customer's because the lookup failed.
 */
export async function isInternalCharge(stripe: Stripe, charge: Stripe.Charge): Promise<boolean> {
  if (isInternalEmail(charge.billing_details?.email) || isInternalEmail(charge.receipt_email)) return true;

  const ref = charge.customer;
  if (!ref) return false;
  const customer = typeof ref === 'string' ? await stripe.customers.retrieve(ref) : ref;
  if (!('deleted' in customer && customer.deleted) && isInternalEmail((customer as Stripe.Customer).email)) return true;

  const owner = await getAdminDb().collection('users').where('stripeCustomerId', '==', customer.id).limit(1).get();
  return isInternalEmail(owner.docs[0]?.data()?.email);
}
