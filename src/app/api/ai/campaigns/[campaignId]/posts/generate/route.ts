import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { retryWithBackoff } from '@/lib/utils/retry';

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
 * 2. Batch posts: { userId, workspaceId, postIndices: number[] }
 *
 * For batch generation, this is a fire-and-forget endpoint - it returns immediately
 * after starting generation. The client should use Firestore listeners to track
 * progress via campaign.postGenerationStatus.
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

    // SINGLE POST GENERATION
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

    // BATCH POST GENERATION
    // Filter to only valid post indices
    const acceptedPosts = postIndices
      .filter((index: number) => index >= 0 && index < plan.posts.length)
      .map((index: number) => ({ planPost: plan.posts[index] as PlannedPost, index }));

    if (acceptedPosts.length === 0) {
      return NextResponse.json(
        { error: 'No valid post indices found' },
        { status: 400 }
      );
    }

    // Update campaign status to indicate post generation is starting
    await adminDb.collection('campaigns').doc(campaignId).update({
      postGenerationStatus: 'pending',
      postGenerationError: null,
      postGenerationProgress: { current: 0, total: acceptedPosts.length },
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // Start background generation (fire and forget)
    setImmediate(async () => {
      try {
        // Update status to generating
        await adminDb.collection('campaigns').doc(campaignId).update({
          postGenerationStatus: 'generating',
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        let completed = 0;
        let successCount = 0;
        const errors: string[] = [];

        // Process posts sequentially (one at a time to avoid rate limits)
        for (const { planPost, index } of acceptedPosts) {
          try {
            // Call the internal generate-post endpoint with retry logic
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
                      postIndex: index,
                    }),
                  }
                );

                if (!response.ok) {
                  const error = await response.json().catch(() => ({ error: 'Unknown error' }));
                  throw new Error(error.error || error.message || `Failed to generate post ${index + 1}`);
                }

                return response;
              },
              {
                maxRetries: 2, // Fewer retries at batch level since generate-post has its own retries
                initialDelayMs: 3000,
                maxDelayMs: 15000,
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

            if (generateResponse.ok) {
              successCount++;
            }
          } catch (error) {
            const errorMessage = `Post ${index + 1}: ${error instanceof Error ? error.message : 'Unknown error'}`;
            errors.push(errorMessage);
            console.error(`Error generating post ${index + 1}:`, error);
          }

          completed++;

          // Update progress
          await adminDb.collection('campaigns').doc(campaignId).update({
            postGenerationProgress: { current: completed, total: acceptedPosts.length },
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        }

        // Final status update
        const finalStatus = errors.length === 0 ? 'completed' : (successCount > 0 ? 'completed' : 'failed');
        const finalError = errors.length > 0 ? errors.join('; ') : null;

        await adminDb.collection('campaigns').doc(campaignId).update({
          postGenerationStatus: finalStatus,
          postGenerationError: finalError,
          postGenerationProgress: { current: completed, total: acceptedPosts.length },
          // Update campaign status to in_review if posts were generated
          ...(successCount > 0 ? { status: 'in_review' } : {}),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        console.log(`[posts/generate] Completed: ${successCount}/${acceptedPosts.length} posts generated for campaign ${campaignId}`);
      } catch (error) {
        console.error('[posts/generate] Background generation failed:', error);

        // Update status to failed
        await adminDb.collection('campaigns').doc(campaignId).update({
          postGenerationStatus: 'failed',
          postGenerationError: error instanceof Error ? error.message : 'Background generation failed',
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }).catch(console.error);
      }
    });

    // Return immediately - client will track progress via Firestore listener
    return NextResponse.json({
      success: true,
      mode: 'batch',
      message: 'Post generation started',
      totalPosts: acceptedPosts.length,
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
