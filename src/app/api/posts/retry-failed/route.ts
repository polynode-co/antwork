import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { verifyAuthAndSubscription } from '@/lib/api-auth';

const adminDb = getAdminDb();

/**
 * Retry all failed posts by rescheduling them for immediate publication
 */
export async function POST(request: NextRequest) {
  try {
    // Verify authentication
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const authenticatedUserId = authResult.userId;

    const { workspaceId, postIds } = await request.json();

    // Use authenticated user ID instead of body parameter
    const userId = authenticatedUserId;

    if (!postIds || !Array.isArray(postIds) || postIds.length === 0) {
      return NextResponse.json(
        { error: 'Post IDs array is required' },
        { status: 400 }
      );
    }

    const results: Array<{
      postId: string;
      success: boolean;
      error?: string;
    }> = [];

    // Set scheduled time to 1 minute from now for all retried posts
    const scheduledDateTime = new Date();
    scheduledDateTime.setMinutes(scheduledDateTime.getMinutes() + 1);

    // Cloud Tasks does not permit creating tasks more than 30 days from today
    const maxDate = new Date();
    maxDate.setDate(maxDate.getDate() + 30);
    if (scheduledDateTime > maxDate) {
      return NextResponse.json(
        { 
          error: 'Cannot schedule posts more than 30 days in the future',
          details: 'Cloud Tasks limitation'
        },
        { status: 400 }
      );
    }

    // Process each failed post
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

        // Verify post is in failed status
        if (postData?.status !== 'failed') {
          results.push({
            postId,
            success: false,
            error: `Post is not in failed status (current: ${postData?.status})`,
          });
          continue;
        }

        // If workspaceId is provided, verify the post belongs to the workspace
        if (workspaceId && postData?.workspaceId !== workspaceId) {
          results.push({
            postId,
            success: false,
            error: 'Post does not belong to the specified workspace',
          });
          continue;
        }

        // Get platforms from the post
        const platforms = postData?.platforms || [];
        if (platforms.length === 0) {
          results.push({
            postId,
            success: false,
            error: 'Post has no platforms specified',
          });
          continue;
        }

        // Clear platform status (remove failed status for all platforms)
        const updateData: Record<string, unknown> = {
          status: 'scheduled',
          scheduledFor: admin.firestore.Timestamp.fromDate(scheduledDateTime),
          platformStatus: admin.firestore.FieldValue.delete(), // Clear all platform statuses
          errorMessage: admin.firestore.FieldValue.delete(), // Clear any error messages
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedBy: userId,
        };

        // Cancel any existing Cloud Tasks (in case they still exist)
        const cloudTaskNames = postData?.cloudTaskNames;
        if (cloudTaskNames) {
          try {
            await CloudTasksService.cancelScheduledPostTasks(cloudTaskNames);
          } catch (cancelError) {
            console.warn(`Warning: Failed to cancel existing tasks for post ${postId}:`, cancelError);
            // Continue anyway - we'll create new tasks
          }
        }

        // Create new Cloud Tasks for the rescheduled post
        let taskNames: { [platform: string]: string } | undefined;
        try {
          taskNames = await CloudTasksService.schedulePost(postId, scheduledDateTime, platforms);
          updateData.cloudTaskNames = taskNames;
        } catch (taskError) {
          console.error(`Error creating Cloud Task for post ${postId}:`, taskError);
          results.push({
            postId,
            success: false,
            error: `Failed to schedule task: ${taskError instanceof Error ? taskError.message : 'Unknown error'}`,
          });
          continue;
        }

        // Update the post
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

    // Determine overall success
    const successCount = results.filter(r => r.success).length;
    const failureCount = results.filter(r => !r.success).length;

    return NextResponse.json({
      success: failureCount === 0,
      results,
      summary: {
        total: postIds.length,
        succeeded: successCount,
        failed: failureCount,
      },
    });

  } catch (error) {
    console.error('Error retrying failed posts:', error);
    return NextResponse.json(
      { 
        error: 'Failed to retry posts',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}
