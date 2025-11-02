import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';

const adminDb = getAdminDb();

export async function DELETE(request: NextRequest) {
  try {
    // Try to get postId from request body first, then from query params as fallback
    const body = await request.json().catch(() => ({}));
    const { searchParams } = new URL(request.url);
    const postId = body.postId || searchParams.get('postId');

    if (!postId) {
      return NextResponse.json(
        { error: 'Post ID is required' },
        { status: 400 }
      );
    }

    // Get the post
    const postRef = adminDb.collection('posts').doc(postId);
    const postDoc = await postRef.get();

    if (!postDoc.exists) {
      return NextResponse.json(
        { error: 'Post not found' },
        { status: 404 }
      );
    }

    const postData = postDoc.data();
    const cloudTaskName = postData?.cloudTaskName;

    // Cancel the Cloud Task if it exists
    if (cloudTaskName) {
      const cancelled = await CloudTasksService.cancelScheduledPost(cloudTaskName);
      if (cancelled) {
        console.log(`Cancelled Cloud Task: ${cloudTaskName}`);
      }
      // If not cancelled (task didn't exist), that's fine - continue with deletion
    }

    // Delete the post
    await postRef.delete();

    return NextResponse.json({
      success: true,
      postId,
    });

  } catch (error) {
    console.error('Error deleting post:', error);
    return NextResponse.json(
      { 
        error: 'Failed to delete post',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}

