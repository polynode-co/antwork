import { NextRequest, NextResponse } from 'next/server';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { deletePostWithCascade } from '@/lib/posts/delete-post';

export async function DELETE(request: NextRequest) {
  try {
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }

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
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    console.error('Error deleting post:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    const status = message === 'Post not found' ? 404 : 500;
    return NextResponse.json(
      {
        error: message === 'Post not found' ? 'Post not found' : 'Failed to delete post',
        details: message,
      },
      { status }
    );
  }
}
