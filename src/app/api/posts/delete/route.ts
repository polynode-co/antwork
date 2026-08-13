import { NextRequest, NextResponse } from 'next/server';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { deletePostWithCascade } from '@/lib/posts/delete-post';
import { serverErrorResponse } from '@/lib/api-error';

export async function DELETE(request: NextRequest) {
  try {
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }

    // error-reporting: log-only — the body of a non-OK response may not be JSON;
    // the empty object feeds the message fallback below
    const body = await request.json().catch(() => ({}));
    const { searchParams } = new URL(request.url);
    const postId = body.postId || searchParams.get('postId');

    if (!postId) {
      return NextResponse.json({ error: 'Post ID is required' }, { status: 400 });
    }

    const result = await deletePostWithCascade(postId, {
      deleteFromPlatforms: body.deleteFromPlatforms,
      preserveAnalytics: body.preserveAnalytics,
      userId: authResult.userId,
      requireMembership: true,
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    // 404 and 403 are outcomes, not defects: the post is gone, or it is not
    // yours. Only the 500 branch names a line of our code anyone would change.
    if (message === 'Post not found' || message === 'Unauthorized') {
      console.error('Error deleting post:', message);
      return NextResponse.json(
        {
          error: message === 'Post not found' ? 'Post not found' : 'Forbidden',
          details: message,
        },
        { status: message === 'Post not found' ? 404 : 403 }
      );
    }
    return serverErrorResponse(error, 'api.posts.delete', {
      body: { error: 'Failed to delete post', details: message },
    });
  }
}
