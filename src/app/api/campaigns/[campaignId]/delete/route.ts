import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { verifyAuthAndSubscription } from '@/lib/api-auth';

const adminDb = getAdminDb();

export async function POST(
  request: NextRequest,
  { params }: { params: { campaignId: string } }
) {
  try {
    // Verify authentication
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }

    // Use authenticated user ID instead of body parameter
    const userId = authResult.userId;
    const campaignId = params.campaignId;

    // Get the campaign to verify ownership/membership
    const campaignDoc = await adminDb.collection('campaigns').doc(campaignId).get();
    
    if (!campaignDoc.exists) {
      return NextResponse.json(
        { error: 'Campaign not found' },
        { status: 404 }
      );
    }

    const campaignData = campaignDoc.data();
    
    // Verify user is a member or owner of the campaign OR a member of the workspace
    const isCampaignMember = campaignData?.members?.includes(userId);
    const isOwner = campaignData?.ownerId === userId;
    let isWorkspaceMember = false;
    
    if (campaignData?.workspaceId) {
      const workspaceDoc = await adminDb.collection('workspaces').doc(campaignData.workspaceId).get();
      const workspaceData = workspaceDoc.data();
      isWorkspaceMember = workspaceData?.members?.includes(userId) || false;
    }
    
    if (!isCampaignMember && !isOwner && !isWorkspaceMember) {
      return NextResponse.json(
        { error: 'Unauthorized: You are not authorized to delete this campaign' },
        { status: 403 }
      );
    }

    // Get all posts associated with this campaign
    const postsQuery = await adminDb
      .collection('posts')
      .where('campaignId', '==', campaignId)
      .get();

    let postsDeleted = 0;
    let tasksCancelled = 0;
    const errors: string[] = [];

    // Delete each post and cancel associated Cloud Tasks
    for (const postDoc of postsQuery.docs) {
      try {
        const postData = postDoc.data();
        // Cancel Cloud Tasks if they exist (handle both old single task and new multiple tasks)
        const cloudTaskNames = postData?.cloudTaskNames;
        const legacyCloudTaskName = postData?.cloudTaskName;
        
        if (cloudTaskNames) {
          // New format: multiple tasks per platform
          const cancelledCount = await CloudTasksService.cancelScheduledPostTasks(cloudTaskNames);
          tasksCancelled += cancelledCount;
        } else if (legacyCloudTaskName) {
          // Legacy format: single task
          const cancelled = await CloudTasksService.cancelScheduledPost(legacyCloudTaskName);
          if (cancelled) {
            tasksCancelled++;
          }
        }

        // Delete the post
        await postDoc.ref.delete();
        postsDeleted++;
      } catch (postError) {
        console.error(`Error deleting post ${postDoc.id}:`, postError);
        errors.push(`Failed to delete post ${postDoc.id}`);
      }
    }

    // Delete the campaign plan if it exists
    try {
      const planDoc = await adminDb.collection('campaign_plans').doc(campaignId).get();
      if (planDoc.exists) {
        await planDoc.ref.delete();
      }
    } catch (planError) {
      console.error(`Error deleting campaign plan ${campaignId}:`, planError);
      errors.push(`Failed to delete campaign plan`);
    }

    // Delete the campaign itself
    await campaignDoc.ref.delete();

    return NextResponse.json({
      success: true,
      campaignId,
      postsDeleted,
      tasksCancelled,
      errors: errors.length > 0 ? errors : undefined,
    });

  } catch (error) {
    console.error('Error deleting campaign:', error);
    return NextResponse.json(
      { 
        error: 'Failed to delete campaign',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}



