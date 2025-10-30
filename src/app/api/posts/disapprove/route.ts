import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';

const adminDb = getAdminDb();

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { postIds, userId } = body;

    if (!postIds || !Array.isArray(postIds) || postIds.length === 0) {
      return NextResponse.json(
        { error: 'postIds array is required' },
        { status: 400 }
      );
    }

    if (!userId) {
      return NextResponse.json(
        { error: 'userId is required' },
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

        // Cancel the Cloud Task if it exists
        const cloudTaskName = postData?.cloudTaskName;
        if (cloudTaskName) {
          try {
            await CloudTasksService.cancelScheduledPost(cloudTaskName);
            console.log(`Cancelled Cloud Task: ${cloudTaskName}`);
          } catch (taskError) {
            // Log error but continue - task might have already been executed or deleted
            console.warn(`Error cancelling Cloud Task (continuing with disapproval): ${taskError}`);
            // Still continue with disapproval even if task cancel fails
          }
        }

        // Update the post back to draft status
        await postDoc.ref.update({
          status: 'draft',
          cloudTaskName: admin.firestore.FieldValue.delete(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedBy: userId,
        });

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

