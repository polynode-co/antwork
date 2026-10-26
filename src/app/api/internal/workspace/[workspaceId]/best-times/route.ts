import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { bestTimesFor } from '@/lib/best-times/server';

const adminDb = getAdminDb();

/**
 * POST /api/internal/workspace/[workspaceId]/best-times
 *
 * The agent service's read of the same best times the composer shows, for
 * `get_post_context` (so "schedule it at my best time" has an answer).
 *
 * Body: { accountIds: string[] }  (the workspace's timezone is used)
 * 200: { bestTimes: { [accountId]: BestTimes } }
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const params = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    // error-reporting: log-only — a missing body is answered with an empty result
    const body = (await request.json().catch(() => ({}))) as { accountIds?: unknown };
    const ids = Array.isArray(body.accountIds)
      ? body.accountIds.filter((id): id is string => typeof id === 'string').slice(0, 10)
      : [];

    const out: Record<string, unknown> = {};
    for (const id of ids) {
      const account = (await adminDb.collection('social_accounts').doc(id).get()).data();
      if (!account || account.workspaceId !== params.workspaceId) continue;
      out[id] = await bestTimesFor(params.workspaceId, { id, platform: account.platform });
    }
    return NextResponse.json({ bestTimes: out });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.best_times', {
      body: { error: 'Failed to compute best times' },
    });
  }
}
