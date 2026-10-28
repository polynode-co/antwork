import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { deletePostWithCascade } from '@/lib/posts/delete-post';
import { serverErrorResponse } from '@/lib/api-error';
import { internalActorRefusal } from '@/lib/mcp/internal-actor';

const adminDb = getAdminDb();

/**
 * POST /api/internal/workspace/[workspaceId]/delete-post
 *
 * Internal endpoint called by the agent service (OIDC auth) to delete a post.
 * Delegates to the shared `deletePostWithCascade` helper so behavior stays
 * identical to the public /api/posts/delete route (cascade cleanup, soft-delete
 * of published posts, optional platform-side deletion).
 *
 * Body: {
 *   postId: string,
 *   deleteFromPlatforms?: boolean | string[],
 *   preserveAnalytics?: boolean,
 *   userId: string,
 * }
 *
 * `userId` is the actor (the agent's name for it here), and must be a member
 * allowed to edit posts (`internalActorRefusal`: 403 `not_a_member`).
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const params = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { postId, deleteFromPlatforms, preserveAnalytics, userId } = body as {
      postId?: string;
      deleteFromPlatforms?: boolean | string[];
      preserveAnalytics?: boolean;
      userId?: string;
    };

    if (!postId) {
      return NextResponse.json({ error: 'postId is required' }, { status: 400 });
    }
    const actorRefusal = await internalActorRefusal(userId, params.workspaceId, 'edit_post');
    if (actorRefusal) return actorRefusal;

    // Enforce workspace scoping — the agent service must not be able to delete
    // posts outside the workspace it's acting on.
    const postRef = adminDb.collection('posts').doc(postId);
    const postDoc = await postRef.get();
    if (!postDoc.exists) {
      return NextResponse.json({ error: 'Post not found' }, { status: 404 });
    }
    if (postDoc.data()?.workspaceId !== params.workspaceId) {
      return NextResponse.json({ error: 'Post does not belong to this workspace' }, { status: 403 });
    }

    const result = await deletePostWithCascade(postId, {
      deleteFromPlatforms,
      preserveAnalytics,
      userId,
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    if (message === 'Post not found') {
      // Not a defect: the model asked to delete something that is not there.
      // Reporting it would file an issue whose only fix is "the user was wrong".
      console.error('[internal/delete-post] Post not found');
      return NextResponse.json({ error: 'Post not found' }, { status: 404 });
    }
    return serverErrorResponse(error, 'api.internal.delete_post', {
      body: { error: 'Failed to delete post' },
      workspaceId: params.workspaceId,
    });
  }
}
