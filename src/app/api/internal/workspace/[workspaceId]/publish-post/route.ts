import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { serverErrorResponse } from '@/lib/api-error';

const adminDb = getAdminDb();

/**
 * POST /api/internal/workspace/[workspaceId]/publish-post
 *
 * Internal endpoint called by the agent service (OIDC auth) to publish a post immediately.
 * Creates Cloud Tasks that execute publishing to each platform.
 *
 * Body: { postId: string }
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const params = await props.params;
  // Basic auth check (OIDC token from agent service)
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

    const postData = postDoc.data()!;
    if (postData.workspaceId !== params.workspaceId) {
      return NextResponse.json({ error: 'Post does not belong to this workspace' }, { status: 403 });
    }

    if (postData.status === 'published') {
      return NextResponse.json({ error: 'Post is already published' }, { status: 400 });
    }

    const platform = postData.platform as string | undefined;
    if (!platform) {
      return NextResponse.json({ error: 'Post is not bound to a platform' }, { status: 400 });
    }

    // Schedule immediate publish via Cloud Tasks (single-account: one task).
    const cloudTaskName = await CloudTasksService.schedulePost(
      postId,
      new Date(),
      platform,
      true, // publishNow
    );

    await adminDb.collection('posts').doc(postId).update({
      status: 'scheduled',
      scheduledFor: new Date(),
      cloudTaskName,
      updatedAt: new Date(),
    });

    return NextResponse.json({
      success: true,
      postId,
      platform,
      message: 'Post queued for immediate publishing',
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.publish_post', {
      body: { error: 'Failed to publish post' },
      workspaceId: params.workspaceId,
    });
  }
}
