import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { CloudTasksService, type CampaignPostTaskPayload } from '@/services/cloud-tasks-service';
import { retryWithBackoff } from '@/lib/utils/retry';
import { deleteCampaignCache } from '@/lib/ai/shared-helpers';

const adminDb = getAdminDb();

/**
 * Verify request is from Cloud Tasks
 */
function verifyCloudTasksRequest(): boolean {
  const headersList = headers();
  const taskName = headersList.get('X-CloudTasks-TaskName');
  const queueName = headersList.get('X-CloudTasks-QueueName');

  return !!(taskName && queueName);
}

interface PlannedPost {
  scheduledFor: string;
  suggestedTime: string;
  platforms: string[];
  targetAudience: string[];
  postFocus?: string;
  goal?: string;
  voice?: string;
  primaryPurpose?: string;
  toneOfVoice?: string;
  additionalInstructions?: string;
  includeImage?: boolean;
  imageInstructions?: string;
  optimizePerPlatform?: boolean;
}

/**
 * POST /api/tasks/campaigns/[campaignId]/posts
 *
 * Cloud Tasks handler for campaign post generation.
 * Uses chain-based orchestration - each task schedules the next one.
 * This endpoint is called by Cloud Tasks, not directly by clients.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: { campaignId: string } }
) {
  const campaignId = params.campaignId;

  try {
    // Verify request is from Cloud Tasks
    if (!verifyCloudTasksRequest()) {
      return NextResponse.json(
        { error: 'Unauthorized - must be called from Cloud Tasks' },
        { status: 401 }
      );
    }

    const payload: CampaignPostTaskPayload = await request.json();
    const { userId, workspaceId, postIndex, totalPosts, remainingIndices } = payload;

    // Validate required fields
    if (!userId || !workspaceId || !campaignId || typeof postIndex !== 'number') {
      // Return 400 for validation errors - no retry
      return NextResponse.json(
        { error: 'Missing required fields' },
        { status: 400 }
      );
    }

    console.log(`[Campaign Posts Task] Generating post ${totalPosts - remainingIndices.length}/${totalPosts} for campaign ${campaignId}`);

    // Fetch the campaign plan
    const planDoc = await adminDb.collection('campaign_plans').doc(campaignId).get();
    if (!planDoc.exists) {
      // Return 400 for not found - no retry (permanent error)
      await updateCampaignStatus(campaignId, 'failed', 'Campaign plan not found');
      return NextResponse.json(
        { error: 'Campaign plan not found' },
        { status: 400 }
      );
    }

    const planData = planDoc.data();
    const plan = planData?.plan;

    if (!plan || !plan.posts || plan.posts.length === 0) {
      await updateCampaignStatus(campaignId, 'failed', 'Campaign plan has no posts');
      return NextResponse.json(
        { error: 'Campaign plan has no posts' },
        { status: 400 }
      );
    }

    // Validate post index
    if (postIndex < 0 || postIndex >= plan.posts.length) {
      await updateCampaignStatus(campaignId, 'failed', `Invalid post index: ${postIndex}`);
      return NextResponse.json(
        { error: `Invalid post index: ${postIndex}. Plan has ${plan.posts.length} posts.` },
        { status: 400 }
      );
    }

    const planPost = plan.posts[postIndex] as PlannedPost;

    // Update progress to show we're generating this post
    await adminDb.collection('campaigns').doc(campaignId).update({
      postGenerationStatus: 'generating',
      postGenerationProgress: {
        current: totalPosts - remainingIndices.length,
        total: totalPosts,
      },
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // Build base URL for internal API calls
    const port = process.env.PORT || '3000';
    const baseUrl = `http://localhost:${port}`;

    // Check if there's a context cache for this campaign batch
    const campaignDoc = await adminDb.collection('campaigns').doc(campaignId).get();
    const contextCacheName = campaignDoc.data()?.contextCacheName || null;

    // Call the internal generate-post endpoint with retry
    const generateResponse = await retryWithBackoff(
      async () => {
        const response = await fetch(
          `${baseUrl}/api/ai/campaigns/${campaignId}/generate-post`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Internal-User-Id': userId, // Pass userId for internal auth
            },
            body: JSON.stringify({
              userId,
              workspaceId,
              planPost,
              postIndex,
              contextCacheName, // Pass cache name for explicit caching
            }),
          }
        );

        if (!response.ok) {
          const error = await response.json().catch(() => ({ error: 'Unknown error' }));
          throw new Error(error.error || error.message || error.details || 'Failed to generate post');
        }

        return response;
      },
      {
        maxRetries: 3,
        initialDelayMs: 2000,
        maxDelayMs: 30000,
        backoffMultiplier: 2,
        retryableErrors: (error: unknown) => {
          if (error instanceof Error) {
            const message = error.message.toLowerCase();
            return (
              message.includes('429') ||
              message.includes('rate limit') ||
              message.includes('resource exhausted') ||
              message.includes('too many requests') ||
              message.includes('500') ||
              message.includes('502') ||
              message.includes('503') ||
              message.includes('service unavailable')
            );
          }
          return false;
        },
      }
    );

    const result = await generateResponse.json();
    console.log(`[Campaign Posts Task] Successfully generated post ${totalPosts - remainingIndices.length}/${totalPosts} for campaign ${campaignId}`);

    // Chain to next post if there are remaining indices
    if (remainingIndices.length > 0) {
      const nextPayload: CampaignPostTaskPayload = {
        campaignId,
        userId,
        workspaceId,
        postIndex: remainingIndices[0],
        totalPosts,
        remainingIndices: remainingIndices.slice(1),
      };

      try {
        const nextTaskName = await CloudTasksService.scheduleCampaignPostGeneration(nextPayload, 10);
        console.log(`[Campaign Posts Task] Chained to next post: ${totalPosts - remainingIndices.length + 1}/${totalPosts}, task: ${nextTaskName}`);
      } catch (chainError) {
        console.error('[Campaign Posts Task] Failed to chain to next post:', chainError);
        // Update campaign status to indicate partial failure
        await updateCampaignStatus(
          campaignId,
          'failed',
          `Failed to schedule next post (${remainingIndices[0] + 1}): ${chainError instanceof Error ? chainError.message : 'Unknown error'}`
        );
        // Return 500 to indicate failure, but the current post was generated
        return NextResponse.json(
          {
            success: true,
            postGenerated: true,
            chainFailed: true,
            error: 'Failed to chain to next post',
          },
          { status: 500 }
        );
      }

      // Update progress
      await adminDb.collection('campaigns').doc(campaignId).update({
        postGenerationProgress: {
          current: totalPosts - remainingIndices.length + 1,
          total: totalPosts,
        },
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    } else {
      // This was the last post - update campaign status to completed
      await adminDb.collection('campaigns').doc(campaignId).update({
        postGenerationStatus: 'completed',
        postGenerationError: null,
        postGenerationProgress: {
          current: totalPosts,
          total: totalPosts,
        },
        status: 'in_review', // Move campaign to in_review
        contextCacheName: null, // Clear cache reference
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      // Clean up the explicit context cache (best-effort)
      if (contextCacheName) {
        deleteCampaignCache(contextCacheName).catch(() => {});
      }

      console.log(`[Campaign Posts Task] Completed all ${totalPosts} posts for campaign ${campaignId}`);
    }

    return NextResponse.json({
      success: true,
      postId: result.postId,
      postIndex,
      remainingPosts: remainingIndices.length,
    });

  } catch (error) {
    console.error(`[Campaign Posts Task] Error generating post for campaign ${campaignId}:`, error);

    // Update campaign status to 'failed'
    await updateCampaignStatus(
      campaignId,
      'failed',
      error instanceof Error ? error.message : 'Failed to generate post'
    );

    // Return 500 for transient errors - Cloud Tasks will retry
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to generate post' },
      { status: 500 }
    );
  }
}

/**
 * Helper to update campaign status
 */
async function updateCampaignStatus(
  campaignId: string,
  status: 'pending' | 'generating' | 'completed' | 'failed',
  error: string | null = null
): Promise<void> {
  try {
    await adminDb.collection('campaigns').doc(campaignId).update({
      postGenerationStatus: status,
      postGenerationError: error,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  } catch (updateError) {
    console.error('[Campaign Posts Task] Error updating campaign status:', updateError);
  }
}
