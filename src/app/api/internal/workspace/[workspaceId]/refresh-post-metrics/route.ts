import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { refreshPostsByIds } from '@/lib/services/metrics-refresh-service';

/**
 * POST /api/internal/workspace/[workspaceId]/refresh-post-metrics
 *
 * Internal endpoint called by the agent service (Bearer OIDC) to refresh
 * engagement metrics on a specific set of posts on demand. Hits each
 * platform's API live, writes the result back to Firestore (and the daily
 * metrics_history snapshot), and returns the fresh per-platform numbers.
 *
 * Body: { postIds: string[] }
 */

const MAX_POSTS_PER_CALL = 25;

export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const params = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: { postIds?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Expected JSON body with postIds[]' }, { status: 400 });
  }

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
    const result = await refreshPostsByIds(params.workspaceId, postIds);
    return NextResponse.json(result);
  } catch (error) {
    console.error('[internal/refresh-post-metrics] Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to refresh metrics' },
      { status: 500 },
    );
  }
}
