import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { verifyAuthAndSubscription } from '@/lib/api-auth';

const adminDb = getAdminDb();

export async function DELETE(request: NextRequest) {
  try {
    // Verify authentication
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }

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
    
    // Prevent deletion of published or failed posts
    const postStatus = postData?.status;
    if (postStatus === 'published' || postStatus === 'failed') {
      return NextResponse.json(
        { error: 'Cannot delete posts that have been published or failed' },
        { status: 403 }
      );
    }
    
    // Check if any platform has been published or failed
    const platformStatus = postData?.platformStatus;
    if (platformStatus) {
      const platformStatuses = Object.values(platformStatus);
      const hasPublished = platformStatuses.some((status: unknown) => {
        if (status === 'success') return true;
        if (typeof status === 'object' && status !== null && 'status' in status) {
          return status.status === 'success';
        }
        return false;
      });
      const hasFailed = platformStatuses.some((status: unknown) => {
        if (status === 'failed') return true;
        if (typeof status === 'object' && status !== null && 'status' in status) {
          return status.status === 'failed';
        }
        return false;
      });
      
      if (hasPublished || hasFailed) {
        return NextResponse.json(
          { error: 'Cannot delete posts that have been published or failed' },
          { status: 403 }
        );
      }
    }
    
    // Cancel Cloud Tasks if they exist (handle both old single task and new multiple tasks)
    const cloudTaskNames = postData?.cloudTaskNames;
    const legacyCloudTaskName = postData?.cloudTaskName;
    
    if (cloudTaskNames) {
      // New format: multiple tasks per platform
      await CloudTasksService.cancelScheduledPostTasks(cloudTaskNames);
    } else if (legacyCloudTaskName) {
      // Legacy format: single task
      await CloudTasksService.cancelScheduledPost(legacyCloudTaskName);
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

