import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin, canSignUrls } from '@/lib/firebase-admin';
import { Campaign } from '@/types/database';
import { checkAICredits } from '@/lib/quota-helpers';
import { retryWithBackoff } from '@/lib/utils/retry';
import { recordAICreditUsage } from '@/lib/stripe-usage-tracking';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { generateWithCache } from '@/lib/ai/shared-helpers';
import { calculateCreditsFromTokens } from '@/lib/ai-credits';

const adminDb = getAdminDb();

interface BrandContext {
  workspaceId: string;
  brandName: string;
  userId?: string; // Optional userId for internal calls
}

async function generateAIContent(
  campaign: Campaign,
  brandContext: BrandContext,
  userId?: string, // Pass userId separately for credit tracking
  planDetails?: {
    goal?: string;
    postFocus?: string;
    voice?: string;
    targetAudience?: string[];
    topicTitle?: string;
    contentType?: string;
    dataSource?: string;
    additionalInstructions?: string; // User-provided additional instructions
    imageInstructions?: string; // User-provided image generation instructions
    includeImage?: boolean; // Whether to generate an associated image
  },
  includeHashtags?: string,
  includeEmojis?: string,
  previouslyGeneratedPosts?: Array<{
    content: string;
    goal?: string;
    postFocus?: string;
    voice?: string;
    targetAudience?: string;
  }>,
  language?: string, // Language code for content generation (e.g., 'en', 'es', 'fr')
  platforms?: string[], // Target platform names for platform-aware generation
  contextCacheName?: string // Explicit context cache name for batch generation
): Promise<{
  content: string;
  imageUrl?: string;
  tokenUsage: {
    creditsUsed: number;
    promptTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  }
}> {
  try {
    // For server-to-server API calls within Next.js, always use localhost
    const port = process.env.PORT || '3000';
    const baseUrl = `http://localhost:${port}`;

    // === TRY CACHED GENERATION FIRST ===
    // If a context cache is available (from batch generation), use it directly
    // via @google/genai SDK instead of making an HTTP call to generate-text.
    // This guarantees a 90% discount on shared context tokens.
    if (contextCacheName) {
      try {
        // Build per-post dynamic prompt
        const dynamicParts: string[] = [];
        if (planDetails?.additionalInstructions) {
          dynamicParts.push(`USER REQUEST (HIGHEST PRIORITY - FOLLOW THIS EXACTLY):\n${planDetails.additionalInstructions}\n\nCRITICAL: Follow the user's request exactly.`);
        }
        if (planDetails?.topicTitle) dynamicParts.push(`POST TOPIC: ${planDetails.topicTitle}`);
        if (planDetails?.goal) dynamicParts.push(`GOAL: ${planDetails.goal}`);
        if (planDetails?.postFocus) dynamicParts.push(`TOPIC DESCRIPTION: ${planDetails.postFocus}`);
        if (planDetails?.voice) dynamicParts.push(`VOICE: ${planDetails.voice}`);
        if (planDetails?.contentType) dynamicParts.push(`CONTENT TYPE: ${planDetails.contentType}`);
        if (planDetails?.dataSource) dynamicParts.push(`SUPPORTING DATA: ${planDetails.dataSource}`);
        if (includeHashtags === 'always') dynamicParts.push('INCLUDE HASHTAGS: Yes, add relevant hashtags');
        else if (includeHashtags === 'never') dynamicParts.push('INCLUDE HASHTAGS: No, do not include hashtags');
        if (includeEmojis === 'always') dynamicParts.push('INCLUDE EMOJIS: Yes, add emojis to the post');
        else if (includeEmojis === 'never') dynamicParts.push('INCLUDE EMOJIS: No, do not include emojis');
        if (language && language !== 'en') {
          dynamicParts.push(`CRITICAL LANGUAGE REQUIREMENT: Generate the post content entirely in the language with code "${language}". All text, including hashtags if included, must be in this language. Do NOT mix languages.`);
        }
        if (!dynamicParts.length) {
          dynamicParts.push('Create an engaging social media post that aligns with the brand voice and guidelines.');
        }

        const cachedResult = await generateWithCache({
          cacheName: contextCacheName,
          dynamicPrompt: dynamicParts.join('\n'),
        });

        if (cachedResult && cachedResult.text) {
          console.log(`[generate-post] Used cached generation (cached ${cachedResult.cachedTokens} tokens)`);

          // Clean up markdown from the generated text
          const content = cachedResult.text
            .replace(/\*\*([^*]+)\*\*/g, '$1')
            .replace(/\*([^*]+)\*/g, '$1')
            .replace(/^#{1,6}\s+/gm, '')
            .replace(/^\*\s+/gm, '')
            .replace(/^-\s+/gm, '')
            .replace(/`([^`]+)`/g, '$1')
            .trim();

          const creditsUsed = calculateCreditsFromTokens(cachedResult.promptTokens, cachedResult.outputTokens);

          // Handle image generation if needed (still via HTTP)
          let imageUrl: string | undefined;
          let imageTokenUsage = { creditsUsed: 0, promptTokens: 0, outputTokens: 0, totalTokens: 0 };

          if (planDetails?.includeImage && content) {
            try {
              const imageHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
              if (userId && userId.trim() !== '') imageHeaders['X-Internal-User-Id'] = userId;

              const imageResponse = await retryWithBackoff(
                async () => {
                  const response = await fetch(`${baseUrl}/api/ai/generate-image`, {
                    method: 'POST',
                    headers: imageHeaders,
                    body: JSON.stringify({
                      workspaceId: brandContext.workspaceId,
                      brandName: brandContext.brandName,
                      postText: content,
                      goal: planDetails?.goal,
                      postFocus: planDetails?.postFocus,
                      voice: planDetails?.voice,
                      targetAudience: planDetails?.targetAudience?.[0],
                      imageInstructions: planDetails?.imageInstructions,
                    }),
                  });
                  if (!response.ok) throw new Error(`Image generation failed: ${response.status}`);
                  return response;
                },
                { maxRetries: 3, initialDelayMs: 2000, maxDelayMs: 30000, backoffMultiplier: 2,
                  retryableErrors: (error: unknown) => error instanceof Error && (error.message.includes('429') || error.message.includes('500') || error.message.includes('503')) }
              );

              if (imageResponse.ok) {
                const imageData = await imageResponse.json();
                if (imageData.success && imageData.image?.base64Data) {
                  imageTokenUsage = imageData.tokenUsage || imageTokenUsage;
                  // Upload image to Firebase Storage (same logic as non-cached path)
                  const bucket = admin.storage().bucket();
                  let base64Data = imageData.image.base64Data;
                  if (base64Data.includes(',')) base64Data = base64Data.split(',')[1];
                  const imageBuffer = Buffer.from(base64Data, 'base64');
                  const fileName = `generated-image-${Date.now()}.png`;
                  const filePath = `workspaces/${brandContext.workspaceId}/media/${fileName}`;
                  const file = bucket.file(filePath);
                  await file.save(imageBuffer, { metadata: { contentType: imageData.image.mimeType || 'image/png', workspaceId: brandContext.workspaceId } });
                  try {
                    await file.makePublic();
                    const encodedPath = encodeURIComponent(filePath);
                    imageUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodedPath}?alt=media`;
                  } catch {
                    const encodedPath = encodeURIComponent(filePath);
                    imageUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodedPath}?alt=media`;
                  }
                }
              }
            } catch (imageError) {
              console.error('[generate-post] Image generation failed (cached path):', imageError);
            }
          }

          return {
            content,
            imageUrl,
            tokenUsage: {
              creditsUsed: creditsUsed + imageTokenUsage.creditsUsed,
              promptTokens: cachedResult.promptTokens + (imageTokenUsage.promptTokens || 0),
              outputTokens: cachedResult.outputTokens + (imageTokenUsage.outputTokens || 0),
              totalTokens: cachedResult.promptTokens + cachedResult.outputTokens + (imageTokenUsage.totalTokens || 0),
            },
          };
        }
      } catch (cachedError) {
        console.warn('[generate-post] Cached generation failed, falling back to regular generation:', cachedError);
      }
    }

    // === REGULAR GENERATION (fallback or non-cached path) ===
    // First generate the text content
    // For internal server-to-server calls, pass userId in header
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    // Only include userId header if it's actually present
    if (userId && userId.trim() !== '') {
      headers['X-Internal-User-Id'] = userId;
    }

    // Use retry logic for text generation to handle rate limits and transient errors
    const textResponse = await retryWithBackoff(
      async () => {
        const response = await fetch(`${baseUrl}/api/ai/generate-text`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            workspaceId: brandContext.workspaceId,
            brandName: brandContext.brandName,
            campaign: {
              name: campaign.name,
              description: campaign.description,
            },
            targetAudience: planDetails?.targetAudience || campaign.settings?.targetAudience,
            goal: planDetails?.goal,
            postFocus: planDetails?.postFocus,
            voice: planDetails?.voice,
            topicTitle: planDetails?.topicTitle,
            contentType: planDetails?.contentType,
            dataSource: planDetails?.dataSource,
            includeHashtags: includeHashtags || campaign.settings?.includeHashtags,
            includeEmojis: includeEmojis || campaign.settings?.includeEmojis,
            format: ['Text-only'], // Always generate text first
            previouslyGeneratedPosts: previouslyGeneratedPosts || [], // Pass previously generated posts
            language: language || campaign.settings?.language || 'en',
            userPrompt: planDetails?.additionalInstructions || undefined,
            platforms: platforms || undefined,
          }),
        });

        if (!response.ok) {
          const contentType = response.headers.get('content-type') || '';
          const errorText = await response.text();

          // Check if we got an HTML error page (e.g., from ngrok offline page)
          if (contentType.includes('text/html') || errorText.trim().startsWith('<!DOCTYPE html>')) {
            let errorMessage = 'AI service is unavailable';
            if (errorText.includes('ngrok') || errorText.includes('ERR_NGROK')) {
              errorMessage = 'AI service endpoint is offline. Please check your service configuration.';
            } else if (errorText.includes('offline') || errorText.includes('Not Found')) {
              errorMessage = 'AI service endpoint is not available. Please verify the service is running.';
            }
            throw new Error(`AI generation failed: ${errorMessage} (HTTP ${response.status})`);
          }

          // Try to parse as JSON if it's not HTML
          try {
            const errorJson = JSON.parse(errorText);
            const errorMessage = errorJson.details || errorJson.message || errorJson.error || response.statusText;
            throw new Error(`AI generation failed: ${errorMessage}`);
          } catch {
            const truncatedError = errorText.length > 200 ? errorText.substring(0, 200) + '...' : errorText;
            throw new Error(`AI generation failed: ${response.statusText} - ${truncatedError}`);
          }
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
              message.includes('quota exceeded') ||
              message.includes('500') ||
              message.includes('502') ||
              message.includes('503') ||
              message.includes('internal server error') ||
              message.includes('service unavailable')
            );
          }
          return false;
        },
      }
    );

    // Check content type before parsing JSON
    const contentType = textResponse.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      const responseText = await textResponse.text();
      throw new Error(`AI generation failed: Expected JSON response but received ${contentType}. Response: ${responseText.substring(0, 200)}`);
    }

    const textData = await textResponse.json();
    
    if (!textData.success || !textData.content) {
      throw new Error('Invalid response from AI generation');
    }

    let imageUrl: string | undefined;
    let imageTokenUsage: { 
      creditsUsed: number;
      promptTokens?: number;
      outputTokens?: number;
      totalTokens?: number;
    } = { creditsUsed: 0 };
    
    // Generate image if includeImage toggle is enabled
    const needsImage = planDetails?.includeImage === true;
    
    if (needsImage && textData.content) {
      try {
        // Removed: random delay - not needed with proper rate limiting
        // Use retry logic for image generation to handle 429 rate limit errors
        // Build headers with internal user ID for server-to-server auth
        const imageHeaders: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (userId && userId.trim() !== '') {
          imageHeaders['X-Internal-User-Id'] = userId;
        }

        const imageResponse = await retryWithBackoff(
          async () => {
            const response = await fetch(`${baseUrl}/api/ai/generate-image`, {
              method: 'POST',
              headers: imageHeaders,
                body: JSON.stringify({
                  workspaceId: brandContext.workspaceId,
                  brandName: brandContext.brandName,
                  postText: textData.content,
                  goal: planDetails?.goal,
                  postFocus: planDetails?.postFocus,
                  voice: planDetails?.voice,
                  targetAudience: planDetails?.targetAudience?.[0] || campaign.settings?.targetAudience,
                  imageInstructions: planDetails?.imageInstructions || undefined, // Use specific image instructions if provided
                }),
            });

            // Throw error if response is not ok (will trigger retry)
            if (!response.ok) {
              const errorText = await response.text();
              let errorMessage = `Image generation failed: ${response.status} ${response.statusText}`;
              try {
                const errorJson = JSON.parse(errorText);
                errorMessage = errorJson.error || errorJson.message || errorMessage;
              } catch {
                // Use text as-is if not JSON
                if (errorText) {
                  errorMessage = `${errorMessage} - ${errorText.substring(0, 200)}`;
                }
              }
              throw new Error(errorMessage);
            }

            return response;
          },
          {
            maxRetries: 3,
            initialDelayMs: 2000, // Start with 2 second delay
            maxDelayMs: 30000, // Max 30 seconds between retries
            backoffMultiplier: 2,
            retryableErrors: (error: unknown) => {
              // Retry on 429 (rate limit) and 500+ errors
              if (error instanceof Error) {
                const message = error.message.toLowerCase();
                return (
                  message.includes('429') ||
                  message.includes('rate limit') ||
                  message.includes('resource exhausted') ||
                  message.includes('too many requests') ||
                  message.includes('500') ||
                  message.includes('503') ||
                  message.includes('502')
                );
              }
              return false;
            },
          }
        );

        if (imageResponse.ok) {
          // Check content type before parsing JSON
          const imageContentType = imageResponse.headers.get('content-type') || '';
          if (!imageContentType.includes('application/json')) {
            const responseText = await imageResponse.text();
            console.error('Image generation returned non-JSON response:', imageContentType, responseText.substring(0, 200));
            throw new Error(`Image generation failed: Expected JSON response but received ${imageContentType}`);
          }
          
          const imageData = await imageResponse.json();
          
          if (imageData.success && imageData.image?.base64Data) {
            // Ensure all token fields have proper defaults for data consistency
            const rawImageTokenUsage = imageData.tokenUsage || {};
            imageTokenUsage = {
              creditsUsed: rawImageTokenUsage.creditsUsed || 0,
              promptTokens: rawImageTokenUsage.promptTokens || 0,
              outputTokens: rawImageTokenUsage.outputTokens || 0,
              totalTokens: rawImageTokenUsage.totalTokens || 0,
            };
            
            // Upload image to Firebase Storage using Admin SDK
            try {
              const bucket = admin.storage().bucket();
              
              // Clean base64 string (remove data URL prefix if present)
              let base64Data = imageData.image.base64Data;
              if (base64Data.includes(',')) {
                base64Data = base64Data.split(',')[1];
              }
              
              // Convert base64 to buffer
              const imageBuffer = Buffer.from(base64Data, 'base64');
              const fileName = `generated-image-${Date.now()}.png`;
              const filePath = `workspaces/${brandContext.workspaceId}/media/${fileName}`;
              
              // Upload to Firebase Storage
              const file = bucket.file(filePath);
              await file.save(imageBuffer, {
                metadata: {
                  contentType: imageData.image.mimeType || 'image/png',
                  generatedBy: 'gemini-2.5-flash-image',
                  workspaceId: brandContext.workspaceId,
                },
              });
              
              // Try to make file publicly readable (for buckets without uniform access)
              // If uniform bucket-level access is enabled, this will fail and we'll use signed URL or proxy
              try {
                await file.makePublic();
                // Use Firebase Storage URL format so platform publishers (X, LinkedIn, etc.) accept it
                const encodedPath = encodeURIComponent(filePath);
                imageUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodedPath}?alt=media`;
                console.log('✅ Made image file public:', imageUrl);
              } catch (publicError: unknown) {
                // Check if it's a uniform bucket-level access error
                const errorMessage = publicError instanceof Error ? publicError.message : String(publicError);
                if (errorMessage.includes('uniform bucket-level access')) {
                  console.log('⚠️ Uniform bucket-level access enabled, trying signed URL or proxy');
                  
                  // Try signed URL if credentials are available
                  if (canSignUrls()) {
                    try {
                      const [signedUrl] = await file.getSignedUrl({
                        action: 'read',
                        expires: Date.now() + (10 * 365 * 24 * 60 * 60 * 1000), // 10 years
                      });
                      imageUrl = signedUrl;
                      console.log('✅ Generated signed URL for image:', imageUrl);
                    } catch (signError: unknown) {
                      const signErrorMessage = signError instanceof Error ? signError.message : String(signError);
                      console.warn('⚠️ Failed to generate signed URL:', signErrorMessage);
                      // Fall through to use proxy endpoint
                    }
                  }
                  
                  // If we still don't have a URL, use the direct Firebase Storage URL
                  // Platform publishers need direct Firebase Storage URLs, not proxy URLs
                  // The proxy endpoint is only used for frontend display, but posts need direct URLs for publishing
                  if (!imageUrl) {
                    const encodedPath = encodeURIComponent(filePath);
                    // Always use direct Firebase Storage URL format for posts
                    // Format: https://firebasestorage.googleapis.com/v0/b/BUCKET_NAME/o/PATH?alt=media
                    // Platform publishers will handle downloading from this URL using Admin SDK
                    imageUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodedPath}?alt=media`;
                    console.log('✅ Using direct Firebase Storage URL for image:', imageUrl);
                  }
                } else {
                  // Re-throw if it's a different error
                  throw publicError;
                }
              }
              
              // Save metadata to Firestore media collection
              const userId = (await adminDb.collection('brand_dna')
                .where('workspaceId', '==', brandContext.workspaceId)
                .limit(1)
                .get()).docs[0]?.data()?.userId;
              
              if (userId) {
                // Store the direct Firebase Storage URL (not the proxy URL)
                // The proxy is only used for immediate response, but we save the direct URL
                // so it can be properly accessed from the media page
                const encodedPath = encodeURIComponent(filePath);
                const directStorageUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodedPath}?alt=media`;
                
                await adminDb.collection('media').add({
                  workspaceId: brandContext.workspaceId,
                  url: directStorageUrl,
                  name: fileName,
                  type: 'image',
                  size: imageBuffer.length,
                  uploadedAt: new Date(),
                  uploadedBy: userId,
                  usedInPosts: 0,
                  tags: ['ai-generated', 'campaign'],
                }).catch(err => console.warn('Failed to save image metadata:', err));
              }
              
              console.log('✅ Generated image uploaded to:', imageUrl);
            } catch (imageUploadError) {
              console.error('Error uploading generated image:', imageUploadError);
              // Don't fail the entire request if image upload fails
            }
          }
        }
      } catch (imageError) {
        console.error('Error generating image:', imageError);
        // Enhanced error logging for debugging
        if (imageError instanceof Error) {
          console.error('Image generation error details:', {
            message: imageError.message,
            stack: imageError.stack?.substring(0, 500),
          });
        }
        // Don't fail the entire request if image generation fails
        // The post will be created without an image
      }
    }

    // Combine token usage - aggregate all fields from both text and image generation
    // Ensure all token fields have proper defaults for data consistency
    const rawTextTokenUsage = textData.tokenUsage || {};
    const textTokenUsage = {
      creditsUsed: rawTextTokenUsage.creditsUsed || 0,
      promptTokens: rawTextTokenUsage.promptTokens || 0,
      outputTokens: rawTextTokenUsage.outputTokens || 0,
      totalTokens: rawTextTokenUsage.totalTokens || 0,
    };
    const totalTokenUsage = {
      creditsUsed: textTokenUsage.creditsUsed + imageTokenUsage.creditsUsed,
      promptTokens: textTokenUsage.promptTokens + imageTokenUsage.promptTokens,
      outputTokens: textTokenUsage.outputTokens + imageTokenUsage.outputTokens,
      totalTokens: textTokenUsage.totalTokens + imageTokenUsage.totalTokens,
    };

    return {
      content: textData.content || '',
      imageUrl,
      tokenUsage: totalTokenUsage,
    };
  } catch (error) {
    console.error('Error generating AI content:', error);
    throw error;
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: { campaignId: string } }
) {
  try {
    // Check for internal auth header first (from Cloud Tasks or other internal services)
    const internalUserId = request.headers.get('X-Internal-User-Id');
    let authenticatedUserId: string;

    if (internalUserId) {
      // Internal call - trust the X-Internal-User-Id header
      // This is used by Cloud Tasks handlers which already verified auth
      authenticatedUserId = internalUserId;
    } else {
      // External call - verify authentication and subscription
      const authResult = await verifyAuthAndSubscription(request);
      if (authResult instanceof NextResponse) {
        return authResult; // Return error response
      }
      authenticatedUserId = authResult.userId;
    }

    const body = await request.json();
    const { userId, workspaceId, planPost, contextCacheName } = body;
    const campaignId = params.campaignId;

    // Validate required fields
    if (!userId || !workspaceId || !campaignId || !planPost) {
      return NextResponse.json(
        { error: 'Missing required fields: userId, workspaceId, campaignId, and planPost are required' },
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
      startDate: campaignData?.startDate?.toDate ? campaignData.startDate.toDate() : campaignData?.startDate,
      endDate: campaignData?.endDate?.toDate ? campaignData.endDate.toDate() : campaignData?.endDate,
    } as Campaign & { id: string };

    // Fetch brand DNA
    let brandName: string | undefined;
    let brandDna: Record<string, unknown> | undefined;
    try {
      const brandDnaDoc = await adminDb
        .collection('brand_dna')
        .where('workspaceId', '==', workspaceId)
        .limit(1)
        .get();
      
      if (!brandDnaDoc.empty) {
        brandDna = brandDnaDoc.docs[0].data();
        const brandIdentity = brandDna?.brandIdentity as { brandName?: string } | undefined;
        brandName = brandIdentity?.brandName;
      }
    } catch (error) {
      console.warn('Could not fetch brand DNA:', error);
    }

    if (!brandDna || !brandName) {
      return NextResponse.json(
        { 
          error: 'Brand DNA required',
          message: 'Please create a Brand DNA for this workspace before generating campaign posts.',
        },
        { status: 400 }
      );
    }

    // Brand DNA completion check removed - AI generation can work with partial Brand DNA
    // const profileCompletion = calculateProfileCompletion(brandDna);
    // if (profileCompletion < 100) {
    //   return NextResponse.json(
    //     { 
    //       error: 'Brand DNA incomplete',
    //       message: `Your Brand DNA is only ${profileCompletion}% complete. Please complete all essential fields.`,
    //       completion: profileCompletion
    //     },
    //     { status: 400 }
    //   );
    // }

    const brandIdentity = brandDna?.brandIdentity as { branding?: { logo?: string } } | undefined;
    const logoUrl = brandIdentity?.branding?.logo;
    if (!logoUrl) {
      return NextResponse.json(
        { 
          error: 'Brand logo required',
          message: 'A brand logo is required to generate AI content.',
        },
        { status: 400 }
      );
    }

    const brandContext: BrandContext = {
      workspaceId,
      brandName,
    };

    // Extract brand content guidelines
    const contentGuidelines = brandDna?.contentGuidelines as {
      language?: string;
      includeHashtags?: string;
      includeEmojis?: string;
      optimizeByPlatform?: boolean;
    } | undefined;
    const brandDefaultLanguage = contentGuidelines?.language || 'en';

    // Parse the plan post
    const scheduledDate = new Date(planPost.scheduledFor);
    if (planPost.suggestedTime) {
      const [hours, minutes] = planPost.suggestedTime.split(':');
      scheduledDate.setHours(parseInt(hours || '9'), parseInt(minutes || '0'), 0, 0);
    }

    // Fetch social accounts to validate account IDs
    const socialAccountsQuery = await adminDb
      .collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .where('isActive', '==', true)
      .get();
    
    const socialAccounts = socialAccountsQuery.docs.map(doc => {
      const data = doc.data();
      return {
        id: doc.id,
        platform: data.platform as string,
        isActive: data.isActive as boolean ?? true,
        ...data,
      };
    });
    
    // Trust the plan - preserve account IDs and platform names from the plan
    // The plan was already validated against campaign settings when it was created
    const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'tiktok', 'pinterest'];
    const validatedAccountIds: string[] = [];
    const validatedPlatformNames: string[] = [];
    
    if (Array.isArray(planPost.platforms) && planPost.platforms.length > 0) {
      const usedAccountIds = new Set<string>(); // Track account IDs to avoid duplicates
      
      for (const platformOrId of planPost.platforms) {
        // Check if it's already a platform name
        if (supportedPlatforms.includes(platformOrId.toLowerCase())) {
          // If it's a platform name, find ALL matching account IDs for that platform
          // This preserves the original intent when multiple accounts of the same platform are selected
          const accountsForPlatform = socialAccounts.filter(acc => 
            acc.platform.toLowerCase() === platformOrId.toLowerCase() && acc.isActive && !usedAccountIds.has(acc.id)
          );
          if (accountsForPlatform.length > 0) {
            // Include ALL active account IDs for this platform to preserve original target platforms
            accountsForPlatform.forEach(account => {
              validatedAccountIds.push(account.id);
              usedAccountIds.add(account.id);
            });
          } else {
            // No active accounts found, preserve platform name
            validatedPlatformNames.push(platformOrId.toLowerCase());
          }
        } else {
          // Treat it as an account ID and validate it exists and is active
          const account = socialAccounts.find(acc => acc.id === platformOrId && acc.isActive);
          if (account && !usedAccountIds.has(account.id)) {
            // Preserve the account ID (avoid duplicates)
            validatedAccountIds.push(account.id);
            usedAccountIds.add(account.id);
          } else if (!account) {
            console.warn(`Account ID ${platformOrId} not found in active social accounts`);
          }
        }
      }
    }
    
    // Combine validated account IDs and platform names
    // Prefer account IDs (specific accounts) over platform names (any account of that platform)
    let postPlatforms: string[]
    if (validatedAccountIds.length > 0) {
      // Use the specific account IDs selected in the plan
      postPlatforms = validatedAccountIds;
    } else if (validatedPlatformNames.length > 0) {
      // Fallback to platform names if no account IDs were selected
      postPlatforms = validatedPlatformNames;
    } else {
      // No platforms specified, fallback to campaign settings
      const agreedPlatforms = campaign.settings?.platforms || ['x'];
      postPlatforms = agreedPlatforms;
    }
    
    // Check if user has sufficient AI credits
    // 1 call for text generation + 1 additional call if image is needed
    const needsImage = planPost.includeImage === true;
    const creditsNeeded = needsImage ? 2 : 1; // Base post + image if needed
    
    try {
      await checkAICredits(userId, creditsNeeded);
    } catch (error) {
      return NextResponse.json(
        { 
          error: error instanceof Error ? error.message : 'Insufficient AI credits',
          requiredCredits: creditsNeeded,
        },
        { status: 403 }
      );
    }

    // Always optimize per platform when multiple platforms are selected
    const shouldOptimizePerPlatform = postPlatforms.length > 1;
    if (shouldOptimizePerPlatform) {
      // Collect unique platform names from postPlatforms (could be account IDs or platform names)
      const uniquePlatformNames = new Set<string>();

      for (const platformOrId of postPlatforms) {
        let platformName: string;
        const account = socialAccounts.find(acc => acc.id === platformOrId);
        if (account) {
          platformName = account.platform;
        } else if (supportedPlatforms.includes(platformOrId as string)) {
          platformName = platformOrId;
        } else {
          console.warn(`Skipping unknown platform/account: ${platformOrId}`);
          continue;
        }
        uniquePlatformNames.add(platformName.toLowerCase());
      }

      const platformsArray = Array.from(uniquePlatformNames);

      // Use plan details for content generation
      const basePlanDetails = {
        postFocus: planPost.postFocus || undefined,
        goal: planPost.goal || (Array.isArray(planPost.primaryPurpose) ? planPost.primaryPurpose[0] : planPost.primaryPurpose) || undefined,
        voice: planPost.voice || (Array.isArray(planPost.toneOfVoice) ? planPost.toneOfVoice[0] : planPost.toneOfVoice) || undefined,
        targetAudience: Array.isArray(planPost.targetAudience)
          ? planPost.targetAudience.filter((aud: unknown): aud is string => typeof aud === 'string')
          : planPost.targetAudience
          ? [planPost.targetAudience].filter((aud: unknown): aud is string => typeof aud === 'string')
          : undefined,
        topicTitle: planPost.topicTitle || undefined,
        contentType: planPost.contentType || undefined,
        dataSource: planPost.dataSource || undefined,
        additionalInstructions: planPost.additionalInstructions || undefined,
        imageInstructions: planPost.imageInstructions || undefined,
        includeImage: planPost.includeImage === true,
      };

      const includeHashtags = typeof planPost.includeHashtags === 'boolean'
        ? (planPost.includeHashtags ? 'always' : 'never')
        : contentGuidelines?.includeHashtags || 'sometimes';
      const includeEmojis = contentGuidelines?.includeEmojis || 'sometimes';

      console.log(`📋 Generating base post and optimizing for ${platformsArray.length} platforms:`, platformsArray);

      // Extract brand default language from contentGuidelines
      const optimizeContentGuidelines = brandDna?.contentGuidelines as { language?: string } | undefined;
      const optimizeBrandDefaultLanguage = optimizeContentGuidelines?.language || 'en';

      // Step 1: Generate base content first
      const baseResult = await generateAIContent(
        campaign,
        brandContext,
        userId,
        basePlanDetails,
        includeHashtags,
        includeEmojis,
        undefined,
        campaign.settings?.language || optimizeBrandDefaultLanguage,
        platformsArray, // Pass platform names for platform-aware generation
        contextCacheName // Use explicit cache if available
      );

      let totalCreditsUsed = baseResult.tokenUsage.creditsUsed;
      const basePostText = baseResult.content;
      const sharedImageUrl = baseResult.imageUrl;

      // Step 2: Optimize for each platform using the existing endpoint
      const port = process.env.PORT || '3000';
      const baseUrl = `http://localhost:${port}`;

      let platformTexts: Record<string, string> = {};

      try {
        // Build headers for internal call - prefer X-Internal-User-Id for server-to-server
        const optimizeHeaders: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        // Use internal auth header for server-to-server calls
        if (authenticatedUserId) {
          optimizeHeaders['X-Internal-User-Id'] = authenticatedUserId;
        }

        const optimizeResponse = await retryWithBackoff(
          async () => {
            const response = await fetch(`${baseUrl}/api/ai/optimize-for-platforms`, {
              method: 'POST',
              headers: optimizeHeaders,
              body: JSON.stringify({
                workspaceId,
                baseContent: basePostText,
                platforms: platformsArray,
                includeHashtags,
                includeEmojis,
              }),
            });

            if (!response.ok) {
              const errorText = await response.text();
              throw new Error(`Platform optimization failed: ${errorText}`);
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
                  message.includes('500') ||
                  message.includes('503') ||
                  message.includes('502')
                );
              }
              return false;
            },
          }
        );

        const optimizeData = await optimizeResponse.json();

        if (optimizeData.success && optimizeData.platformTexts) {
          platformTexts = optimizeData.platformTexts;
          totalCreditsUsed += optimizeData.tokenUsage?.creditsUsed || 0;
          console.log(`✅ Optimized content for ${Object.keys(platformTexts).length} platforms`);
        }
      } catch (optimizeError) {
        console.error('Error optimizing for platforms:', optimizeError);
        // Fall back to using base text for all platforms
        platformsArray.forEach(platform => {
          platformTexts[platform] = basePostText;
        });
      }

      // Create a single post with platform-specific text variations
      const defaultText = platformTexts[platformsArray[0]?.toLowerCase()] || basePostText;
      const postContent: { text: string; mediaUrls?: string[] } = {
        text: defaultText, // Default text (first platform's optimized text)
      };
      
      if (sharedImageUrl) {
        postContent.mediaUrls = [sharedImageUrl as string];
      }
      
      // Extract new fields
      const goal = planPost.goal || (Array.isArray(planPost.primaryPurpose) ? planPost.primaryPurpose[0] : planPost.primaryPurpose) || null;
      const voice = planPost.voice || (Array.isArray(planPost.toneOfVoice) ? planPost.toneOfVoice[0] : planPost.toneOfVoice) || null;
      const targetAudience = Array.isArray(planPost.targetAudience) && planPost.targetAudience.length > 0
        ? planPost.targetAudience[0]
        : planPost.targetAudience || null;
      
      const postData = {
        workspaceId,
        campaignId,
        ownerId: userId,
        content: postContent,
        scheduledFor: admin.firestore.Timestamp.fromDate(scheduledDate),
        platforms: postPlatforms, // All platforms for this post
        status: 'draft',
        // New fields
        postFocus: planPost.postFocus || null,
        goal,
        voice,
        targetAudience,
        platformTexts: platformTexts, // Store platform-specific text variations
        optimizePerPlatform: true, // Flag to indicate this post has platform-specific content
        planPostNumber: typeof body.postIndex === 'number' ? body.postIndex + 1 : null, // Convert 0-based index to 1-based post number
        topicId: planPost.topicId || null,
        topicTitle: planPost.topicTitle || null,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        createdBy: userId,
        updatedBy: userId,
      };

      const postRef = await adminDb.collection('posts').add(postData);
      const postId = postRef.id;

      // Deduct total AI credits and record overage to Stripe
      if (totalCreditsUsed > 0) {
        try {
          // Fetch workspace name for metadata
          let workspaceName: string | undefined;
          try {
            const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
            if (workspaceDoc.exists) {
              workspaceName = workspaceDoc.data()?.name;
            }
          } catch (error) {
            console.error('Error fetching workspace name:', error);
          }

          await recordAICreditUsage(userId, totalCreditsUsed, {
            workspaceId,
            workspaceName,
            operation: 'generate-post',
            campaignId,
            postId,
            tokenUsage: baseResult.tokenUsage ? {
              promptTokens: baseResult.tokenUsage.promptTokens || 0,
              outputTokens: baseResult.tokenUsage.outputTokens || 0,
              totalTokens: baseResult.tokenUsage.totalTokens || 0,
            } : undefined,
          });
        } catch (error) {
          console.error('Error recording AI credit usage:', error);
          // Don't fail the request if credit recording fails
        }
      }

      // Update campaign status to 'in_review' if this is the first post
      const existingPosts = await adminDb.collection('posts')
        .where('campaignId', '==', campaignId)
        .get();
      
      if (existingPosts.size === 1) {
        try {
          await adminDb.collection('campaigns').doc(campaignId).update({
            status: 'in_review',
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        } catch (error) {
          console.error('Error updating campaign status:', error);
        }
      }

      return NextResponse.json({
        success: true,
        postId,
        scheduledFor: scheduledDate.toISOString(),
        platforms: postPlatforms,
        creditsUsed: totalCreditsUsed,
        message: `Generated post with platform-specific text optimizations for ${Object.keys(platformTexts).length} platforms (1 API call for text + 1 for image if needed)`,
      });
    }

    // Single-post generation (platform optimization removed)
    // Generate AI content for this post using plan details (no platform-specific overrides)
    const planDetails = {
      postFocus: planPost.postFocus || undefined,
      goal: planPost.goal || (Array.isArray(planPost.primaryPurpose) ? planPost.primaryPurpose[0] : planPost.primaryPurpose) || undefined,
      voice: planPost.voice || (Array.isArray(planPost.toneOfVoice) ? planPost.toneOfVoice[0] : planPost.toneOfVoice) || undefined,
      targetAudience: Array.isArray(planPost.targetAudience)
        ? planPost.targetAudience.filter((aud: unknown): aud is string => typeof aud === 'string')
        : planPost.targetAudience
        ? [planPost.targetAudience].filter((aud: unknown): aud is string => typeof aud === 'string')
        : undefined,
      topicTitle: planPost.topicTitle || undefined,
      contentType: planPost.contentType || undefined,
      dataSource: planPost.dataSource || undefined,
      additionalInstructions: planPost.additionalInstructions || undefined,
      imageInstructions: planPost.imageInstructions || undefined,
      includeImage: planPost.includeImage === true,
    };

    // Validate that at least postFocus or goal is provided for meaningful generation
    // This helps catch cases where manually added posts don't have sufficient context
    if (!planDetails.postFocus && !planDetails.goal) {
      return NextResponse.json(
        { 
          error: 'Insufficient post details',
          message: 'Please provide either a post focus or goal before generating content. Posts need at least one of these fields to generate meaningful content.',
          details: 'Post focus and goal are both empty. Please fill in at least one of these fields in the campaign plan before generating.',
        },
        { status: 400 }
      );
    }

    // Determine includeHashtags: use plan setting, then Brand DNA setting
    const includeHashtags = typeof planPost.includeHashtags === 'boolean'
      ? (planPost.includeHashtags ? 'always' : 'never')
      : contentGuidelines?.includeHashtags || 'sometimes';
    const includeEmojis = contentGuidelines?.includeEmojis || 'sometimes';

    // Removed: previouslyGeneratedPosts fetching - each post has all necessary info from plan
    // This was adding significant overhead (Firestore query + token usage) without benefit
    console.log('📋 Generating post with plan details:', {
      goal: planDetails.goal,
      postFocus: planDetails.postFocus,
      voice: planDetails.voice,
      targetAudience: planDetails.targetAudience,
      additionalInstructions: planDetails.additionalInstructions || 'None',
      imageInstructions: planDetails.imageInstructions || 'None',
      includeImage: planDetails.includeImage,
      scheduledFor: scheduledDate.toISOString(),
      platforms: postPlatforms,
    });

    // Resolve platform names from postPlatforms (could be account IDs or platform names)
    const resolvedPlatformNames = new Set<string>();
    for (const platformOrId of postPlatforms) {
      if (supportedPlatforms.includes(platformOrId.toLowerCase())) {
        resolvedPlatformNames.add(platformOrId.toLowerCase());
      } else {
        const account = socialAccounts.find(acc => acc.id === platformOrId);
        if (account) {
          resolvedPlatformNames.add(account.platform.toLowerCase());
        }
      }
    }

    const result = await generateAIContent(
      campaign,
      brandContext,
      userId, // Pass userId for credit tracking
      planDetails,
      includeHashtags,
      includeEmojis,
      undefined, // Removed: previouslyGeneratedPosts - no longer needed
      campaign.settings?.language || brandDefaultLanguage, // Pass language: campaign > brandDNA > 'en'
      Array.from(resolvedPlatformNames), // Pass resolved platform names for platform-aware generation
      contextCacheName // Use explicit cache if available
    );

    // Create the post in Firestore as DRAFT
    const postContent: { text: string; mediaUrls?: string[] } = {
      text: result.content,
    };
    
    // Add image URL if generated
    if (result.imageUrl) {
      postContent.mediaUrls = [result.imageUrl];
      console.log('✅ Image URL added to post:', result.imageUrl);
    } else if (planDetails.includeImage) {
      console.log('⚠️ No image URL in result, but includeImage was enabled');
    }
    
    // Extract characteristics from plan post, handling both string and array formats
    const goal = planPost.goal || (Array.isArray(planPost.primaryPurpose) && planPost.primaryPurpose.length > 0
      ? planPost.primaryPurpose[0]
      : planPost.primaryPurpose) || planDetails.goal || null;
    
    const voice = planPost.voice || (Array.isArray(planPost.toneOfVoice) && planPost.toneOfVoice.length > 0
      ? planPost.toneOfVoice[0]
      : planPost.toneOfVoice) || planDetails.voice || null;
    
    const postFocus = planPost.postFocus || planDetails.postFocus || null;
    
    const targetAudience = Array.isArray(planPost.targetAudience) && planPost.targetAudience.length > 0
      ? planPost.targetAudience[0]
      : planPost.targetAudience || (Array.isArray(planDetails.targetAudience) && planDetails.targetAudience.length > 0
        ? planDetails.targetAudience[0]
        : planDetails.targetAudience) || null;

    const postData = {
      workspaceId,
      campaignId,
      ownerId: userId,
      content: postContent,
      scheduledFor: admin.firestore.Timestamp.fromDate(scheduledDate),
      platforms: postPlatforms,
      status: 'draft',
      // Save new planning labels
      postFocus,
      goal,
      voice,
      targetAudience,
      // Store plan post number to maintain consistency with plan page
      planPostNumber: typeof body.postIndex === 'number' ? body.postIndex + 1 : null, // Convert 0-based index to 1-based post number
      optimizePerPlatform: false, // Single content for all platforms
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      createdBy: userId,
      updatedBy: userId,
    };

    const postRef = await adminDb.collection('posts').add(postData);
    const postId = postRef.id;

    // Update campaign status to 'in_review' if this is the first post being generated
    // Optimized: Only check if this is the first post by checking if postId matches the first post
    // This avoids an additional Firestore query
    try {
      // Use a transaction to atomically check and update campaign status
      await adminDb.runTransaction(async (transaction) => {
        const campaignRef = adminDb.collection('campaigns').doc(campaignId);
        const campaignDoc = await transaction.get(campaignRef);
        
        if (campaignDoc.exists) {
          const campaignData = campaignDoc.data();
          // Check if campaign is still in 'planning' status (first post)
          if (campaignData?.status === 'planning') {
            transaction.update(campaignRef, {
              status: 'in_review',
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });
          }
        }
      });
    } catch (error) {
      console.error('Error updating campaign status:', error);
      // Don't fail the request if status update fails
    }

    // Prepare response data first (before recording credits)
    const responseData = {
      success: true,
      postId,
      scheduledFor: scheduledDate.toISOString(),
      content: result.content.substring(0, 100) + '...',
      platforms: postPlatforms,
      creditsUsed: result.tokenUsage.creditsUsed,
    };

    // Record credits ONLY after successful post creation and all operations
    // This ensures credits are only deducted if the operation fully succeeds
    if (result.tokenUsage.creditsUsed > 0) {
      try {
        // Fetch workspace name for metadata
        let workspaceName: string | undefined;
        try {
          const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
          if (workspaceDoc.exists) {
            workspaceName = workspaceDoc.data()?.name;
          }
        } catch (error) {
          console.error('Error fetching workspace name:', error);
        }

        await recordAICreditUsage(userId, result.tokenUsage.creditsUsed, {
          workspaceId,
          workspaceName,
          operation: 'generate-post',
          campaignId,
          postId,
          tokenUsage: result.tokenUsage.promptTokens !== undefined && result.tokenUsage.outputTokens !== undefined
            ? {
                promptTokens: result.tokenUsage.promptTokens,
                outputTokens: result.tokenUsage.outputTokens,
                totalTokens: result.tokenUsage.totalTokens || result.tokenUsage.promptTokens + result.tokenUsage.outputTokens,
              }
            : undefined,
        });
      } catch (error) {
        console.error('Error recording AI credit usage:', error);
        // Don't fail the request if credit recording fails
      }
    }

    // Return response - if this fails, credits would already be deducted, but this is very unlikely
    return NextResponse.json(responseData);

  } catch (error) {
    console.error('Error generating post:', error);
    return NextResponse.json(
      { 
        error: 'Failed to generate post',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}








