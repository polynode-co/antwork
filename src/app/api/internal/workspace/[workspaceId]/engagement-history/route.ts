import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { ownerHasAnalytics } from '@/lib/billing/analytics-access';
import { getAdminDb } from '@/lib/firebase-admin';
import { postEngagementHistory, workspaceEngagementHistory } from '@/lib/metrics/engagement-history';

// error-reporting: log-only — a malformed request from the agent, refused with
// a code; nothing was read.
const invalid = (message: string) => NextResponse.json({ error: 'invalid_arguments', message }, { status: 400 });

/**
 * POST /api/internal/workspace/[workspaceId]/engagement-history
 *
 * Called by the agent service (OIDC auth) for MCP `get_engagement_history`
 *. The tables come from
 * `src/lib/metrics/engagement-history.ts`, the same functions
 * `GET /api/v1/analytics/daily` reads. The agent adds its connection stamps.
 *
 * Body: { actorId, days?, postId? }
 * 200:  the workspace table (`{schema, rows, rowCount, workspaceId, days,
 *       startDate, endDate, platforms, platformTotals, rangeTotals, followers,
 *       message?}`), or with `postId` the post's (`{schema, rows, rowCount,
 *       postId, workspaceId, days, message?}`).
 * 404:  { error: 'post_not_found' } — not in this workspace, or deleted.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as { actorId?: unknown; days?: unknown; postId?: unknown };
    if (typeof body.actorId !== 'string' || !body.actorId) return invalid('actorId is required.');
    if (body.days !== undefined && body.days !== null && !Number.isInteger(body.days)) return invalid('days must be an integer.');
    if (body.postId !== undefined && body.postId !== null && (typeof body.postId !== 'string' || !body.postId)) {
      return invalid('postId must be a string.');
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
        {
          error: 'analytics_requires_upgrade',
          message:
            "Analytics are part of the Pro and Business plans, and this workspace's owner is on Free. Drafting, scheduling and publishing keep working. Share upgradeUrl if the user wants their numbers.",
        },
        { status: 402 }
      );
    }

    if (typeof body.postId === 'string') {
      const history = await postEngagementHistory(workspaceId, body.postId, { days });
      if (!history) {
        // error-reporting: log-only — a post id the caller cannot see; the tool says "Post not found."
        return NextResponse.json({ error: 'post_not_found', message: 'Post not found.' }, { status: 404 });
      }
      return NextResponse.json(history);
    }
    return NextResponse.json(await workspaceEngagementHistory(workspaceId, { days: days ?? 30 }));
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.engagement_history', {
      body: { error: 'Failed to read engagement history.' },
      workspaceId,
    });
  }
}
