import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { buildWorkspacePerformance } from '@/lib/metrics/performance';
import { getAdminDb } from '@/lib/firebase-admin';
import { ownerHasAnalytics } from '@/lib/billing/analytics-access';
import { analyticsRefusalFields } from '@/lib/billing/limit-reply';
import { withWorkspaceOffer } from '@/lib/billing/refusal-offer';

export const dynamic = 'force-dynamic';

/**
 * Workspace performance for the MCP `get_performance` tool.
 *
 * Same `buildWorkspacePerformance` the web page calls, so the two surfaces
 * finally answer the same question the same way. They did not: the page read
 * `daily_metrics` deltas for a window while the tool returned lifetime totals
 * of the 50 most recent posts with no date filter at all, and both called the
 * result "engagement". A user comparing the chat to the dashboard saw two
 * different numbers with no way to tell which was which.
 *
 * POST rather than GET because `nextjs_client._call` is POST-only.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const params = await props.params;
  try {
    const caller = await verifyGoogleOidcRequest();
    if (!caller) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // error-reporting: log-only — an absent or malformed body is an ordinary
    // call with no options; every field below has a default.
    const body = (await request.json().catch(() => ({}))) as {
      days?: number;
      platform?: string;
      limit?: number;
    };

    // Free on the plans has no analytics. A machine code, so the MCP tool
    // re-emits it and the model offers the upgrade instead of retrying.
    const workspace = await getAdminDb().collection('workspaces').doc(params.workspaceId).get();
    if (!(await ownerHasAnalytics(workspace.data()?.ownerId))) {
      return NextResponse.json(
        await withWorkspaceOffer({ error: 'analytics_requires_upgrade', ...analyticsRefusalFields(params.workspaceId) }, params.workspaceId),
        { status: 402 }
      );
    }

    const days = Math.min(Math.max(body.days ?? 30, 1), 365);
    const to = new Date();
    const from = new Date(to);
    from.setUTCDate(from.getUTCDate() - (days - 1));
    from.setUTCHours(0, 0, 0, 0);

    const performance = await buildWorkspacePerformance(params.workspaceId, {
      from,
      to,
      platform: body.platform,
      limit: body.limit ?? 200,
    });

    return NextResponse.json(performance);
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.workspace.performance', {
      body: { error: 'Failed to build workspace performance' },
    });
  }
}
