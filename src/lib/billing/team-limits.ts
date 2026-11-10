import { getAdminDb } from '@/lib/firebase-admin';
import { reportServerError } from '@/lib/server-error-reporting';
import { resolveBillingModel } from './billing-model';
import { resolvePlanEntitlements } from './entitlements';
import { billingUrl } from './limit-reply';

/**
 * How many workspaces a user may own and whether their workspaces may have
 * teammates. Only Free under the plans model is limited (1 workspace, no
 * teammates); every other model and tier keeps what it had.
 *
 * Read off the workspace owner, who pays. Fails open, like
 * `ownerHasAnalytics`: a read failure letting a Free user create a second
 * workspace is cheaper than a payer blocked from one.
 */
export interface TeamLimits {
  workspaceLimit: number | null;
  teammates: boolean;
}

const UNLIMITED: TeamLimits = { workspaceLimit: null, teammates: true };

export async function ownerTeamLimits(ownerId: string | undefined): Promise<TeamLimits> {
  if (!ownerId) return UNLIMITED;
  try {
    const snap = await getAdminDb().collection('users').doc(ownerId).get();
    const data = snap.data();
    const createdAtMs = snap.createTime ? snap.createTime.toMillis() : null;
    if (resolveBillingModel(data?.billingModel, createdAtMs) !== 'plans') return UNLIMITED;
    const { workspaceLimit, teammates } = resolvePlanEntitlements(data, Date.now(), createdAtMs);
    return { workspaceLimit, teammates };
  } catch (error) {
    await reportServerError(error, 'billing.team_limits', { distinctId: ownerId });
    return UNLIMITED;
  }
}

/**
 * The plan page on Pro, saying the workspace limit is why (#2642): every
 * caller is a workspace refused at the limit. Signed out, it signs in first.
 */
export function upgradeUrl(): string {
  return billingUrl('workspaces', { plan: 'builder', reason: 'workspaces' });
}

/**
 * Thrown by `createWorkspaceForUser` when the owner already has as many
 * workspaces as their plan allows. Recognised by `code`, not `instanceof`:
 * the error can cross Next.js chunks.
 */
export class WorkspaceLimitError extends Error {
  readonly code = 'WORKSPACE_LIMIT' as const;
  constructor(readonly limit: number) {
    super(`The plan allows ${limit} workspace${limit === 1 ? '' : 's'}`);
    this.name = 'WorkspaceLimitError';
  }
}

export function isWorkspaceLimitError(e: unknown): e is WorkspaceLimitError {
  return typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 'WORKSPACE_LIMIT';
}
