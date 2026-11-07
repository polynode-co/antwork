import { getAdminDb } from '@/lib/firebase-admin';
import { reportServerError } from '@/lib/server-error-reporting';
import { resolveBillingModel } from './billing-model';
import { resolvePlanEntitlements } from './entitlements';

/**
 * Whether a workspace owner's plan includes analytics: the analytics page and
 * the MCP analytics tools. Only Free under the plans model goes without; every
 * other model and tier keeps analytics, as before the plans.
 *
 * The owner's plan, not the viewer's: the workspace is billed to its owner.
 * Metrics keep being collected on Free, so drafting still learns from what
 * performed and upgrading shows the full history at once.
 *
 * Fails open. A read failure costing a Free user a look at their numbers is
 * cheaper than a paying user locked out of a page they pay for.
 */
export async function ownerHasAnalytics(ownerId: string | undefined): Promise<boolean> {
  if (!ownerId) return true;
  try {
    return await ownerPlanIncludes(ownerId, 'analytics');
  } catch (error) {
    await reportServerError(error, 'billing.analytics_access', { distinctId: ownerId });
    return true;
  }
}

/**
 * Whether a workspace owner's plan includes comments (reading and replying on
 * published posts). Same rules as analytics: only Free under the plans model
 * goes without, the owner's plan decides, and a read failure fails open.
 */
export async function ownerHasComments(ownerId: string | undefined): Promise<boolean> {
  if (!ownerId) return true;
  try {
    return await ownerPlanIncludes(ownerId, 'comments');
  } catch (error) {
    await reportServerError(error, 'billing.comments_access', { distinctId: ownerId });
    return true;
  }
}

/**
 * Whether a workspace owner's plan includes outbound webhooks: creating one,
 * and having events delivered to the ones that exist. Free has none
 * (`plans.json`). Fails open, like the two above.
 */
export async function ownerHasWebhooks(ownerId: string | undefined): Promise<boolean> {
  if (!ownerId) return true;
  try {
    return await ownerPlanIncludes(ownerId, 'webhooks');
  } catch (error) {
    await reportServerError(error, 'billing.webhooks_access', { distinctId: ownerId });
    return true;
  }
}

/**
 * Whether a workspace owner's plan includes recurring posts and the evergreen
 * queue: setting one up, and the hourly cron making its next post. Free has
 * none (`plans.json`). Fails open, like the others: every post it makes still
 * goes through the plan's post limit and the account's caps.
 */
export async function ownerHasRecurring(ownerId: string | undefined): Promise<boolean> {
  if (!ownerId) return true;
  try {
    return await ownerPlanIncludes(ownerId, 'recurring');
  } catch (error) {
    await reportServerError(error, 'billing.recurring_access', { distinctId: ownerId });
    return true;
  }
}

/**
 * Whether a workspace owner's plan includes viral-post discovery (other
 * people's public posts by search or creator). Free goes without, because
 * X bills each post a read returns; the trial counts as its plan. Fails open,
 * like the others: the weekly X budget still bounds the cost.
 */
export async function ownerHasDiscovery(ownerId: string | undefined): Promise<boolean> {
  if (!ownerId) return true;
  try {
    return await ownerPlanIncludes(ownerId, 'discovery');
  } catch (error) {
    await reportServerError(error, 'billing.discovery_access', { distinctId: ownerId });
    return true;
  }
}

/**
 * How many days ahead a workspace owner's plan lets a post be scheduled:
 * Free 30, every paid plan (trial and comps included) `null`, any time.
 *
 * Fails open to "any time", like the checks above: a lookup that breaks
 * should not refuse a paying user's post, and a Free post scheduled further
 * out than 30 days costs nothing but a deferred task. Accounts not on plans
 * billing are not limited.
 */
export async function ownerScheduleAheadDays(ownerId: string | undefined): Promise<number | null> {
  if (!ownerId) return null;
  try {
    const snap = await getAdminDb().collection('users').doc(ownerId).get();
    const data = snap.data();
    const createdAtMs = snap.createTime ? snap.createTime.toMillis() : null;
    if (resolveBillingModel(data?.billingModel, createdAtMs) !== 'plans') return null;
    return resolvePlanEntitlements(data, Date.now(), createdAtMs).scheduleAheadDays;
  } catch (error) {
    await reportServerError(error, 'billing.schedule_ahead_access', { distinctId: ownerId });
    return null;
  }
}

/**
 * How many routines a workspace owner's plan keeps (`src/lib/routines/`):
 * Free 1, every paid plan (trial and comps included) `null`, unlimited.
 * Accounts not on plans billing are not limited. Fails open, like the checks
 * above: a lookup that breaks should not stop a paying user saving a routine.
 */
export async function ownerRoutineLimit(ownerId: string | undefined): Promise<number | null> {
  if (!ownerId) return null;
  try {
    const snap = await getAdminDb().collection('users').doc(ownerId).get();
    const data = snap.data();
    const createdAtMs = snap.createTime ? snap.createTime.toMillis() : null;
    if (resolveBillingModel(data?.billingModel, createdAtMs) !== 'plans') return null;
    return resolvePlanEntitlements(data, Date.now(), createdAtMs).routines;
  } catch (error) {
    await reportServerError(error, 'billing.routines_access', { distinctId: ownerId });
    return null;
  }
}

async function ownerPlanIncludes(ownerId: string, feature: 'analytics' | 'comments' | 'discovery' | 'webhooks' | 'recurring'): Promise<boolean> {
  const snap = await getAdminDb().collection('users').doc(ownerId).get();
  const data = snap.data();
  const createdAtMs = snap.createTime ? snap.createTime.toMillis() : null;
  if (resolveBillingModel(data?.billingModel, createdAtMs) !== 'plans') return true;
  return resolvePlanEntitlements(data, Date.now(), createdAtMs)[feature];
}
