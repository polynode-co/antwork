import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { verifyAuthAndSubscription } from '@/lib/api-auth';

const adminDb = getAdminDb();

export async function POST(request: NextRequest) {
  try {
    // Verify authentication
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const authenticatedUserId = authResult.userId;

    const body = await request.json();
    const { postIds } = body;

    // Use authenticated user ID instead of body parameter
    const userId = authenticatedUserId;

    if (!postIds || !Array.isArray(postIds) || postIds.length === 0) {
      return NextResponse.json(
        { error: 'postIds array is required' },
        { status: 400 }
      );
    }

    const results: Array<{
      postId: string;
      success: boolean;
      error?: string;
    }> = [];

    // Process each post
    for (const postId of postIds) {
      try {
        // Fetch the post
        const postDoc = await adminDb.collection('posts').doc(postId).get();
        
        if (!postDoc.exists) {
          results.push({
            postId,
            success: false,
            error: 'Post not found',
          });
          continue;
        }

        const postData = postDoc.data();

        // Verify post is in scheduled status (approved)
        if (postData?.status !== 'scheduled') {
          results.push({
            postId,
            success: false,
            error: `Post is not in scheduled status (current: ${postData?.status})`,
          });
          continue;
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

        // Update the post back to draft status
        const updateData: Record<string, unknown> = {
          status: 'draft',
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedBy: userId,
        };
        
        // Remove task names
        if (cloudTaskNames) {
          updateData.cloudTaskNames = admin.firestore.FieldValue.delete();
        }
        if (legacyCloudTaskName) {
          updateData.cloudTaskName = admin.firestore.FieldValue.delete();
        }
        
        await postDoc.ref.update(updateData);

        results.push({
          postId,
          success: true,
        });
      } catch (error) {
        console.error(`Error processing post ${postId}:`, error);
        results.push({
          postId,
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }

    const successCount = results.filter(r => r.success).length;
    const failureCount = results.filter(r => !r.success).length;

    return NextResponse.json({
      success: successCount > 0,
      message: `Disapproved ${successCount} post(s)${failureCount > 0 ? `, ${failureCount} failed` : ''}`,
      results,
      successCount,
      failureCount,
    });

  } catch (error) {
    console.error('Error disapproving posts:', error);
    return NextResponse.json(
      { 
        error: 'Failed to disapprove posts',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}

