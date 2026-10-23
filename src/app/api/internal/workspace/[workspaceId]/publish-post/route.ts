import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { serverErrorResponse } from '@/lib/api-error';
import { publishPostById } from '@/lib/posts/publish-post';
import { agentSendRefusal } from '@/lib/posts/send-refusal-payload';

const adminDb = getAdminDb();

const PUBLISHED_MESSAGE =
  'This post is already published. Edits made after publishing do not change the live post; to publish again, create a new post.';

/**
 * POST /api/internal/workspace/[workspaceId]/publish-post
 *
 * Internal endpoint called by the agent service (OIDC auth) to publish a post immediately.
 * A thin caller of `publishPostById` (`src/lib/posts/publish-post.ts`), the
 * sequence `POST /api/v1/posts/{id}/publish` shares; this route keeps the
 * workspace check and the payloads the tools relay.
 *
 * Body: { postId: string, tiktokSettings?: object } — a TikTok post's choices,
 * as the user answered them in the chat (MCP `tiktok_settings`).
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const params = await props.params;
  // Basic auth check (OIDC token from agent service)
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { postId, tiktokSettings } = await request.json();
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

    const outcome = await publishPostById({
      postId,
      post: postData,
      workspaceId: params.workspaceId,
      surface: 'internal_publish',
      tiktokSettings,
    });
    if (!outcome.ok) return agentSendRefusal(outcome.refusal, postId, PUBLISHED_MESSAGE);
    const { platform } = outcome;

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
