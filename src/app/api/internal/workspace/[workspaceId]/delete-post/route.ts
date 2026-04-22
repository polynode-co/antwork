import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { deletePostWithCascade } from '@/lib/posts/delete-post';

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
 *   userId?: string,
 * }
 */
export async function POST(
  request: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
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
    console.error('[internal/delete-post] Error:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    const status = message === 'Post not found' ? 404 : 500;
    return NextResponse.json(
      { error: message === 'Post not found' ? 'Post not found' : 'Failed to delete post' },
      { status }
    );
  }
}
