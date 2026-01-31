import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { Campaign } from '@/types/database';
import { checkAICredits } from '@/lib/quota-helpers';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { CloudTasksService } from '@/services/cloud-tasks-service';

const adminDb = getAdminDb();

/**
 * Validate campaign settings completeness
 * Only validates required fields that must be provided in the campaign create modal
 * Campaign plan endpoint uses ONLY campaign settings, not Brand DNA
 */
function validateCampaignSettings(campaign: Campaign & { id?: string }): string | null {
  const missing: string[] = []

  // Content Guidelines tone of voice is required from campaign settings
  const toneOfVoice = campaign?.settings?.toneOfVoice &&
    (Array.isArray(campaign.settings.toneOfVoice)
      ? campaign.settings.toneOfVoice.length > 0
      : !!campaign.settings.toneOfVoice)

  if (!toneOfVoice) {
    missing.push('Tone of Voice')
  }

  if (missing.length > 0) {
    return `Campaign settings incomplete. Please complete the following fields in the campaign: ${missing.join(', ')}`
  }

  return null
}

/**
 * POST /api/ai/campaigns/[campaignId]/plan
 *
 * Initiates campaign plan generation via Cloud Tasks.
 * This endpoint validates the request and queues a Cloud Task
 * for asynchronous plan generation.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: { campaignId: string } }
) {
  try {
    // Verify authentication and subscription
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult; // Return error response
    }
    const authenticatedUserId = authResult.userId;

    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: 'Invalid request body. Expected JSON with userId and workspaceId.' },
        { status: 400 }
      );
    }

    const { userId, workspaceId, platforms: requestedPlatforms, userLocale } = body || {};
    const campaignId = params.campaignId;

    // Validate required fields
    if (!userId || !workspaceId || !campaignId) {
      return NextResponse.json(
        { error: 'Missing required fields: userId, workspaceId, and campaignId are required' },
        { status: 400 }
      );
    }

    // Verify the authenticated user matches the userId in the body
    if (authenticatedUserId !== userId) {
      return NextResponse.json(
        { error: 'Unauthorized - User ID mismatch' },
        { status: 403 }
      );
    }

    // Fetch the campaign
    const campaignDoc = await adminDb.collection('campaigns').doc(campaignId).get();
    if (!campaignDoc.exists) {
      return NextResponse.json(
        { error: 'Campaign not found' },
        { status: 404 }
      );
    }

    const campaignData = campaignDoc.data();
    const campaign = {
      id: campaignDoc.id,
      ...campaignData,
    } as Campaign & { id: string };

    // Fetch brand DNA to validate it exists
    const brandDnaQuery = await adminDb
      .collection('brand_dna')
      .where('workspaceId', '==', workspaceId)
      .limit(1)
      .get();

    if (brandDnaQuery.empty) {
      return NextResponse.json(
        { error: 'Brand DNA not found' },
        { status: 404 }
      );
    }

    // Validate campaign settings completeness
    const campaignValidationError = validateCampaignSettings(campaign);
    if (campaignValidationError) {
      await adminDb.collection('campaigns').doc(campaignId).update({
        planGenerationStatus: 'failed',
        planGenerationError: campaignValidationError,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      return NextResponse.json(
        { error: campaignValidationError },
        { status: 400 }
      );
    }

    // Check AI credits before queueing (estimate 10 credits for campaign plan)
    try {
      await checkAICredits(userId, 10);
    } catch (error) {
      await adminDb.collection('campaigns').doc(campaignId).update({
        planGenerationStatus: 'failed',
        planGenerationError: error instanceof Error ? error.message : 'Insufficient AI credits',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      return NextResponse.json(
        { error: error instanceof Error ? error.message : 'Insufficient AI credits' },
        { status: 403 }
      );
    }

    // Update campaign status to 'pending' before queueing
    await adminDb.collection('campaigns').doc(campaignId).update({
      planGenerationStatus: 'pending',
      planGenerationError: null,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // Queue the plan generation task
    const taskName = await CloudTasksService.scheduleCampaignPlanGeneration({
      campaignId,
      userId,
      workspaceId,
      platforms: requestedPlatforms,
      userLocale, // Pass user's application language for plan content
    });

    // Update campaign with task name
    await adminDb.collection('campaigns').doc(campaignId).update({
      planGenerationTaskName: taskName,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    console.log(`[Campaign Plan] Queued plan generation task: ${taskName} for campaign ${campaignId}`);

    return NextResponse.json({
      success: true,
      taskName,
      message: 'Plan generation started. Check planGenerationStatus for progress.',
    });

  } catch (error) {
    console.error('Error queueing campaign plan generation:', error);

    // Update campaign status to 'failed'
    try {
      const campaignId = params.campaignId;
      await adminDb.collection('campaigns').doc(campaignId).update({
        planGenerationStatus: 'failed',
        planGenerationError: error instanceof Error ? error.message : 'Failed to start plan generation',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    } catch (updateError) {
      console.error('Error updating campaign status to failed:', updateError);
    }

    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to start plan generation' },
      { status: 500 }
    );
  }
}

// Timeout threshold for stuck generation (5 minutes)
const GENERATION_TIMEOUT_MS = 5 * 60 * 1000;

export async function GET(
  request: NextRequest,
  { params }: { params: { campaignId: string } }
) {
  try {
    const campaignId = params.campaignId;

    const planDoc = await adminDb.collection('campaign_plans').doc(campaignId).get();

    if (!planDoc.exists) {
      // Check if campaign is stuck in 'generating' status without a plan
      // This can happen if the API timed out before saving the plan
      try {
        const campaignDoc = await adminDb.collection('campaigns').doc(campaignId).get();
        if (campaignDoc.exists) {
          const campaignData = campaignDoc.data();
          const status = campaignData?.planGenerationStatus;
          const startedAt = campaignData?.planGenerationStartedAt;

          if (status === 'generating' || status === 'pending') {
            // Check if it's been stuck for too long
            let isStuck = false;
            if (startedAt) {
              const startTime = startedAt.toDate ? startedAt.toDate() : new Date(startedAt);
              const elapsed = Date.now() - startTime.getTime();
              isStuck = elapsed > GENERATION_TIMEOUT_MS;
            } else {
              // No start time recorded, consider it stuck after any reasonable time
              isStuck = true;
            }

            if (isStuck) {
              // Update status to failed since no plan was generated
              await adminDb.collection('campaigns').doc(campaignId).update({
                planGenerationStatus: 'failed',
                planGenerationError: 'Generation timed out. Please try again.',
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
              });
              console.log(`[Campaign Plan GET] Marked stuck campaign ${campaignId} as failed (no plan exists)`);

              return NextResponse.json(
                {
                  error: 'Campaign plan generation timed out. Please try again.',
                  timedOut: true,
                },
                { status: 408 }
              );
            }
          }
        }
      } catch (statusError) {
        console.error('Error checking stuck generation status:', statusError);
      }

      return NextResponse.json(
        { error: 'Campaign plan not found' },
        { status: 404 }
      );
    }

    const planData = planDoc.data();

    // Check if plan has been approved
    if (planData?.planApprovedAt) {
      // Return the plan data along with the approved status for read-only display
      return NextResponse.json(
        {
          error: 'Plan has already been approved',
          planApproved: true,
          planApprovedAt: planData.planApprovedAt.toDate ? planData.planApprovedAt.toDate().toISOString() : planData.planApprovedAt,
          plan: planData?.plan,
          postDecisions: planData?.postDecisions,
        },
        { status: 403 }
      );
    }

    // Validate and clean postDecisions to ensure only valid decisions are returned
    // Only include decisions for posts that exist in the plan
    let cleanedPostDecisions: Record<string, 'accept' | 'discard'> | null = null
    if (planData?.postDecisions && planData?.plan?.posts) {
      const posts = planData.plan.posts
      const rawDecisions = planData.postDecisions

      // Ensure postDecisions is an object
      if (typeof rawDecisions === 'object' && rawDecisions !== null && !Array.isArray(rawDecisions)) {
        cleanedPostDecisions = {}
        Object.entries(rawDecisions).forEach(([indexStr, decision]) => {
          // Skip if decision is null, undefined, or not a valid string
          if (!decision || typeof decision !== 'string') {
            return
          }

          const index = parseInt(indexStr, 10)
          // Only include if:
          // 1. Index is a valid integer
          // 2. Post exists at this index
          // 3. Decision value is valid ('accept' or 'discard')
          // 4. cleanedPostDecisions is not null (TypeScript guard)
          if (
            cleanedPostDecisions !== null &&
            !isNaN(index) &&
            Number.isInteger(index) &&
            index >= 0 &&
            Array.isArray(posts) &&
            index < posts.length &&
            (decision === 'accept' || decision === 'discard')
          ) {
            cleanedPostDecisions[indexStr] = decision as 'accept' | 'discard'
          }
        })

        // Set to null if no valid decisions found
        if (Object.keys(cleanedPostDecisions).length === 0) {
          cleanedPostDecisions = null
        }
      }
    }

    // Defensive fix: If plan exists but status is still 'generating', update it to 'completed'
    // This handles cases where the status update failed or was interrupted
    try {
      const campaignDoc = await adminDb.collection('campaigns').doc(campaignId).get();
      if (campaignDoc.exists) {
        const campaignData = campaignDoc.data();
        if (campaignData?.planGenerationStatus === 'generating' || campaignData?.planGenerationStatus === 'pending') {
          await adminDb.collection('campaigns').doc(campaignId).update({
            planGenerationStatus: 'completed',
            planGenerationError: null,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
          console.log(`[Campaign Plan GET] Fixed stale planGenerationStatus for campaign ${campaignId}`);
        }
      }
    } catch (statusError) {
      // Don't fail the request if status update fails, just log it
      console.error('Error fixing stale planGenerationStatus:', statusError);
    }

    return NextResponse.json({
      success: true,
      plan: planData?.plan,
      postDecisions: cleanedPostDecisions,
      createdAt: planData?.createdAt?.toDate ? planData.createdAt.toDate().toISOString() : planData?.createdAt,
      updatedAt: planData?.updatedAt?.toDate ? planData.updatedAt.toDate().toISOString() : planData?.updatedAt,
      planApprovedAt: planData?.planApprovedAt?.toDate ? planData.planApprovedAt.toDate().toISOString() : planData?.planApprovedAt,
    });
  } catch (error) {
    console.error('Error fetching campaign plan:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch campaign plan' },
      { status: 500 }
    );
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: { campaignId: string } }
) {
  try {
    const body = await request.json();
    const { plan, postDecisions } = body;
    const campaignId = params.campaignId;

    if (!plan) {
      return NextResponse.json(
        { error: 'Plan data is required' },
        { status: 400 }
      );
    }

    // Check if plan has been approved - don't allow updates after approval
    const planDoc = await adminDb.collection('campaign_plans').doc(campaignId).get();
    if (planDoc.exists && planDoc.data()?.planApprovedAt) {
      return NextResponse.json(
        { error: 'Plan has already been approved and cannot be modified' },
        { status: 403 }
      );
    }

    const updateData: {
      plan: typeof plan;
      updatedAt: admin.firestore.FieldValue;
      postDecisions?: typeof postDecisions | null;
    } = {
      plan,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }

    // Save postDecisions if provided
    // Validate and clean postDecisions to ensure only valid decisions for existing posts are saved
    if (postDecisions && typeof postDecisions === 'object' && !Array.isArray(postDecisions)) {
      const cleanedDecisions: Record<string, 'accept' | 'discard'> = {}
      const posts = plan?.posts || []

      Object.entries(postDecisions).forEach(([indexStr, decision]) => {
        // Skip if decision is null, undefined, or not a valid string
        if (!decision || typeof decision !== 'string') {
          return
        }

        const index = parseInt(indexStr, 10)
        // Only include if:
        // 1. Index is a valid integer
        // 2. Post exists at this index
        // 3. Decision value is valid ('accept' or 'discard')
        if (
          !isNaN(index) &&
          Number.isInteger(index) &&
          index >= 0 &&
          Array.isArray(posts) &&
          index < posts.length &&
          (decision === 'accept' || decision === 'discard')
        ) {
          cleanedDecisions[indexStr] = decision as 'accept' | 'discard'
        }
      })

      // Only save if there are valid decisions
      if (Object.keys(cleanedDecisions).length > 0) {
        updateData.postDecisions = cleanedDecisions
      } else {
        // If no valid decisions, explicitly set to null to clear stale data
        updateData.postDecisions = null
      }
    } else if (postDecisions === null || postDecisions === undefined) {
      // Explicitly clear postDecisions if null/undefined is passed
      updateData.postDecisions = null
    }

    await adminDb.collection('campaign_plans').doc(campaignId).set(updateData, { merge: true });

    return NextResponse.json({
      success: true,
      plan,
      postDecisions: postDecisions || null,
    });
  } catch (error) {
    console.error('Error updating campaign plan:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to update campaign plan' },
      { status: 500 }
    );
  }
}
