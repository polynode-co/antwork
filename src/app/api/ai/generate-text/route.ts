import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { BrandDNA, isBilingualStringArray } from '@/types/database';
import { calculateCreditsFromTokens } from '@/lib/ai-credits';
import { checkAICredits } from '@/lib/quota-helpers';
import { recordAICreditUsage } from '@/lib/stripe-usage-tracking';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { retryWithBackoff } from '@/lib/utils/retry';
import { textGenerationLimiter } from '@/lib/utils/rate-limiter';
import { getLocaleFromRequest, getTranslatedError } from '@/lib/api-i18n';
import {
  getVertexAIModel,
  buildBrandContext,
  fetchWebsiteContent,
  buildToolsForGeneration,
  TEXT_MODEL,
} from '@/lib/ai/shared-helpers';
import { PLATFORM_TEXT_LIMITS, Platform } from '@/lib/platforms/common/text-validations';
import { PLATFORM_RULES } from '@/lib/platforms/common/platform-rules';

const adminDb = getAdminDb();

/**
 * Validate Brand DNA completeness (simplified for new architecture)
 * Only validates required fields that user must provide
 * Brand information (mission, values, audience) will be queried dynamically from Vertex AI Search if available
 * 
 * @param brandDna - The brand DNA data
 * @param toneOfVoiceParam - Optional tone of voice parameter that can override Brand DNA
 * @returns Error message if validation fails, null otherwise
 */
function validateBrandDNA(brandDna: BrandDNA, toneOfVoiceParam?: string): string | null {
  const missing: string[] = [];
  
  // Check brand identity - only brand name is required
  if (!brandDna.brandIdentity?.brandName) {
    missing.push('Brand Name');
  }
  
  // Content Guidelines tone of voice is required UNLESS provided as parameter
  // This allows campaigns to override the Brand DNA tone of voice
  // Handles both legacy array format and bilingual format
  const toneOfVoice = brandDna.contentGuidelines?.toneOfVoice;
  const hasToneInBrandDna = toneOfVoice && (
    (Array.isArray(toneOfVoice) && toneOfVoice.length > 0) ||
    (isBilingualStringArray(toneOfVoice) && (toneOfVoice.en.length > 0 || toneOfVoice.es.length > 0))
  );
  const hasToneParam = toneOfVoiceParam && toneOfVoiceParam.trim().length > 0;
  
  if (!hasToneInBrandDna && !hasToneParam) {
    missing.push('Tone of Voice in Content Guidelines');
  }
  
  if (missing.length > 0) {
    return `Brand DNA incomplete. Please complete the following fields: ${missing.join(', ')}`;
  }
  
  return null;
}


export async function POST(request: NextRequest) {
  try {
    // Check if this is an internal server-to-server call
    // Internal calls can pass userId in X-Internal-User-Id header
    const internalUserId = request.headers.get('X-Internal-User-Id');
    let userId: string;
    let isInternalCall = false;

    if (internalUserId && internalUserId.trim() !== '') {
      // Internal server call - use provided userId
      // IMPORTANT: Internal calls should NOT record credits here
      // The parent operation (e.g., generate-post) will record the combined credits
      userId = internalUserId;
      isInternalCall = true;
    } else {
      // External client call - verify authentication and subscription
      const authResult = await verifyAuthAndSubscription(request);
      if (authResult instanceof NextResponse) {
        return authResult; // Return error response
      }
      userId = authResult.userId;
    }

    // Validate userId is present
    if (!userId || userId.trim() === '') {
      const locale = getLocaleFromRequest(request);
      return NextResponse.json(
        { error: getTranslatedError(locale, 'unauthorized'), message: 'User ID is required' },
        { status: 401 }
      );
    }

    const body = await request.json();
    const {
      workspaceId,
      brandName,
      campaign,
      targetAudience,
      goal,
      postFocus,
      voice,
      includeHashtags,
      includeEmojis,
      existingContent,
      refinementPrompt,
      userPrompt, // User's direct prompt - takes highest priority
      // Previously generated posts for uniqueness (deprecated - no longer used)
      language, // Language code for content generation (e.g., 'en', 'es', 'fr')
      platforms, // Target platform names (e.g., ['x', 'linkedin']) for platform-aware generation
    } = body;

    // Extract locale from request
    const locale = getLocaleFromRequest(request)
    
    // Validate required fields
    if (!workspaceId || !brandName) {
      return NextResponse.json(
        { error: getTranslatedError(locale, 'missing_fields') + ': workspaceId and brandName are required' },
        { status: 400 }
      );
    }

    // Fetch brand DNA
    const brandDnaQuery = await adminDb
      .collection('brand_dna')
      .where('workspaceId', '==', workspaceId)
      .limit(1)
      .get();

    if (brandDnaQuery.empty) {
      return NextResponse.json(
        { error: getTranslatedError(locale, 'brand_dna_not_found') },
        { status: 404 }
      );
    }

    const brandDna = brandDnaQuery.docs[0].data() as BrandDNA;

    // Validate Brand DNA completeness
    // Pass voice parameter so it can override Brand DNA requirement
    const brandDnaValidationError = validateBrandDNA(brandDna, voice);
    if (brandDnaValidationError) {
      const locale = getLocaleFromRequest(request)
      return NextResponse.json(
        { 
          error: getTranslatedError(locale, 'invalid_request'),
          message: brandDnaValidationError,
          details: brandDnaValidationError
        },
        { status: 400 }
      );
    }

    // Check AI credits before generation
    try {
      await checkAICredits(userId, 1); // Estimate 1 credit for text generation
    } catch (error) {
      return NextResponse.json(
        { 
          error: error instanceof Error ? error.message : 'Insufficient AI credits',
        },
        { status: 403 }
      );
    }

    // Try to fetch website content for additional brand context
    const websiteContent = await fetchWebsiteContent(workspaceId);

    // Determine effective language using fallback chain: param > brandDNA > 'en'
    const effectiveLanguage = language || brandDna.contentGuidelines?.language || 'en';

    // Build brand context from Brand DNA using shared helper
    const brandContext = buildBrandContext(brandDna, brandName);

    // Target audience context (optional - from campaign settings or parameter)
    // In new architecture, detailed audience info should come from website via Vertex AI Search
    const targetAudienceContext = targetAudience ? {
      description: targetAudience,
    } : null;

    // Log which source we're using for additional context
    if (websiteContent?.source === 'vertex_search') {
      console.log('[Generation] ✓ Vertex AI Search available (will use RAG tool with datastore)');
    } else {
      console.log('[Generation] Using only Brand DNA (no website content available)');
    }

    // Previously generated posts context is no longer used
    const previouslyGeneratedContext = '';

    // Build platform context section if platforms are specified
    let platformContextSection = '';
    if (Array.isArray(platforms) && platforms.length > 0) {
      const normalizedPlatforms = platforms
        .map((p: string) => p.toLowerCase())
        .filter((p: string) => PLATFORM_TEXT_LIMITS[p as Platform] !== undefined);

      if (normalizedPlatforms.length === 1) {
        const platform = normalizedPlatforms[0] as Platform;
        const limit = PLATFORM_TEXT_LIMITS[platform];
        const rules = PLATFORM_RULES[platform] || PLATFORM_RULES.facebook;
        const displayName = platform === 'x' ? 'X (Twitter)' : platform.charAt(0).toUpperCase() + platform.slice(1);

        platformContextSection = `
=== TARGET PLATFORM ===
You are writing specifically for ${displayName}.
- Character limit: ${limit} characters (STRICT - your post MUST fit within this limit)
- Tone: ${rules.tone}
- Hashtags: ${rules.hashtagCount}
- Tips: ${rules.tips}

CRITICAL: Your post MUST be under ${limit} characters including any hashtags. This is a hard limit.
`;
      } else if (normalizedPlatforms.length > 1) {
        const platformDetails = normalizedPlatforms.map((p: string) => {
          const limit = PLATFORM_TEXT_LIMITS[p as Platform];
          const rules = PLATFORM_RULES[p] || PLATFORM_RULES.facebook;
          const displayName = p === 'x' ? 'X (Twitter)' : p.charAt(0).toUpperCase() + p.slice(1);
          return `- ${displayName}: ${limit} characters, ${rules.tone.toLowerCase()}`;
        });

        const mostRestrictiveLimit = Math.min(
          ...normalizedPlatforms.map((p: string) => PLATFORM_TEXT_LIMITS[p as Platform])
        );

        platformContextSection = `
=== TARGET PLATFORMS ===
This post will be published to the following platforms. Write content that works across all of them, respecting the most restrictive character limit:
${platformDetails.join('\n')}
Most restrictive limit: ${mostRestrictiveLimit} characters. Your post MUST fit within this limit.
`;
      }
    }

    // Build generation prompt
    let prompt = '';
    
    // User prompt takes absolute highest priority - always use userPrompt if provided, otherwise fallback to campaign.description for new generation only
    const primaryUserRequest = userPrompt || (campaign?.description && !refinementPrompt && !existingContent ? campaign.description : null);
    
    if (refinementPrompt && existingContent) {
      // Refinement mode
      // User prompt takes precedence over refinement prompt if provided
      
      prompt = `You are refining an existing social media post for ${brandContext.brandName}.

INFORMATION SOURCES:
${websiteContent?.source === 'vertex_search' && websiteContent.dataStoreId ? `
- Vertex AI Search: You have access to the brand's complete website via Vertex AI Search (datastore ID: ${websiteContent.dataStoreId}). 
  Use it to find relevant brand information, products, services, or any details that help fulfill the user's request.
  Query the website whenever you need specific information not provided in the sections below.
` : ''}
- Google Search: You have access to Google Search to find current, up-to-date information about:
  * Recent trends and developments in the industry
  * Current statistics and market data
  * Expert opinions and insights
  * Real-world examples and case studies
  Use Google Search to enhance the post with timely, relevant information.

CRITICAL RULE: You MUST ONLY use information from the sections below${websiteContent ? ', the website content/tool provided above' : ''}, and Google Search results. DO NOT invent, fabricate, or make up ANY information including: target audience characteristics, products, customers, metrics, news, or content themes. Use Google Search to find current, relevant information to enhance the post.


${primaryUserRequest ? `USER REQUEST (HIGHEST PRIORITY - FOLLOW THIS EXACTLY):
${primaryUserRequest}

` : ''}EXISTING POST:
${existingContent}

${primaryUserRequest ? '' : `REFINEMENT REQUEST:
${refinementPrompt}

`}=== BRAND IDENTITY (REQUIRED - USE ONLY THESE VALUES) ===
- Brand Name: ${brandContext.brandName}
${brandContext.keyMessages ? `- Key Messages: ${brandContext.keyMessages}` : ''}

CRITICAL: You MUST use ONLY the brand identity provided above. DO NOT invent or modify these values.

${targetAudienceContext ? `=== TARGET AUDIENCE ===\n- Description: ${targetAudienceContext.description}\n\nNote: Use the website content/tool above to find additional audience insights if needed.` : `=== TARGET AUDIENCE ===\nNot specified - refer to website content for audience insights if available, or create general engaging content.`}


${previouslyGeneratedContext}

${campaign ? `CAMPAIGN CONTEXT:\n- Name: ${campaign.name}\n${campaign.description ? `- Description: ${campaign.description}` : ''}\n` : ''}

${goal ? `GOAL: ${goal}\n` : ''}
${postFocus ? `POST FOCUS: ${postFocus}\n` : ''}
${voice ? `VOICE: ${voice}\n` : ''}
${includeHashtags === 'always' ? 'INCLUDE HASHTAGS: Yes, add relevant hashtags\n' : includeHashtags === 'never' ? 'INCLUDE HASHTAGS: No, do not include hashtags\n' : includeHashtags === 'sometimes' ? 'INCLUDE HASHTAGS: Include hashtags if appropriate\n' : ''}
${includeEmojis === 'always' ? 'INCLUDE EMOJIS: Yes, add emojis to the post\n' : includeEmojis === 'never' ? 'INCLUDE EMOJIS: No, do not include emojis\n' : includeEmojis === 'sometimes' ? 'INCLUDE EMOJIS: Use emojis if appropriate\n' : ''}

${primaryUserRequest ? `CRITICAL: The user's request above is the PRIMARY directive. Follow it exactly. Use the brand context below only to inform tone and style, but the user's request takes absolute priority.` : 'Refine the post according to the refinement request while maintaining brand voice and ensuring it\'s engaging and appropriate for social media. Use ONLY the information provided in Brand DNA section above.'}
${platformContextSection}
CRITICAL: Output ONLY the refined post text content as plain text. Do NOT include any markdown formatting (no asterisks *, no bold **text**, no headers #, no bullet points with *, no code blocks). Do NOT include any explanations, headers, labels, or formatting like "Here's a social media post" or "**Post Copy:**" or "**Image/Video Suggestion:**". Return ONLY plain text that can be directly used in the social media post. Use regular line breaks for paragraphs, but no markdown syntax whatsoever.

CRITICAL: You MUST complete the entire post. Do NOT cut off mid-sentence. Ensure the post has a proper ending with complete sentences. The post must be fully formed and complete.`;
    } else {
      // New generation mode
      prompt = `You are creating a social media post for ${brandContext.brandName}.

INFORMATION SOURCES:
${websiteContent?.source === 'vertex_search' && websiteContent.dataStoreId ? `
- Vertex AI Search: You have access to the brand's complete website via Vertex AI Search (datastore ID: ${websiteContent.dataStoreId}). 
  Use it to find relevant brand information, products, services, or any details that help fulfill the user's request.
  Query the website whenever you need specific information not provided in the sections below.
` : ''}
- Google Search: You have access to Google Search to find current, up-to-date information about:
  * Recent trends and developments in the industry
  * Current statistics and market data
  * Expert opinions and insights
  * Real-world examples and case studies
  Use Google Search to enhance the post with timely, relevant information.

CRITICAL RULE: You MUST ONLY use information from the sections below${websiteContent ? ', the website content/tool provided above' : ''}, and Google Search results. DO NOT invent, fabricate, or make up ANY information including: target audience characteristics, products, customers, metrics, news, or content themes. Use Google Search to find current, relevant information to enhance the post.


${primaryUserRequest ? `USER REQUEST (HIGHEST PRIORITY - FOLLOW THIS EXACTLY):
${primaryUserRequest}

CRITICAL: The user's request above is the PRIMARY directive. Follow it exactly. Use the brand context below only to inform tone and style, but the user's request takes absolute priority. Create content that directly addresses what the user asked for.

` : ''}=== BRAND IDENTITY (REQUIRED - USE ONLY THESE VALUES) ===
- Brand Name: ${brandContext.brandName}
${brandContext.keyMessages ? `- Key Messages: ${brandContext.keyMessages}` : ''}

CRITICAL: You MUST use ONLY the brand identity provided above. DO NOT invent or modify these values.

${targetAudienceContext ? `=== TARGET AUDIENCE ===\n- Description: ${targetAudienceContext.description}\n\nNote: Use the website content/tool above to find additional audience insights if needed.` : `=== TARGET AUDIENCE ===\nNot specified - refer to website content for audience insights if available, or create general engaging content.`}


${previouslyGeneratedContext}

${campaign ? `CAMPAIGN CONTEXT:\n- Name: ${campaign.name}\n${campaign.description && !primaryUserRequest ? `- Description: ${campaign.description}` : ''}\n` : ''}

${goal ? `GOAL: ${goal}\n` : ''}
${postFocus ? `POST FOCUS: ${postFocus}\n` : ''}
${voice ? `VOICE: ${voice}\n` : ''}
${includeHashtags === 'always' ? 'INCLUDE HASHTAGS: Yes, add relevant hashtags\n' : includeHashtags === 'never' ? 'INCLUDE HASHTAGS: No, do not include hashtags\n' : includeHashtags === 'sometimes' ? 'INCLUDE HASHTAGS: Include hashtags if appropriate\n' : ''}
${includeEmojis === 'always' ? 'INCLUDE EMOJIS: Yes, add emojis to the post\n' : includeEmojis === 'never' ? 'INCLUDE EMOJIS: No, do not include emojis\n' : includeEmojis === 'sometimes' ? 'INCLUDE EMOJIS: Use emojis if appropriate\n' : ''}

${primaryUserRequest ? '' : 'Create an engaging social media post that aligns with the brand voice and guidelines. Make it authentic, valuable, and appropriate for the target audience. Use ONLY the information provided in Brand DNA section above. Before using any value, verify it exists in the provided section above.'}
${platformContextSection}
${effectiveLanguage && effectiveLanguage !== 'en' ? `CRITICAL LANGUAGE REQUIREMENT: Generate the post content entirely in the language with code "${effectiveLanguage}". All text, including hashtags if included, must be in this language. Do NOT mix languages.` : ''}

CRITICAL: Output ONLY the post text content as plain text. Do NOT include any markdown formatting (no asterisks *, no bold **text**, no headers #, no bullet points with *, no code blocks). Do NOT include any explanations, headers, labels, or formatting like "Here's a social media post" or "**Post Copy:**" or "**Image/Video Suggestion:**". Return ONLY plain text that can be directly used in the social media post. Use regular line breaks for paragraphs, but no markdown syntax whatsoever.

CRITICAL: You MUST complete the entire post. Do NOT cut off mid-sentence. Ensure the post has a proper ending with complete sentences. The post must be fully formed and complete.`;
    }

    // Generate content with Vertex AI using shared helper
    const model = getVertexAIModel(TEXT_MODEL);

    // Build generation request config
    interface GenerationRequest {
      contents: Array<{
        role: 'user' | 'model';
        parts: Array<{ text: string }>;
      }>;
      generationConfig: {
        temperature: number;
        maxOutputTokens: number;
        topP: number;
        topK: number;
      };
      tools?: Array<{
        google_search?: Record<string, never>;
        retrieval?: {
          vertexAiSearch?: {
            datastore: string;
          };
        };
      }> | undefined;
    }

    // Build tools using shared helper - enable both Google Search and Vertex AI Search
    const tools = buildToolsForGeneration({
      enableGoogleSearch: true,
      enableVertexAISearch: websiteContent?.source === 'vertex_search' && !!websiteContent.dataStoreId,
      vertexAISearchDataStoreId: websiteContent?.dataStoreId,
    });

    const generationRequest: GenerationRequest = {
      contents: [{
        role: 'user',
        parts: [{ text: prompt }]
      }],
      generationConfig: {
        temperature: 0.9,
        maxOutputTokens: 8192, // Increased to prevent truncation - Gemini 3 Flash supports up to 8192 output tokens
        topP: 0.95,
        topK: 40,
      },
      tools,
      // Use MINIMAL thinking for faster responses
      // Gemini 3 Flash has thinking enabled by default at HIGH level
      // MINIMAL reduces latency - content generation doesn't need deep reasoning
      thinkingConfig: {
        thinkingLevel: 'MINIMAL',
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any;

    if (tools && tools.length > 0) {
      console.log('[Generation] Enabling tools:', tools.map(t => t.retrieval ? 'Vertex AI Search' : 'Google Search').join(', '));
    }

    // Use rate limiter + retry with truncated exponential backoff as per Google's recommendations
    const result = await textGenerationLimiter.execute(async () => {
      return await retryWithBackoff(async () => {
        return await model.generateContent(generationRequest);
      }, {
        maxRetries: 5, // Increased retries as per Google's recommendation
        initialDelayMs: 1000, // Start with 1s delay
        maxDelayMs: 30000, // Max 30s delay (truncated exponential backoff)
        backoffMultiplier: 2, // Double delay on each retry
        retryableErrors: (error: unknown) => {
          if (error instanceof Error) {
            const message = error.message.toLowerCase();
            return (
              message.includes('429') ||
              message.includes('rate limit') ||
              message.includes('resource exhausted') ||
              message.includes('too many requests') ||
              message.includes('quota exceeded')
            );
          }
          return false;
        }
      });
    });

    const response = result.response;
    const candidate = response.candidates?.[0];
    let generatedText = candidate?.content?.parts?.[0]?.text || '';
    const finishReason = candidate?.finishReason;
    
    // If truncated, retry with continuation prompt to complete the post
    if (finishReason === 'MAX_TOKENS' && generatedText) {
      // Check if text ends mid-sentence
      const endsWithPunctuation = generatedText.match(/[.!?]\s*$/);
      const endsMidSentence = !endsWithPunctuation && generatedText.trim().length > 0;
      
      if (endsMidSentence) {
        // Try to complete the truncated post
        try {
          const continuationPrompt = `Complete the following social media post. It was cut off mid-sentence. Finish it naturally with proper punctuation. Do not repeat any content, just complete it:

${generatedText}

Complete the post:`;
          
          const continuationResult = await textGenerationLimiter.execute(async () => {
            return await model.generateContent({
              contents: [{
                role: 'user',
                parts: [{ text: continuationPrompt }]
              }],
              generationConfig: {
                temperature: 0.9,
                maxOutputTokens: 2048, // Enough to complete the post
                topP: 0.95,
                topK: 40,
              },
              tools, // Use same tools for continuation
              thinkingConfig: {
                thinkingLevel: 'MINIMAL',
              },
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
            } as any);
          });
          
          const continuationResponse = continuationResult.response;
          const continuationCandidate = continuationResponse.candidates?.[0];
          const continuationText = continuationCandidate?.content?.parts?.[0]?.text || '';
          
          if (continuationText) {
            // Append continuation, ensuring no duplication
            const lastSentence = generatedText.trim().split(/[.!?]\s*/).pop() || '';
            const continuationStarts = continuationText.trim().substring(0, Math.min(50, continuationText.length));
            
            // If continuation doesn't start with the last sentence, append it
            if (!continuationStarts.toLowerCase().includes(lastSentence.toLowerCase().substring(0, 20))) {
              generatedText = generatedText.trim() + ' ' + continuationText.trim();
            } else {
              // Continuation might have repeated content, just use the original
              generatedText = generatedText.trim();
            }
            
            // Ensure it ends with punctuation
            if (!generatedText.match(/[.!?]\s*$/)) {
              generatedText = generatedText.trim() + '.';
            }
          }
        } catch (continuationError) {
          // If continuation fails, at least ensure the text ends properly
          console.warn('Failed to complete truncated post:', continuationError);
          if (!generatedText.match(/[.!?]\s*$/)) {
            generatedText = generatedText.trim() + '.';
          }
        }
      } else if (!endsWithPunctuation) {
        // Text ends but without punctuation - add it
        generatedText = generatedText.trim() + '.';
      }
    }
    
    if (!generatedText) {
      throw new Error('No content generated from Gemini');
    }

    // Clean up any unwanted formatting or headers that might have been included
    // Remove common patterns like "Here's a social media post", "**Post Copy:**", etc.
    generatedText = generatedText
      .replace(/^.*?Here's a social media post.*?:?\s*/i, '')
      .replace(/^.*?Post Copy.*?:?\s*/i, '')
      .replace(/^\*\*Post Copy:\*\*\s*/i, '')
      .replace(/^\*\*Image\/Video Suggestion:\*\*.*?\n\n/gi, '')
      .replace(/^---\s*/gm, '')
      .replace(/^\*\*.*?:\*\*\s*/gm, '')
      // Remove markdown formatting
      .replace(/\*\*([^*]+)\*\*/g, '$1') // Remove bold **text**
      .replace(/\*([^*]+)\*/g, '$1') // Remove italic *text*
      .replace(/^#{1,6}\s+/gm, '') // Remove markdown headers (# Header)
      .replace(/^\*\s+/gm, '') // Remove bullet points (* item)
      .replace(/^-\s+/gm, '') // Remove bullet points (- item)
      .replace(/^\d+\.\s+/gm, '') // Remove numbered lists (1. item)
      .replace(/`([^`]+)`/g, '$1') // Remove inline code `code`
      .replace(/```[\s\S]*?```/g, '') // Remove code blocks
      .replace(/\[([^\]]+)\]\([^\)]+\)/g, '$1') // Remove markdown links [text](url) -> text
      .trim();

    // Calculate token usage and credits
    const usageMetadata = response.usageMetadata;
    const promptTokens = usageMetadata?.promptTokenCount || 0;
    const outputTokens = usageMetadata?.candidatesTokenCount || 0;
    const creditsUsed = calculateCreditsFromTokens(promptTokens, outputTokens);

    // Prepare response data first (before recording credits)
    const responseData = {
      success: true,
      content: generatedText.trim(),
      tokenUsage: {
        creditsUsed,
        promptTokens,
        outputTokens,
        totalTokens: promptTokens + outputTokens,
      },
    };

    // Record credits ONLY after successful generation and response preparation
    // This ensures credits are only deducted if the operation fully succeeds
    // IMPORTANT: Skip recording for internal calls - the parent operation will record combined credits
    if (creditsUsed > 0 && !isInternalCall) {
      try {
        // Fetch workspace name for metadata
        let workspaceName: string | undefined;
        if (workspaceId) {
          try {
            const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
            if (workspaceDoc.exists) {
              workspaceName = workspaceDoc.data()?.name;
            }
          } catch (error) {
            console.error('Error fetching workspace name:', error);
          }
        }

        await recordAICreditUsage(userId, creditsUsed, {
          workspaceId,
          workspaceName,
          operation: 'generate-text',
          tokenUsage: {
            promptTokens,
            outputTokens,
            totalTokens: promptTokens + outputTokens,
          },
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
    const locale = getLocaleFromRequest(request)
    return NextResponse.json(
      { 
        error: getTranslatedError(locale, 'failed', 'Failed to generate post'),
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}

