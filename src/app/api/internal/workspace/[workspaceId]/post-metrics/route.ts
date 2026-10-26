import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { postMetricCells } from '@/lib/metrics/post-metric-cells';
import type { ScheduledPost } from '@/types/database';

const adminDb = getAdminDb();

/**
 * POST /api/internal/workspace/[workspaceId]/post-metrics
 *
 * One post's engagement, as `MetricCell`s (`postMetricCells`).
 *
 * The interpretation has to happen here and nowhere else. `buildMetricCells`
 * is the single place a stored value becomes a displayable one — the guarantee
 * that no surface renders a fabricated zero holds precisely because there is
 * one implementation of it. The agent service is Python and cannot import it,
 * so `get_post` asks this route and hands the model cells rather than raw
 * counters, each already marked `measured` or not.
 *
 * Body: { postId: string }
 */
export async function POST(
  request: NextRequest,
  props: { params: Promise<{ workspaceId: string }> },
) {
  const params = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { postId } = await request.json();
    if (!postId) {
      return NextResponse.json({ error: 'postId is required' }, { status: 400 });
    }

    const postDoc = await adminDb.collection('posts').doc(postId).get();
    if (!postDoc.exists) {
      return NextResponse.json({ error: 'Post not found' }, { status: 404 });
    }

    const post = { id: postDoc.id, ...(postDoc.data() as Omit<ScheduledPost, 'id'>) };
    if (post.workspaceId !== params.workspaceId) {
      return NextResponse.json(
        { error: 'Post does not belong to this workspace' },
        { status: 403 },
      );
    }

    const cells = await postMetricCells(postId, post);
    if (!cells) {
      return NextResponse.json({ error: 'Post is not bound to a platform' }, { status: 400 });
    }
    return NextResponse.json(cells);
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.post_metrics', {
      body: { error: 'Failed to read post metrics' },
      workspaceId: params.workspaceId,
    });
  }
}

