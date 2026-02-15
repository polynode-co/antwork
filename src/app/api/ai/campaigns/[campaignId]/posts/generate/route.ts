import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { retryWithBackoff } from '@/lib/utils/retry';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { createCampaignCache, buildBrandContext, fetchWebsiteContent } from '@/lib/ai/shared-helpers';
import { BrandDNA } from '@/types/database';
import { firestoreCache } from '@/lib/cache/firestore-cache';

const adminDb = getAdminDb();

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
 * POST /api/ai/campaigns/[campaignId]/posts/generate
 *
 * Consolidated endpoint for generating campaign posts.
 * Supports both single post and batch generation.
 *
 * Request body options:
 * 1. Single post: { userId, workspaceId, postIndex: number }
 *    - Generates synchronously for immediate feedback
 * 2. Batch posts: { userId, workspaceId, postIndices: number[] }
 *    - Queues Cloud Tasks for asynchronous processing
 *    - Returns immediately after queueing
 *    - Client should use Firestore listeners to track progress
 */
export async function POST(
  request: NextRequest,
  { params }: { params: { campaignId: string } }
) {
  try {
    // Verify authentication and subscription
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const authenticatedUserId = authResult.userId;

    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: 'Invalid request body' },
        { status: 400 }
      );
    }

    const { userId, workspaceId, postIndex, postIndices } = body || {};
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

    // Determine if this is single or batch generation
    const isBatch = Array.isArray(postIndices) && postIndices.length > 0;
    const isSingle = typeof postIndex === 'number';

    if (!isBatch && !isSingle) {
      return NextResponse.json(
        { error: 'Missing required field: either postIndex (number) or postIndices (array) is required' },
        { status: 400 }
      );
    }

    // Fetch the campaign plan
    const planDoc = await adminDb.collection('campaign_plans').doc(campaignId).get();
    if (!planDoc.exists) {
      return NextResponse.json(
        { error: 'Campaign plan not found' },
        { status: 404 }
      );
    }

    const planData = planDoc.data();
    const plan = planData?.plan;

    if (!plan || !plan.posts || plan.posts.length === 0) {
      return NextResponse.json(
        { error: 'Campaign plan has no posts' },
        { status: 400 }
      );
    }

    // Build base URL for internal API calls
    const port = process.env.PORT || '3000';
    const baseUrl = `http://localhost:${port}`;

    // SINGLE POST GENERATION - Keep synchronous for immediate feedback
    if (isSingle) {
      // Validate post index
      if (postIndex < 0 || postIndex >= plan.posts.length) {
        return NextResponse.json(
          { error: `Invalid post index: ${postIndex}. Plan has ${plan.posts.length} posts.` },
          { status: 400 }
        );
      }

      const planPost = plan.posts[postIndex] as PlannedPost;

      // Call the internal generate-post endpoint with retry
      const generateResponse = await retryWithBackoff(
        async () => {
          const response = await fetch(
            `${baseUrl}/api/ai/campaigns/${campaignId}/generate-post`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': request.headers.get('Authorization') || '',
              },
              body: JSON.stringify({
                userId,
                workspaceId,
                planPost,
                postIndex,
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
      return NextResponse.json({
        success: true,
        mode: 'single',
        ...result,
      });
    }

    // BATCH POST GENERATION - Use Cloud Tasks for async processing
    // Filter to only valid post indices
    const validIndices = postIndices.filter(
      (index: number) => index >= 0 && index < plan.posts.length
    );

    if (validIndices.length === 0) {
      return NextResponse.json(
        { error: 'No valid post indices found' },
        { status: 400 }
      );
    }

    // Create explicit context cache for the batch (non-blocking, best-effort)
    // This gives a guaranteed 90% discount on shared context tokens across all posts
    let contextCacheName: string | null = null;
    try {
      // Fetch brand DNA and campaign data for cache creation
      const brandDnaCacheKey = `brand_dna:${workspaceId}`;
      let brandDna = firestoreCache.get<BrandDNA>(brandDnaCacheKey);
      if (!brandDna) {
        const brandDnaQuery = await adminDb
          .collection('brand_dna')
          .where('workspaceId', '==', workspaceId)
          .limit(1)
          .get();
        if (!brandDnaQuery.empty) {
          brandDna = brandDnaQuery.docs[0].data() as BrandDNA;
          firestoreCache.set(brandDnaCacheKey, brandDna);
        }
      }

      if (brandDna) {
        const brandContext = buildBrandContext(brandDna, brandDna.brandIdentity?.brandName);
        const websiteContent = await fetchWebsiteContent(workspaceId);

        // Fetch campaign for context
        const campaignDoc = await adminDb.collection('campaigns').doc(campaignId).get();
        const campaignData = campaignDoc.data();

        contextCacheName = await createCampaignCache({
          campaignId,
          brandContext,
          campaignName: campaignData?.name || '',
          campaignDescription: campaignData?.description,
          targetAudience: campaignData?.settings?.targetAudience,
          websiteDataStoreId: websiteContent?.dataStoreId,
        });

        if (contextCacheName) {
          // Store cache name in campaign document for Cloud Tasks to reference
          await adminDb.collection('campaigns').doc(campaignId).update({
            contextCacheName,
          });
          console.log(`[posts/generate] Created context cache for campaign ${campaignId}: ${contextCacheName}`);
        }
      }
    } catch (cacheError) {
      console.warn('[posts/generate] Failed to create context cache (will fall back to regular generation):', cacheError);
    }

    // Update campaign status to indicate post generation is starting
    await adminDb.collection('campaigns').doc(campaignId).update({
      postGenerationStatus: 'pending',
      postGenerationError: null,
      postGenerationProgress: { current: 0, total: validIndices.length },
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // Queue the batch generation task via Cloud Tasks
    // Uses chain-based orchestration - first task schedules the next
    const taskName = await CloudTasksService.scheduleCampaignPostsBatch(
      campaignId,
      userId,
      workspaceId,
      validIndices
    );

    // Update campaign with task info
    await adminDb.collection('campaigns').doc(campaignId).update({
      postGenerationTaskName: taskName,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    console.log(`[posts/generate] Queued batch generation task: ${taskName} for campaign ${campaignId}, ${validIndices.length} posts`);

    // Return immediately - client will track progress via Firestore listener
    return NextResponse.json({
      success: true,
      mode: 'batch',
      message: 'Post generation started via Cloud Tasks',
      taskName,
      totalPosts: validIndices.length,
    });
  } catch (error) {
    console.error('Error in posts/generate:', error);

    // Try to update campaign status to failed
    try {
      const campaignId = params.campaignId;
      await adminDb.collection('campaigns').doc(campaignId).update({
        postGenerationStatus: 'failed',
        postGenerationError: error instanceof Error ? error.message : 'Failed to start post generation',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    } catch (updateError) {
      console.error('Error updating campaign status:', updateError);
    }

    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to generate posts' },
      { status: 500 }
    );
  }
}
