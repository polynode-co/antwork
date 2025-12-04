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

        // Verify post is in draft status
        if (postData?.status !== 'draft') {
          results.push({
            postId,
            success: false,
            error: `Post is not in draft status (current: ${postData?.status})`,
          });
          continue;
        }

        // Get the scheduled date
        const scheduledFor = postData?.scheduledFor?.toDate?.() || new Date(postData?.scheduledFor);
        
        if (!scheduledFor || isNaN(new Date(scheduledFor).getTime())) {
          results.push({
            postId,
            success: false,
            error: 'Invalid scheduledFor date',
          });
          continue;
        }

        const scheduledDate = new Date(scheduledFor);

        // Check if scheduled time is in the future
        if (scheduledDate <= new Date()) {
          results.push({
            postId,
            success: false,
            error: 'Scheduled time must be in the future',
          });
          continue;
        }

        // Cloud Tasks does not permit creating tasks more than 30 days from today
        // Validate that scheduled date is not more than 30 days in the future
        const maxDate = new Date();
        maxDate.setDate(maxDate.getDate() + 30);
        if (scheduledDate > maxDate) {
          results.push({
            postId,
            success: false,
            error: 'Posts cannot be scheduled more than 30 days in the future',
          });
          continue;
        }

        // Schedule the Cloud Tasks (one per platform)
        const platforms = postData?.platforms || [];
        let taskNames: { [platform: string]: string } | undefined;
        try {
          taskNames = await CloudTasksService.schedulePost(postId, scheduledDate, platforms);
        } catch (taskError) {
          console.error(`Error creating Cloud Task for post ${postId}:`, taskError);
          results.push({
            postId,
            success: false,
            error: `Failed to schedule task: ${taskError instanceof Error ? taskError.message : 'Unknown error'}`,
          });
          continue;
        }

        // Update the post to scheduled status
        await postDoc.ref.update({
          status: 'scheduled',
          cloudTaskNames: taskNames,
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
      message: `Approved ${successCount} post(s)${failureCount > 0 ? `, ${failureCount} failed` : ''}`,
      results,
      successCount,
      failureCount,
    });

  } catch (error) {
    console.error('Error approving posts:', error);
    return NextResponse.json(
      { 
        error: 'Failed to approve posts',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}

