import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';

const adminDb = getAdminDb();

/**
 * POST /api/internal/workspace/[workspaceId]/publish-post
 *
 * Internal endpoint called by the agent service (OIDC auth) to publish a post immediately.
 * Creates Cloud Tasks that execute publishing to each platform.
 *
 * Body: { postId: string }
 */
export async function POST(
  request: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  // Basic auth check (OIDC token from agent service)
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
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

    const postData = postDoc.data()!;
    if (postData.workspaceId !== params.workspaceId) {
      return NextResponse.json({ error: 'Post does not belong to this workspace' }, { status: 403 });
    }

    if (postData.status === 'published') {
      return NextResponse.json({ error: 'Post is already published' }, { status: 400 });
    }

    const platforms = postData.platforms || [];
    if (platforms.length === 0) {
      return NextResponse.json({ error: 'No platforms specified on this post' }, { status: 400 });
    }

    // Schedule immediate publish via Cloud Tasks
    const cloudTaskNames = await CloudTasksService.schedulePost(
      postId,
      new Date(), // now
      platforms,
      true // publishNow
    );

    // Update post status and Cloud Task names
    await adminDb.collection('posts').doc(postId).update({
      status: 'scheduled',
      scheduledFor: new Date(),
      cloudTaskNames,
      updatedAt: new Date(),
    });

    return NextResponse.json({
      success: true,
      postId,
      platforms,
      message: 'Post queued for immediate publishing',
    });
  } catch (error) {
    console.error('[internal/publish-post] Error:', error);
    return NextResponse.json(
      { error: 'Failed to publish post' },
      { status: 500 }
    );
  }
}
