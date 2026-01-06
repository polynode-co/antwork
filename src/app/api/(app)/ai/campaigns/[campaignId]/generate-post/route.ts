import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin, canSignUrls } from '@/lib/firebase-admin';
import { Campaign } from '@/types/database';
import { checkAICredits } from '@/lib/quota-helpers';
import { retryWithBackoff, randomDelay } from '@/lib/utils/retry';
import { recordAICreditUsage } from '@/lib/stripe-usage-tracking';

const adminDb = getAdminDb();

interface BrandContext {
  workspaceId: string;
  brandName: string;
  userId?: string; // Optional userId for internal calls
}

interface PlatformGuidelines {
  toneOfVoice?: string[];
  postStructure?: string[];
  contentLength?: string;
  contentFormats?: string[];
  includeHashtags?: string;
}

async function generateAIContent(
  campaign: Campaign,
  brandContext: BrandContext,
  userId?: string, // Pass userId separately for credit tracking
  planDetails?: {
    postStructure?: string;
    theme?: string;
    primaryPurpose?: string;
    toneOfVoice?: string;
    targetAudience?: string[];
    length?: string;
    format?: string[];
    additionalInstructions?: string; // User-provided additional instructions
  },
  includeHashtags?: string,
  previouslyGeneratedPosts?: Array<{
    content: string;
    theme?: string;
    primaryPurpose?: string;
    postStructure?: string;
    toneOfVoice?: string;
    targetAudience?: string;
    length?: string;
  }>,
  language?: string // Language code for content generation (e.g., 'en', 'es', 'fr')
): Promise<{ content: string; imageUrl?: string; tokenUsage: { creditsUsed: number } }> {
  try {
    // For server-to-server API calls within Next.js, always use localhost
    // APP_URL is for client-side and may point to ngrok (which we don't need for internal calls)
    const port = process.env.PORT || '3000';
    const baseUrl = `http://localhost:${port}`;
    
    // First generate the text content
    // For internal server-to-server calls, pass userId in header
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    
    // Only include userId header if it's actually present
    if (userId && userId.trim() !== '') {
      headers['X-Internal-User-Id'] = userId;
    }
    
    const textResponse = await fetch(`${baseUrl}/api/ai/generate-text`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        workspaceId: brandContext.workspaceId,
        brandName: brandContext.brandName,
        campaign: {
          name: campaign.name,
          description: campaign.description,
        },
        targetAudience: planDetails?.targetAudience?.[0] || campaign.settings?.targetAudience,
        contentTheme: planDetails?.theme || campaign.settings?.contentTheme,
        postStructure: planDetails?.postStructure,
        primaryPurpose: planDetails?.primaryPurpose,
        toneOfVoice: planDetails?.toneOfVoice,
        length: planDetails?.length,
        includeHashtags: includeHashtags || campaign.settings?.includeHashtags,
        format: ['Text-only'], // Always generate text first
        previouslyGeneratedPosts: previouslyGeneratedPosts || [], // Pass previously generated posts
        language: language || campaign.settings?.language || 'en', // Pass language for content generation
        userPrompt: planDetails?.additionalInstructions || undefined, // Pass additional instructions as userPrompt (takes highest priority)
      }),
    });

    if (!textResponse.ok) {
      const contentType = textResponse.headers.get('content-type') || '';
      const errorText = await textResponse.text();
      
      // Check if we got an HTML error page (e.g., from ngrok offline page)
      if (contentType.includes('text/html') || errorText.trim().startsWith('<!DOCTYPE html>')) {
        // Try to extract meaningful error from HTML
        let errorMessage = 'AI service is unavailable';
        
        // Check for ngrok-specific errors
        if (errorText.includes('ngrok') || errorText.includes('ERR_NGROK')) {
          errorMessage = 'AI service endpoint is offline. Please check your service configuration.';
        } else if (errorText.includes('offline') || errorText.includes('Not Found')) {
          errorMessage = 'AI service endpoint is not available. Please verify the service is running.';
        }
        
        throw new Error(`AI generation failed: ${errorMessage} (HTTP ${textResponse.status})`);
      }
      
      // Try to parse as JSON if it's not HTML
      try {
        const errorJson = JSON.parse(errorText);
        // Prioritize detailed message or details over generic error
        const errorMessage = errorJson.details || errorJson.message || errorJson.error || textResponse.statusText;
        throw new Error(`AI generation failed: ${errorMessage}`);
      } catch {
        // If parsing fails, use the text as-is but truncate if too long
        const truncatedError = errorText.length > 200 ? errorText.substring(0, 200) + '...' : errorText;
        throw new Error(`AI generation failed: ${textResponse.statusText} - ${truncatedError}`);
      }
    }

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
    let imageTokenUsage = { creditsUsed: 0 };
    
    // If image format is requested, generate image using centralized endpoint
    const formats = planDetails?.format || ['Text-only'];
    const needsImage = formats.includes('Text+Image') || formats.includes('Image') || formats.some(f => f.toLowerCase().includes('image'));
    
    if (needsImage && textData.content) {
      try {
        // Add small random delay to avoid thundering herd when generating multiple posts
        await randomDelay(100, 500);
        
        // Use retry logic for image generation to handle 429 rate limit errors
        const imageResponse = await retryWithBackoff(
          async () => {
            const response = await fetch(`${baseUrl}/api/ai/generate-image`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                workspaceId: brandContext.workspaceId,
                brandName: brandContext.brandName,
                postText: textData.content,
                contentTheme: planDetails?.theme || campaign.settings?.contentTheme,
                primaryPurpose: planDetails?.primaryPurpose,
                targetAudience: planDetails?.targetAudience?.[0] || campaign.settings?.targetAudience,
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
            imageTokenUsage = imageData.tokenUsage || { creditsUsed: 0 };
            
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
                // Get public URL
                imageUrl = `https://storage.googleapis.com/${bucket.name}/${encodeURIComponent(filePath)}`;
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
        // Don't fail the entire request if image generation fails
      }
    }

    // Combine token usage
    const totalTokenUsage = {
      creditsUsed: (textData.tokenUsage?.creditsUsed || 0) + imageTokenUsage.creditsUsed,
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
    const body = await request.json();
    const { userId, workspaceId, planPost } = body;
    const campaignId = params.campaignId;

    // Validate required fields
    if (!userId || !workspaceId || !campaignId || !planPost) {
      return NextResponse.json(
        { error: 'Missing required fields: userId, workspaceId, campaignId, and planPost are required' },
        { status: 400 }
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
    const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'reddit', 'tiktok', 'pinterest'];
    const validatedAccountIds: string[] = [];
    const validatedPlatformNames: string[] = [];
    
    if (Array.isArray(planPost.platforms) && planPost.platforms.length > 0) {
      for (const platformOrId of planPost.platforms) {
        // Check if it's already a platform name
        if (supportedPlatforms.includes(platformOrId.toLowerCase())) {
          // If it's a platform name, try to find matching account IDs for that platform
          // If multiple accounts exist for the platform, use the first active one
          // Otherwise, preserve the platform name
          const accountsForPlatform = socialAccounts.filter(acc => 
            acc.platform.toLowerCase() === platformOrId.toLowerCase() && acc.isActive
          );
          if (accountsForPlatform.length > 0) {
            // Use the first active account ID for this platform
            validatedAccountIds.push(accountsForPlatform[0].id);
          } else {
            // No active accounts found, preserve platform name
            validatedPlatformNames.push(platformOrId.toLowerCase());
          }
        } else {
          // Treat it as an account ID and validate it exists and is active
          const account = socialAccounts.find(acc => acc.id === platformOrId && acc.isActive);
          if (account) {
            // Preserve the account ID
            validatedAccountIds.push(account.id);
          } else {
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
    const formats = Array.isArray(planPost.format) ? planPost.format : planPost.format ? [planPost.format] : ['Text-only'];
    const needsImage = formats.includes('Text+Image') || formats.includes('Image') || formats.some((f: string) => f.toLowerCase().includes('image'));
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

    // Always use single generation endpoint (platform optimization removed)
    // Platform optimization removed - always generate single post text
    if (false) {
      // Collect unique platform names from postPlatforms (could be account IDs or platform names)
      const uniquePlatformNames = new Set<string>();
      const platformGuidelinesMap: Record<string, PlatformGuidelines> = {};

      for (const platformOrId of postPlatforms) {
        let platformName: string;
        const account = socialAccounts.find(acc => acc.id === platformOrId);
        if (account) {
          platformName = account!.platform;
        } else if (supportedPlatforms.includes(platformOrId as string)) {
          platformName = platformOrId;
        } else {
          console.warn(`Skipping unknown platform/account: ${platformOrId}`);
          continue;
        }

        uniquePlatformNames.add(platformName);
        
        // Collect platform-specific guidelines
        const platformGuidelines = campaign.settings?.platformGuidelines?.[platformName.toLowerCase()];
        if (platformGuidelines) {
          platformGuidelinesMap[platformName.toLowerCase()] = platformGuidelines as PlatformGuidelines;
        }
      }

      const platformsArray = Array.from(uniquePlatformNames);

      // Use plan details for the combined generation
      // Support new fields (goal, voice, postFocus) with fallback to legacy fields
      const basePlanDetails = {
        postStructure: Array.isArray(planPost.postStructure) ? planPost.postStructure[0] : planPost.postStructure,
        theme: Array.isArray(planPost.theme) ? planPost.theme[0] : planPost.theme,
        // New fields with fallback to legacy
        postFocus: planPost.postFocus || undefined,
        goal: planPost.goal || (Array.isArray(planPost.primaryPurpose) ? planPost.primaryPurpose[0] : planPost.primaryPurpose) || undefined,
        voice: planPost.voice || (Array.isArray(planPost.toneOfVoice) ? planPost.toneOfVoice[0] : planPost.toneOfVoice) || undefined,
        // Legacy fields (kept for backward compatibility)
        primaryPurpose: planPost.goal || (Array.isArray(planPost.primaryPurpose) ? planPost.primaryPurpose[0] : planPost.primaryPurpose) || undefined,
        toneOfVoice: planPost.voice || (Array.isArray(planPost.toneOfVoice) ? planPost.toneOfVoice[0] : planPost.toneOfVoice) || undefined,
        targetAudience: Array.isArray(planPost.targetAudience) 
          ? planPost.targetAudience.filter((aud: unknown): aud is string => typeof aud === 'string')
          : planPost.targetAudience 
          ? [planPost.targetAudience].filter((aud: unknown): aud is string => typeof aud === 'string')
          : undefined,
        length: planPost.length,
        format: Array.isArray(planPost.format) ? planPost.format : planPost.format ? [planPost.format] : ['Text-only'],
      };

      const includeHashtags = typeof planPost.includeHashtags === 'boolean' 
        ? (planPost.includeHashtags ? 'always' : 'never')
        : campaign.settings?.includeHashtags || 'sometimes';

      console.log(`📋 Generating base post and optimizing for ${platformsArray.length} platforms:`, platformsArray);

      // Call the combined endpoint (single API call for base post + platform optimization)
      const port = process.env.PORT || '3000';
      const baseUrl = `http://localhost:${port}`;
      
      // Add delay to prevent rate limiting when generating multiple posts
      // Stagger requests: each post waits (index * delay) milliseconds
      const postIndex = body.postIndex ?? 0; // Pass postIndex from caller (defaults to 0)
      const staggerDelay = postIndex * 2000; // 2 seconds between each post
      if (staggerDelay > 0) {
        console.log(`⏳ Staggering request by ${staggerDelay}ms to prevent rate limiting`);
        await new Promise(resolve => setTimeout(resolve, staggerDelay));
      }
      
      const combinedResponse = await retryWithBackoff(
        async () => {
          const response = await fetch(`${baseUrl}/api/posts/generate-and-optimize`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              workspaceId,
              brandName,
              platforms: platformsArray,
              platformGuidelines: platformGuidelinesMap,
              campaign: {
                name: campaign.name,
                description: campaign.description,
              },
              targetAudience: basePlanDetails.targetAudience?.[0] || campaign.settings?.targetAudience,
              contentTheme: basePlanDetails.theme || campaign.settings?.contentTheme,
              primaryPurpose: basePlanDetails.primaryPurpose,
              theme: basePlanDetails.theme,
              postStructure: basePlanDetails.postStructure,
              toneOfVoice: basePlanDetails.toneOfVoice,
              length: basePlanDetails.length,
              includeHashtags,
            }),
          });

          if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`Combined generation failed: ${errorText}`);
          }

          return response;
        },
        {
          maxRetries: 5,
          initialDelayMs: 5000,
          maxDelayMs: 60000,
          backoffMultiplier: 2.5,
          retryableErrors: (error: unknown) => {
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

      const combinedData = await combinedResponse.json();
      
      if (!combinedData.success || !combinedData.basePost || !combinedData.optimizedTexts) {
        throw new Error('Invalid response from combined generation');
      }

      const basePostText = combinedData.basePost;
      const platformTexts = combinedData.optimizedTexts;
      let totalCreditsUsed = combinedData.tokenUsage?.creditsUsed || 0;

      // Generate image if needed (after text is ready)
      let sharedImageUrl: string | undefined;
      const formats = basePlanDetails.format || ['Text-only'];
      const needsImage = formats.includes('Text+Image') || formats.includes('Image') || formats.some((f: string) => f.toLowerCase().includes('image'));
      
      if (needsImage && basePostText) {
        try {
          // Add additional delay before image generation to space out requests
          await new Promise(resolve => setTimeout(resolve, 1000 + (postIndex * 1000)));
          
          // Generate image using the image endpoint with retry
          const imageResponse = await retryWithBackoff(
            async () => {
              const response = await fetch(`${baseUrl}/api/ai/generate-image`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  workspaceId,
                  brandName,
                  postText: basePostText,
                  contentTheme: basePlanDetails.theme || campaign.settings?.contentTheme,
                  primaryPurpose: basePlanDetails.primaryPurpose,
                  targetAudience: basePlanDetails.targetAudience?.[0] || campaign.settings?.targetAudience,
                }),
              });

              if (!response.ok) {
                const errorText = await response.text();
                throw new Error(`Image generation failed: ${errorText}`);
              }

              return response;
            },
            {
              maxRetries: 5,
              initialDelayMs: 5000,
              maxDelayMs: 60000,
              backoffMultiplier: 2.5,
              retryableErrors: (error: unknown) => {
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
            const imageData = await imageResponse.json();
            if (imageData.success && imageData.image?.base64Data) {
              // Upload image to Firebase Storage (reuse existing logic)
              const bucket = admin.storage().bucket();
              let base64Data = imageData.image.base64Data;
              if (base64Data.includes(',')) {
                base64Data = base64Data.split(',')[1];
              }
              const imageBuffer = Buffer.from(base64Data, 'base64');
              const fileName = `generated-image-${Date.now()}.png`;
              const filePath = `workspaces/${workspaceId}/media/${fileName}`;
              const file = bucket.file(filePath);
              await file.save(imageBuffer, {
                metadata: {
                  contentType: imageData.image.mimeType || 'image/png',
                  generatedBy: 'gemini-2.5-flash-image',
                  workspaceId,
                },
              });
              
              try {
                await file.makePublic();
                sharedImageUrl = `https://storage.googleapis.com/${bucket.name}/${encodeURIComponent(filePath)}`;
              } catch {
                const encodedPath = encodeURIComponent(filePath);
                sharedImageUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodedPath}?alt=media`;
              }
              
              totalCreditsUsed += imageData.tokenUsage?.creditsUsed || 0;
            }
          }
        } catch (imageError) {
          console.error('Error generating image:', imageError);
          // Don't fail the entire request if image generation fails
        }
      }

      console.log(`✅ Generated base post and optimized for ${Object.keys(platformTexts).length} platforms`);

      // Create a single post with platform-specific text variations
      const defaultText = platformTexts[platformsArray[0]?.toLowerCase()] || basePostText;
      const postContent: { text: string; mediaUrls?: string[] } = {
        text: defaultText, // Default text (first platform's optimized text)
      };
      
      if (sharedImageUrl) {
        postContent.mediaUrls = [sharedImageUrl as string];
      }
      
      // Extract new fields with fallback to legacy
      const goal = planPost.goal || (Array.isArray(planPost.primaryPurpose) ? planPost.primaryPurpose[0] : planPost.primaryPurpose) || null;
      const voice = planPost.voice || (Array.isArray(planPost.toneOfVoice) ? planPost.toneOfVoice[0] : planPost.toneOfVoice) || null;
      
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
        // Legacy fields (for backward compatibility)
        primaryPurpose: goal || (Array.isArray(planPost.primaryPurpose) ? planPost.primaryPurpose[0] : planPost.primaryPurpose) || null,
        postStructure: Array.isArray(planPost.postStructure) ? planPost.postStructure[0] : planPost.postStructure || null,
        theme: Array.isArray(planPost.theme) ? planPost.theme[0] : planPost.theme || null,
        toneOfVoice: voice || (Array.isArray(planPost.toneOfVoice) ? planPost.toneOfVoice[0] : planPost.toneOfVoice) || null,
        platformTexts: platformTexts, // Store platform-specific text variations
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
          await recordAICreditUsage(userId, totalCreditsUsed);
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
      postStructure: Array.isArray(planPost.postStructure) ? planPost.postStructure[0] : planPost.postStructure,
      theme: Array.isArray(planPost.theme) ? planPost.theme[0] : planPost.theme,
      // New fields with fallback to legacy
      postFocus: planPost.postFocus || undefined,
      goal: planPost.goal || (Array.isArray(planPost.primaryPurpose) ? planPost.primaryPurpose[0] : planPost.primaryPurpose) || undefined,
      voice: planPost.voice || (Array.isArray(planPost.toneOfVoice) ? planPost.toneOfVoice[0] : planPost.toneOfVoice) || undefined,
      // Legacy fields (kept for backward compatibility)
      primaryPurpose: planPost.goal || (Array.isArray(planPost.primaryPurpose) ? planPost.primaryPurpose[0] : planPost.primaryPurpose) || undefined,
      toneOfVoice: planPost.voice || (Array.isArray(planPost.toneOfVoice) ? planPost.toneOfVoice[0] : planPost.toneOfVoice) || undefined,
      targetAudience: Array.isArray(planPost.targetAudience) 
        ? planPost.targetAudience.filter((aud: unknown): aud is string => typeof aud === 'string')
        : planPost.targetAudience 
        ? [planPost.targetAudience].filter((aud: unknown): aud is string => typeof aud === 'string')
        : undefined,
      length: planPost.length,
      format: Array.isArray(planPost.format) ? planPost.format : planPost.format ? [planPost.format] : ['Text-only'],
      additionalInstructions: planPost.additionalInstructions || undefined, // User-provided additional instructions
    };

    // Determine includeHashtags: use plan setting, then campaign setting
    const includeHashtags = typeof planPost.includeHashtags === 'boolean' 
      ? (planPost.includeHashtags ? 'always' : 'never')
      : campaign.settings?.includeHashtags || 'sometimes';

    // Fetch previously generated posts for this campaign to ensure uniqueness
    const existingPostsQuery = await adminDb.collection('posts')
      .where('campaignId', '==', campaignId)
      .where('status', 'in', ['draft', 'scheduled', 'published'])
      .orderBy('createdAt', 'desc')
      .limit(10) // Get last 10 posts to avoid repetition
      .get();
    
    const previouslyGeneratedPosts = existingPostsQuery.docs.map(doc => {
      const data = doc.data();
      return {
        content: data.content?.text || '',
        theme: data.theme || '',
        primaryPurpose: data.primaryPurpose || '',
        postStructure: data.postStructure || '',
        toneOfVoice: data.toneOfVoice || '',
        targetAudience: data.targetAudience || '',
        length: data.length || '',
      };
    });

    // Log plan details being used for this post
    console.log('📋 Generating post with plan details:', {
      postStructure: planDetails.postStructure,
      theme: planDetails.theme,
      primaryPurpose: planDetails.primaryPurpose,
      toneOfVoice: planDetails.toneOfVoice,
      targetAudience: planDetails.targetAudience,
      length: planDetails.length,
      format: planDetails.format,
      additionalInstructions: planDetails.additionalInstructions || 'None',
      scheduledFor: scheduledDate.toISOString(),
      platforms: postPlatforms,
      previouslyGeneratedCount: previouslyGeneratedPosts.length,
    });

    const result = await generateAIContent(
      campaign,
      brandContext,
      userId, // Pass userId for credit tracking
      planDetails,
      includeHashtags,
      previouslyGeneratedPosts, // Pass previously generated posts for uniqueness
      campaign.settings?.language || 'en' // Pass language from campaign settings
    );

    // Create the post in Firestore as DRAFT
    const postContent: { text: string; mediaUrls?: string[] } = {
      text: result.content,
    };
    
    // Add image URL if generated
    if (result.imageUrl) {
      postContent.mediaUrls = [result.imageUrl];
      console.log('✅ Image URL added to post:', result.imageUrl);
    } else {
      console.log('⚠️ No image URL in result, format was:', planDetails.format);
    }
    
    // Extract characteristics from plan post, handling both string and array formats
    // Support new fields with fallback to legacy fields
    const goal = planPost.goal || (Array.isArray(planPost.primaryPurpose) && planPost.primaryPurpose.length > 0
      ? planPost.primaryPurpose[0]
      : planPost.primaryPurpose) || planDetails.goal || null;
    
    const voice = planPost.voice || (Array.isArray(planPost.toneOfVoice) && planPost.toneOfVoice.length > 0
      ? planPost.toneOfVoice[0]
      : planPost.toneOfVoice) || planDetails.voice || null;
    
    const postFocus = planPost.postFocus || planDetails.postFocus || null;
    
    // Legacy fields (kept for backward compatibility)
    const primaryPurpose = goal || (Array.isArray(planPost.primaryPurpose) && planPost.primaryPurpose.length > 0
      ? planPost.primaryPurpose[0]
      : planPost.primaryPurpose) || planDetails.primaryPurpose || null;
    
    const postStructure = Array.isArray(planPost.postStructure) && planPost.postStructure.length > 0
      ? planPost.postStructure[0]
      : planPost.postStructure || planDetails.postStructure || null;
    
    const theme = Array.isArray(planPost.theme) && planPost.theme.length > 0
      ? planPost.theme[0]
      : planPost.theme || planDetails.theme || null;
    
    const toneOfVoice = voice || (Array.isArray(planPost.toneOfVoice) && planPost.toneOfVoice.length > 0
      ? planPost.toneOfVoice[0]
      : planPost.toneOfVoice) || planDetails.toneOfVoice || null;
    
    const targetAudience = Array.isArray(planPost.targetAudience) && planPost.targetAudience.length > 0
      ? planPost.targetAudience[0]
      : planPost.targetAudience || planDetails.targetAudience?.[0] || null;
    
    const length = planPost.length || planDetails.length || null;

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
      // Save legacy planning labels (for backward compatibility)
      primaryPurpose,
      postStructure,
      theme,
      toneOfVoice,
      targetAudience,
      length,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      createdBy: userId,
      updatedBy: userId,
    };

    const postRef = await adminDb.collection('posts').add(postData);
    const postId = postRef.id;

    // Deduct AI credits and record overage to Stripe
    if (result.tokenUsage.creditsUsed > 0) {
      try {
        await recordAICreditUsage(userId, result.tokenUsage.creditsUsed);
      } catch (error) {
        console.error('Error recording AI credit usage:', error);
        // Don't fail the request if credit recording fails
      }
    }

    // Update campaign status to 'in_review' if this is the first post being generated
    // Check if campaign currently has no posts (this is the first one)
    const existingPosts = await adminDb.collection('posts')
      .where('campaignId', '==', campaignId)
      .get();
    
    // If this is the first post, update campaign status to 'in_review'
    if (existingPosts.size === 1) {
      try {
        await adminDb.collection('campaigns').doc(campaignId).update({
          status: 'in_review',
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      } catch (error) {
        console.error('Error updating campaign status:', error);
        // Don't fail the request if status update fails
      }
    }

    return NextResponse.json({
      success: true,
      postId,
      scheduledFor: scheduledDate.toISOString(),
      content: result.content.substring(0, 100) + '...',
      platforms: postPlatforms,
      creditsUsed: result.tokenUsage.creditsUsed,
    });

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








