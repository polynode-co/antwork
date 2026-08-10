import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import type { SocialAccount } from '@/types/database';
import { commentOnLinkedIn } from '@/lib/platforms/linkedin/commenter';
import { serverErrorResponse } from '@/lib/api-error';

const adminDb = getAdminDb();

/**
 * POST /api/internal/workspace/[workspaceId]/comment-post
 *
 * Internal endpoint called by the agent service (OIDC auth) to create a comment
 * on a LinkedIn post. Two targeting modes:
 *   - { postId }            → resolve the LinkedIn URN + publishing account from
 *                             an Antwork post (must already be published).
 *   - { postUrn, accountId} → comment on an explicit URN as a specific account.
 *
 * Body: {
 *   text: string,
 *   postId?: string,
 *   postUrn?: string,
 *   accountId?: string,
 *   parentCommentUrn?: string,  // nested reply
 * }
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const params = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { text, postId, postUrn, accountId, parentCommentUrn } = (await request.json()) as {
      text?: string;
      postId?: string;
      postUrn?: string;
      accountId?: string;
      parentCommentUrn?: string;
    };

    if (!text || !text.trim()) {
      return NextResponse.json({ error: 'text is required' }, { status: 400 });
    }

    let resolvedUrn = postUrn;
    let resolvedAccountId = accountId;

    // Resolve target URN + account from an Antwork post when postId is given.
    if (postId) {
      const postDoc = await adminDb.collection('posts').doc(postId).get();
      if (!postDoc.exists) {
        return NextResponse.json({ error: 'Post not found' }, { status: 404 });
      }
      const postData = postDoc.data()!;
      if (postData.workspaceId !== params.workspaceId) {
        return NextResponse.json({ error: 'Post does not belong to this workspace' }, { status: 403 });
      }
      if (postData.platform !== 'linkedin') {
        return NextResponse.json({ error: 'Commenting is only supported on LinkedIn posts' }, { status: 400 });
      }
      const linkedinStatus = (postData.platformStatus || {}).linkedin || {};
      resolvedUrn = linkedinStatus.postId;
      resolvedAccountId = resolvedAccountId || postData.accountId;
      if (!resolvedUrn) {
        return NextResponse.json(
          { error: 'Post has no LinkedIn URN yet — it must be published before you can comment on it.' },
          { status: 400 }
        );
      }
    }

    if (!resolvedUrn || !resolvedAccountId) {
      return NextResponse.json(
        { error: 'Provide either postId, or both postUrn and accountId.' },
        { status: 400 }
      );
    }

    // Load + scope the commenting account to this workspace.
    const accountDoc = await adminDb.collection('social_accounts').doc(resolvedAccountId).get();
    if (!accountDoc.exists) {
      return NextResponse.json({ error: 'Social account not found' }, { status: 404 });
    }
    const account = { id: accountDoc.id, ...accountDoc.data() } as SocialAccount;
    if (account.workspaceId !== params.workspaceId) {
      return NextResponse.json({ error: 'Account does not belong to workspace' }, { status: 403 });
    }
    if (account.platform !== 'linkedin') {
      return NextResponse.json({ error: 'Commenting is only supported on LinkedIn accounts' }, { status: 400 });
    }
    if (!account.isActive || !account.accessToken) {
      return NextResponse.json({ error: 'Account is inactive or has no token' }, { status: 400 });
    }

    const result = await commentOnLinkedIn(account, resolvedUrn, text, { parentCommentUrn });

    return NextResponse.json({ success: true, ...result, postUrn: resolvedUrn });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to create comment';
    return serverErrorResponse(error, 'api.internal.comment_post', {
      body: { error: message },
      workspaceId: params.workspaceId,
    });
  }
}
