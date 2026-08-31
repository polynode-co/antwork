import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { refreshPostsByIds } from '@/lib/services/metrics-refresh-service';
import { serverErrorResponse } from '@/lib/api-error';

/**
 * POST /api/internal/workspace/[workspaceId]/refresh-post-metrics
 *
 * Internal endpoint called by the agent service (Bearer OIDC) to refresh
 * engagement metrics on a specific set of posts on demand. Hits each
 * platform's API live, writes the result back to Firestore (and the daily
 * metrics_history snapshot), and returns the fresh per-platform numbers.
 *
 * Body: { postIds: string[], force?: boolean }
 */

const MAX_POSTS_PER_CALL = 25;

export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const params = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: { postIds?: unknown; force?: unknown };
  try {
    body = await request.json();
  } catch {
    // error-reporting: log-only — the request body is client-supplied; a
    // malformed one is answered, not reported
    return NextResponse.json({ error: 'Expected JSON body with postIds[]' }, { status: 400 });
  }

  // Opt-out of the 15-minute on-demand floor. Off by default: the floor is
  // what stops an agent spending a day's LinkedIn quota in one chat turn.
  const force = body.force === true;
  const rawIds = Array.isArray(body.postIds) ? body.postIds : [];
  const postIds: string[] = [];
  for (const id of rawIds) {
    if (typeof id === 'string' && id.length > 0) postIds.push(id);
  }
  if (postIds.length === 0) {
    return NextResponse.json({ error: 'postIds[] is required and must contain at least one ID' }, { status: 400 });
  }
  if (postIds.length > MAX_POSTS_PER_CALL) {
    return NextResponse.json(
      { error: `Up to ${MAX_POSTS_PER_CALL} posts per call. Got ${postIds.length}.` },
      { status: 400 },
    );
  }

  try {
    const result = await refreshPostsByIds(params.workspaceId, postIds, { force });
    return NextResponse.json(result);
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.refresh_post_metrics', {
      body: { error: error instanceof Error ? error.message : 'Failed to refresh metrics' },
      workspaceId: params.workspaceId,
    });
  }
}
