import { getAdminDb } from '@/lib/firebase-admin';

/**
 * Which pricing world a user lives in.
 *
 *   legacy  the Free/Pro tiers. A hard cap on social accounts; crossing it is
 *           refused and the user is asked to upgrade.
 *   usage   pay per connected account. The allowance is not a wall — crossing
 *           it opens a checkout, and every account after the card is on file is
 *           silent.
 *
 * Everyone who existed before per-account pricing is `legacy` and sees no
 * change whatsoever. This is what makes the switch shippable: it is off for
 * every current user by construction, not by a feature flag someone has to
 * remember to configure.
 *
 * Absent means legacy. Never infer `usage` from a missing field — that would
 * silently move a grandfathered user onto a model where connecting an account
 * costs money.
 */
export type BillingModel = 'legacy' | 'usage';

export async function getBillingModel(userId: string): Promise<BillingModel> {
  const adminDb = getAdminDb();
  const snapshot = await adminDb.collection('users').doc(userId).get();
  return snapshot.data()?.billingModel === 'usage' ? 'usage' : 'legacy';
}

/** True when the account allowance is a price boundary rather than a wall. */
export function isUsageBilled(model: BillingModel): boolean {
  return model === 'usage';
}
