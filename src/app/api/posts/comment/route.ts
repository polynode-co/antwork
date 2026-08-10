import { NextRequest, NextResponse } from 'next/server';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { getAdminDb } from '@/lib/firebase-admin';
import type { SocialAccount } from '@/types/database';
import { commentOnLinkedIn } from '@/lib/platforms/linkedin/commenter';
import { serverErrorResponse } from '@/lib/api-error';

const adminDb = getAdminDb();

/**
 * POST /api/posts/comment
 *
 * Browser-facing endpoint to add a comment to a published LinkedIn post.
 * Resolves the LinkedIn URN + publishing account from the Antwork post, so the
 * client only needs to send { postId, text }. Auth is the user's Firebase ID
 * token; authorization is workspace membership on the post's workspace.
 *
 * Body: { postId: string, text: string, parentCommentUrn?: string }
 */
export async function POST(request: NextRequest) {
  const authResult = await verifyAuthAndSubscription(request);
  if (authResult instanceof NextResponse) {
    return authResult;
  }

  try {
    const { postId, text, parentCommentUrn } = (await request.json()) as {
      postId?: string;
      text?: string;
      parentCommentUrn?: string;
    };

    if (!postId || !text || !text.trim()) {
      return NextResponse.json({ error: 'postId and text are required' }, { status: 400 });
    }

    const postDoc = await adminDb.collection('posts').doc(postId).get();
    if (!postDoc.exists) {
      return NextResponse.json({ error: 'Post not found' }, { status: 404 });
    }
    const postData = postDoc.data()!;

    // Authorization: caller must be a member of the post's workspace.
    if (!(await isWorkspaceMember(authResult.userId, postData.workspaceId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    if (postData.platform !== 'linkedin') {
      return NextResponse.json(
        { error: 'Commenting is only supported on LinkedIn posts' },
        { status: 400 }
      );
    }

    const linkedinStatus = (postData.platformStatus || {}).linkedin;
    const postUrn =
      linkedinStatus && typeof linkedinStatus === 'object' && 'postId' in linkedinStatus
        ? (linkedinStatus as { postId?: string }).postId
        : undefined;
    const accountId = postData.accountId as string | undefined;

    if (!postUrn) {
      return NextResponse.json(
        { error: 'This post has no LinkedIn URN yet — it must be published before you can comment on it.' },
        { status: 400 }
      );
    }
    if (!accountId) {
      return NextResponse.json({ error: 'Post is not bound to a social account' }, { status: 400 });
    }

    const accountDoc = await adminDb.collection('social_accounts').doc(accountId).get();
    if (!accountDoc.exists) {
      return NextResponse.json({ error: 'Social account not found' }, { status: 404 });
    }
    const account = { id: accountDoc.id, ...accountDoc.data() } as SocialAccount;
    if (account.workspaceId !== postData.workspaceId) {
      return NextResponse.json({ error: 'Account does not belong to workspace' }, { status: 403 });
    }
    if (!account.isActive || !account.accessToken) {
      return NextResponse.json(
        { error: 'LinkedIn account is inactive or disconnected. Reconnect it in Settings > Social Connections.' },
        { status: 400 }
      );
    }

    const result = await commentOnLinkedIn(account, postUrn, text, { parentCommentUrn });
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to create comment';
    return serverErrorResponse(error, 'api.posts.comment', {
      body: { error: message },
    });
  }
}
