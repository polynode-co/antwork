import { getAdminDb } from '@/lib/firebase-admin';
import { reportServerError } from '@/lib/server-error-reporting';
import { resolveBillingModel } from './billing-model';
import { planHasFeature, resolvePlanEntitlements, type PlanFeature } from './entitlements';

export { planHasFeature };
export type { PlanFeature };

/**
 * Whether a workspace may use an Agency feature (approvals, client links,
 * roles, client reports, the all-clients view).
 *
 * Read off the workspace OWNER, who pays, the way `ownerTeamLimits` reads
 * workspaces and teammates. Unlike it, this fails CLOSED: these are paid
 * features, so a read failure must not hand them out. Only the `plans`
 * billing model has them; `legacy` and `usage` users never do. A comp
 * (`accountAllowance: null`) has every one.
 */
export async function hasFeature(ownerId: string, feature: PlanFeature): Promise<boolean> {
  if (!ownerId) return false;
  try {
    const snap = await getAdminDb().collection('users').doc(ownerId).get();
    const data = snap.data();
    const createdAtMs = snap.createTime ? snap.createTime.toMillis() : null;
    if (resolveBillingModel(data?.billingModel, createdAtMs) !== 'plans') return false;
    return planHasFeature(resolvePlanEntitlements(data, Date.now(), createdAtMs), feature);
  } catch (error) {
    await reportServerError(error, 'billing.agency_features', { distinctId: ownerId, feature });
    return false;
  }
}
