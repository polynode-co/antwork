import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { getPostQuotaSnapshot, getWorkspaceQuota } from '@/lib/quota-helpers';
import { ownerHasAnalytics } from '@/lib/billing/analytics-access';

/**
 * POST /api/internal/user/[userId]/quota
 *
 * Internal endpoint called by the agent service (OIDC auth) to read a user's
 * post-quota position, so `list_workspaces` (and `create_workspace`) can tell the model how much room is left
 * before it starts drafting.
 *
 * The numbers come from the same functions the enforcement uses, deliberately.
 * The alternative — mirroring PLAN_LIMITS into Python — was tried for image
 * generation in 170f61be and deleted as dead code in 3d268e09; a displayed
 * number that can drift from the enforced one is worse than no number.
 *
 * POST rather than GET only for consistency with the other internal routes and
 * the agent service's single `_call` helper. It reads and writes nothing.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ userId: string }> }) {
  const params = await props.params;

  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const [quota, workspaces, analytics] = await Promise.all([
      getPostQuotaSnapshot(params.userId),
      getWorkspaceQuota(params.userId),
      ownerHasAnalytics(params.userId),
    ]);

    return NextResponse.json({
      plan: quota.plan,
      used: quota.used,
      limit: quota.limit,
      remaining: quota.remaining,
      cycleStart: quota.cycle.start.toISOString(),
      cycleEnd: quota.cycle.end.toISOString(),
      workspaces: {
        used: workspaces.used,
        limit: workspaces.limit,
        remaining: workspaces.remaining,
      },
      // Whether this user's plan includes analytics; `get_engagement_history`
      // asks it of the workspace owner.
      analytics,
      // Present only when the count could not be taken. The caller should treat
      // `used` as unknown rather than as zero.
      ...(quota.indexUnavailable ? { indexUnavailable: true } : {}),
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.user_quota', {
      distinctId: params.userId,
      body: { error: 'Failed to read post quota' },
    });
  }
}
