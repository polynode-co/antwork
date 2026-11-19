import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { ownerHasAnalytics } from '@/lib/billing/analytics-access';
import { analyticsRefusalFields } from '@/lib/billing/limit-reply';
import { withWorkspaceOffer } from '@/lib/billing/refusal-offer';
import { getAdminDb } from '@/lib/firebase-admin';
import { postEngagementHistory, workspaceEngagementHistory } from '@/lib/metrics/engagement-history';
import { loadVersionComparison } from '@/lib/metrics/version-comparison-server';

// error-reporting: log-only — a malformed request from the agent, refused with
// a code; nothing was read.
const invalid = (message: string) => NextResponse.json({ error: 'invalid_arguments', message }, { status: 400 });

/**
 * POST /api/internal/workspace/[workspaceId]/engagement-history
 *
 * Called by the agent service (OIDC auth) for MCP `get_performance(post_id=…)`
 *. The tables come from
 * `src/lib/metrics/engagement-history.ts`, the same functions
 * `GET /api/v1/analytics/daily` reads. The agent adds its connection stamps.
 *
 * Body: { actorId, days?, postId?, campaignId? }
 * 200:  the workspace table (`{schema, rows, rowCount, workspaceId, days,
 *       startDate, endDate, platforms, platformTotals, rangeTotals, followers,
 *       message?}`), or with `postId` the post's (`{schema, rows, rowCount,
 *       postId, workspaceId, days, message?}`, plus `versions` when the post
 *       has a version on other accounts: `compareVersions`, "where it did
 *       best"). With `campaignId` alone, `{workspaceId, campaignId, versions}`.
 * 404:  { error: 'post_not_found' } — not in this workspace, or deleted.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as { actorId?: unknown; days?: unknown; postId?: unknown; campaignId?: unknown };
    if (typeof body.actorId !== 'string' || !body.actorId) return invalid('actorId is required.');
    if (body.days !== undefined && body.days !== null && !Number.isInteger(body.days)) return invalid('days must be an integer.');
    if (body.postId !== undefined && body.postId !== null && (typeof body.postId !== 'string' || !body.postId)) {
      return invalid('postId must be a string.');
    }
    if (body.campaignId !== undefined && body.campaignId !== null && (typeof body.campaignId !== 'string' || !body.campaignId)) {
      return invalid('campaignId must be a string.');
    }
    const days = (body.days as number | null | undefined) ?? null;

    if (!(await isWorkspaceMember(body.actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }
    // Free on the plans has no analytics: the workspace owner's plan decides.
    // A machine code, so the MCP tool re-emits it with the upgrade link.
    const workspace = await getAdminDb().collection('workspaces').doc(workspaceId).get();
    if (!(await ownerHasAnalytics(workspace.data()?.ownerId))) {
      // error-reporting: log-only — a plan outcome, not a defect.
      return NextResponse.json(
        await withWorkspaceOffer({ error: 'analytics_requires_upgrade', ...analyticsRefusalFields(workspaceId) }, workspaceId),
        { status: 402 }
      );
    }

    if (typeof body.postId === 'string') {
      const [history, versions] = await Promise.all([
        postEngagementHistory(workspaceId, body.postId, { days }),
        loadVersionComparison(workspaceId, { postId: body.postId }).catch((error: unknown) => {
          // error-reporting: log-only — best-effort enrichment; the history stands without `versions`.
          console.warn('[engagement-history] versions unavailable:', error instanceof Error ? error.message : error);
          return null;
        }),
      ]);
      if (!history) {
        // error-reporting: log-only — a post id the caller cannot see; the tool says "Post not found."
        return NextResponse.json({ error: 'post_not_found', message: 'Post not found.' }, { status: 404 });
      }
      return NextResponse.json(versions?.ok && versions.comparison ? { ...history, versions: versions.comparison } : history);
    }
    if (typeof body.campaignId === 'string') {
      const versions = await loadVersionComparison(workspaceId, { campaignId: body.campaignId });
      if (!versions.ok) {
        // error-reporting: log-only — an id with no post in this workspace; the tool says so.
        return NextResponse.json({ error: 'post_not_found', message: 'No post with that campaign_id in this workspace.' }, { status: 404 });
      }
      return NextResponse.json({
        workspaceId,
        campaignId: body.campaignId,
        versions: versions.comparison,
        ...(versions.comparison ? {} : { message: 'This post went out on one account only, so there are no versions to compare.' }),
      });
    }
    return NextResponse.json(await workspaceEngagementHistory(workspaceId, { days: days ?? 30 }));
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.engagement_history', {
      body: { error: 'Failed to read engagement history.' },
      workspaceId,
    });
  }
}
