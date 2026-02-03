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
    const { toApprove, toKeepAsDraft, toDiscard } = body;

    // Use authenticated user ID instead of body parameter
    const userId = authenticatedUserId;

    if ((!toApprove || !Array.isArray(toApprove)) && 
        (!toKeepAsDraft || !Array.isArray(toKeepAsDraft)) && 
        (!toDiscard || !Array.isArray(toDiscard))) {
      return NextResponse.json(
        { error: 'At least one of toApprove, toKeepAsDraft, or toDiscard arrays is required' },
        { status: 400 }
      );
    }

    const results: {
      approved: { postId: string; success: boolean; error?: string; warning?: string }[];
      keptAsDraft: { postId: string; success: boolean; error?: string }[];
      discarded: { postId: string; success: boolean; error?: string }[];
    } = {
      approved: [],
      keptAsDraft: [],
      discarded: []
    };

    // Capture campaignId BEFORE processing (especially before deleting posts)
    // This is important because discarded posts are deleted and can't be queried after
    let campaignId: string | null = null;
    const firstPostId = toApprove?.[0] || toKeepAsDraft?.[0] || toDiscard?.[0];
    if (firstPostId) {
      const firstPostDoc = await adminDb.collection('posts').doc(firstPostId).get();
      campaignId = firstPostDoc.data()?.campaignId || null;
    }

    // Process approved posts: schedule them
    if (toApprove && Array.isArray(toApprove) && toApprove.length > 0) {
      for (const postId of toApprove) {
        try {
          const postDoc = await adminDb.collection('posts').doc(postId).get();
          
          if (!postDoc.exists) {
            results.approved.push({
              postId,
              success: false,
              error: 'Post not found',
            });
            continue;
          }

          const postData = postDoc.data();

          // Verify post is in draft status
          if (postData?.status !== 'draft') {
            results.approved.push({
              postId,
              success: false,
              error: `Post is not in draft status (current: ${postData?.status})`,
            });
            continue;
          }

          // Get the scheduled date
          const scheduledFor = postData?.scheduledFor?.toDate?.() || new Date(postData?.scheduledFor);
          
          if (!scheduledFor || isNaN(new Date(scheduledFor).getTime())) {
            results.approved.push({
              postId,
              success: false,
              error: 'Invalid scheduledFor date',
            });
            continue;
          }

          const scheduledDate = new Date(scheduledFor);

          // Reject posts scheduled in the past
          if (scheduledDate <= new Date()) {
            results.approved.push({
              postId,
              success: false,
              error: 'Cannot approve a post with a scheduled time in the past. Please reschedule it first.',
            });
            continue;
          }

          // Cloud Tasks does not permit creating tasks more than 30 days from today
          // Validate that scheduled date is not more than 30 days in the future
          const maxDate = new Date();
          maxDate.setDate(maxDate.getDate() + 30);
          const isTooFarInFuture = scheduledDate > maxDate;

          // Cancel any existing Cloud Tasks before creating new ones
          // This handles the case where a post was previously scheduled, then edited, then approved again
          const existingCloudTaskNames = postData?.cloudTaskNames;
          const legacyCloudTaskName = postData?.cloudTaskName;

          if (existingCloudTaskNames) {
            // New format: multiple tasks per platform
            try {
              await CloudTasksService.cancelScheduledPostTasks(existingCloudTaskNames);
            } catch (cancelError) {
              console.warn(`Warning: Failed to cancel existing tasks for post ${postId}:`, cancelError);
              // Continue anyway - we'll create new tasks
            }
          } else if (legacyCloudTaskName) {
            // Legacy format: single task
            try {
              await CloudTasksService.cancelScheduledPost(legacyCloudTaskName);
            } catch (cancelError) {
              console.warn(`Warning: Failed to cancel existing legacy task for post ${postId}:`, cancelError);
              // Continue anyway - we'll create new tasks
            }
          }

          // If date is too far in the future, still update status to 'scheduled'
          // but skip Cloud Task creation (task will be created closer to the date)
          if (isTooFarInFuture) {
            await postDoc.ref.update({
              status: 'scheduled',
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
              updatedBy: userId,
            });

            results.approved.push({
              postId,
              success: true,
              warning: 'Scheduled time is more than 30 days in the future. Post was approved but the publishing task will be created closer to the date.',
            });
            continue;
          }

          // Schedule the Cloud Tasks (one per platform) with the updated scheduled date
          const platforms = postData?.platforms || [];
          let taskNames: { [platform: string]: string } | undefined;
          try {
            taskNames = await CloudTasksService.schedulePost(postId, scheduledDate, platforms);
          } catch (taskError) {
            console.error(`Error creating Cloud Task for post ${postId}:`, taskError);
            results.approved.push({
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

          results.approved.push({
            postId,
            success: true,
          });
        } catch (error) {
          console.error(`Error processing approved post ${postId}:`, error);
          results.approved.push({
            postId,
            success: false,
            error: error instanceof Error ? error.message : 'Unknown error',
          });
        }
      }
    }

    // Process drafts: keep them as-is (no action needed, but we'll verify they exist)
    if (toKeepAsDraft && Array.isArray(toKeepAsDraft) && toKeepAsDraft.length > 0) {
      for (const postId of toKeepAsDraft) {
        try {
          const postDoc = await adminDb.collection('posts').doc(postId).get();
          
          if (!postDoc.exists) {
            results.keptAsDraft.push({
              postId,
              success: false,
              error: 'Post not found',
            });
            continue;
          }

          const postData = postDoc.data();

          // Verify post is in draft status
          if (postData?.status !== 'draft') {
            // If it's not draft, we'll still consider it successful since the goal is to keep it as draft
            // But we'll log a warning
            console.warn(`Post ${postId} is not in draft status (current: ${postData?.status}), but keeping as requested`);
          }

          // Post already exists as draft, no action needed
          results.keptAsDraft.push({
            postId,
            success: true,
          });
        } catch (error) {
          console.error(`Error processing draft post ${postId}:`, error);
          results.keptAsDraft.push({
            postId,
            success: false,
            error: error instanceof Error ? error.message : 'Unknown error',
          });
        }
      }
    }

    // Process discarded posts: delete them
    if (toDiscard && Array.isArray(toDiscard) && toDiscard.length > 0) {
      for (const postId of toDiscard) {
        try {
          const postDoc = await adminDb.collection('posts').doc(postId).get();
          
          if (!postDoc.exists) {
            results.discarded.push({
              postId,
              success: false,
              error: 'Post not found',
            });
            continue;
          }

          const postData = postDoc.data();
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
          await postDoc.ref.delete();

          results.discarded.push({
            postId,
            success: true,
          });
        } catch (error) {
          console.error(`Error processing discarded post ${postId}:`, error);
          results.discarded.push({
            postId,
            success: false,
            error: error instanceof Error ? error.message : 'Unknown error',
          });
        }
      }
    }

    const approvedCount = results.approved.filter(r => r.success).length;
    const keptAsDraftCount = results.keptAsDraft.filter(r => r.success).length;
    const discardedCount = results.discarded.filter(r => r.success).length;
    const totalSuccess = approvedCount + keptAsDraftCount + discardedCount;
    const totalFailure = (results.approved.length - approvedCount) +
                         (results.keptAsDraft.length - keptAsDraftCount) +
                         (results.discarded.length - discardedCount);

    // Mark review as completed and update campaign status if we have a campaignId and at least one decision was successfully processed
    // Note: campaignId was captured at the start before any posts were deleted
    if (campaignId && totalSuccess > 0) {
      try {
        const campaignDoc = await adminDb.collection('campaigns').doc(campaignId).get();
        if (campaignDoc.exists) {
          const campaignData = campaignDoc.data();
          const now = new Date();

          // Check if all posts were discarded (no approved, no kept-as-draft)
          const allPostsDiscarded = approvedCount === 0 && keptAsDraftCount === 0 && discardedCount > 0;

          // Determine new status based on campaign dates and whether posts remain
          let newStatus: 'scheduled' | 'running' | 'completed' = 'scheduled';

          if (allPostsDiscarded) {
            // If all posts were discarded, campaign is effectively completed/cancelled
            newStatus = 'completed';
          } else if (campaignData?.startDate && campaignData?.endDate) {
            const startDate = campaignData.startDate.toDate ? campaignData.startDate.toDate() : new Date(campaignData.startDate);
            const endDate = campaignData.endDate.toDate ? campaignData.endDate.toDate() : new Date(campaignData.endDate);

            if (now >= startDate && now <= endDate) {
              newStatus = 'running';
            } else if (now > endDate) {
              newStatus = 'completed';
            } else {
              newStatus = 'scheduled';
            }
          }

          await adminDb.collection('campaigns').doc(campaignId).update({
            reviewCompletedAt: admin.firestore.FieldValue.serverTimestamp(),
            status: newStatus,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        }
      } catch (error) {
        console.error(`Error updating campaign ${campaignId} review completion:`, error);
        // Don't fail the whole request if campaign update fails
      }
    }

    const messageParts: string[] = [];
    if (approvedCount > 0) messageParts.push(`${approvedCount} approved`);
    if (keptAsDraftCount > 0) messageParts.push(`${keptAsDraftCount} kept as draft`);
    if (discardedCount > 0) messageParts.push(`${discardedCount} discarded`);
    
    const message = messageParts.length > 0 
      ? `Review completed: ${messageParts.join(', ')}`
      : 'Review completed';

    return NextResponse.json({
      success: totalSuccess > 0,
      message: message + (totalFailure > 0 ? `, ${totalFailure} failed` : ''),
      results,
      approvedCount,
      keptAsDraftCount,
      discardedCount,
      totalSuccess,
      totalFailure,
    });

  } catch (error) {
    console.error('Error finishing review:', error);
    return NextResponse.json(
      { 
        error: 'Failed to finish review',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}




