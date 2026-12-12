import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiServerError } from '@/lib/api-v1/errors';
import { getPostQuotaSnapshot, getWorkspaceQuota } from '@/lib/quota-helpers';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';
import { getAdminDb } from '@/lib/firebase-admin';
import { resolveBillingModel } from '@/lib/billing/billing-model';
import { billingContext } from '@/lib/billing/billing-context';
import { isBillingOff } from '@/lib/billing/billing-off';
import { trialNotice } from '@/lib/billing/trial-notice';
import { xUsageForOwner } from '@/lib/posts/x-allowance';

/**
 * `GET /api/v1/usage` — the key owner's plan and quota position.
 *
 * The same numbers MCP `list_workspaces` reports as `account.plan` and
 * `account.quota`, from the same functions the enforcement uses
 * (`getPostQuotaSnapshot`, `getWorkspaceQuota`): a displayed number that can
 * drift from the enforced one is worse than none. `unlimited: true` means the
 * plan has no cap, and then `used` is not counted (0) and `limit` and
 * `remaining` are null. Daily per-account caps are on `GET /accounts/{id}`.
 * `billing` is MCP's `account.billing` (`billingContext`): the plan page, the
 * founding offer, the end of unlimited posts, the renewal and what is scheduled.
 * `trialNotice` is there in the trial's last days and the week after it ends
 * (`trial-notice.ts`): `userMessage` says what changes and links the plan page.
 */
async function handleGet(request: NextRequest) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'read' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);

    const [quota, workspaces, userSnap] = await Promise.all([
      getPostQuotaSnapshot(ownerId),
      getWorkspaceQuota(ownerId),
      getAdminDb().collection('users').doc(ownerId).get(),
    ]);
    const user = userSnap.data();
    const createdAtMs = userSnap.createTime ? userSnap.createTime.toMillis() : null;
    // What MCP `list_workspaces` returns as `account.billing`, plans users only.
    const onPlans = Boolean(user) && resolveBillingModel(user?.billingModel, createdAtMs) === 'plans';
    // No plan page or offers to describe while billing is off (`billing-off.ts`).
    const billing = onPlans && !isBillingOff() ? billingContext(user, Date.now(), createdAtMs) : null;
    // MCP's `account.trialNotice`: the trial's end, in the same words.
    const notice = billing ? await trialNotice(ownerId, user, Date.now(), createdAtMs, null, 'api') : null;
    // MCP's `xUsage` (get_post_context): the X fair-use ceiling, link posts and credits.
    // error-reporting: log-only — optional figures; `xUsageUnavailable` logs and leaves them out.
    const x = onPlans ? await xUsageForOwner(ownerId).catch(xUsageUnavailable) : null;

    return NextResponse.json(
      {
        object: 'usage',
        plan: quota.plan,
        posts: {
          used: quota.used,
          limit: quota.limit,
          remaining: quota.remaining,
          unlimited: quota.limit === null,
          cycleStart: quota.cycle.start.toISOString(),
          cycleEnd: quota.cycle.end.toISOString(),
          // The count could not be taken: `used` is unknown, not zero.
          ...(quota.indexUnavailable ? { usageUnavailable: true } : {}),
        },
        workspaces: {
          used: workspaces.used,
          limit: workspaces.limit,
          remaining: workspaces.remaining,
          unlimited: workspaces.limit === null,
        },
        ...(billing ? { billing } : {}),
        ...(notice ? { trialNotice: notice } : {}),
        ...(x ? { x } : {}),
      },
      { headers },
    );
  } catch (error) {
    return apiServerError(error, 'api.v1.usage', ownerId);
  }
}

/** The X figures are extra: an unreadable count leaves them out rather than failing the usage read. */
function xUsageUnavailable(error: unknown): null {
  // error-reporting: log-only — the commit enforces the same rules and reports
  // its own failures; this read only describes them.
  console.warn('[api.v1.usage] x usage unavailable:', error instanceof Error ? error.message : error);
  return null;
}

export const GET = withApiRequestAnalytics('GET /v1/usage', handleGet);
