import { getAdminDb } from '@/lib/firebase-admin';
import { FREE_ACCOUNT_ALLOWANCE } from '@/lib/plan-limits';
import { reportServerError } from '@/lib/server-error-reporting';
import { normalizeAccountAllowance, type AccountAllowance } from './account-allowance';
import { isBillingOff } from './billing-off';

/**
 * The allowance on a user document.
 *
 * Split from the pure helpers next door because this reaches Firestore through
 * the admin SDK, and a component importing that fails the build. The rules for
 * what the stored value means live there.
 *
 * A read failure returns the DEFAULT, not unlimited — the same reasoning
 * `getBillingModel` uses when it falls back to `legacy`. Never throws: callers
 * include the account gate and the Stripe quantity sync, and neither has a
 * sensible failure mode that is more permissive than the default.
 */
export async function getAccountAllowance(userId: string): Promise<AccountAllowance> {
  // No billing: unlimited, as for the comp everyone then is (`billing-off.ts`).
  if (isBillingOff()) return null;
  try {
    const snapshot = await getAdminDb().collection('users').doc(userId).get();
    return normalizeAccountAllowance(snapshot.data()?.accountAllowance);
  } catch (error) {
    await reportServerError(error, 'billing.get_account_allowance', { distinctId: userId });
    return FREE_ACCOUNT_ALLOWANCE;
  }
}
