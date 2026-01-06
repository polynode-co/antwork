import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { BrandDNA } from '@/types/database';
import { VertexAI } from '@google-cloud/vertexai';
import { calculateCreditsFromTokens } from '@/lib/ai-credits';
import { checkAICredits } from '@/lib/quota-helpers';
import { recordAICreditUsage } from '@/lib/stripe-usage-tracking';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { retryWithBackoff } from '@/lib/utils/retry';
import { textGenerationLimiter } from '@/lib/utils/rate-limiter';
import { getLocaleFromRequest, getTranslatedError } from '@/lib/api-i18n';

const adminDb = getAdminDb();

// Initialize Vertex AI
// Use global endpoint as recommended by Google to reduce 429 errors
// See: https://docs.cloud.google.com/vertex-ai/generative-ai/docs/provisioned-throughput/error-code-429
const PROJECT_ID = process.env.NEXT_PUBLIC_PROJECT_ID || 'antwork-app-dev-01';

const vertexAI = new VertexAI({
  project: PROJECT_ID,
  location: 'global',
  apiEndpoint: 'aiplatform.googleapis.com',
});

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
  const hasToneInBrandDna = brandDna.contentGuidelines?.toneOfVoice && 
                            Array.isArray(brandDna.contentGuidelines.toneOfVoice) && 
                            brandDna.contentGuidelines.toneOfVoice.length > 0;
  const hasToneParam = toneOfVoiceParam && toneOfVoiceParam.trim().length > 0;
  
  if (!hasToneInBrandDna && !hasToneParam) {
    missing.push('Tone of Voice in Content Guidelines');
  }
  
  if (missing.length > 0) {
    return `Brand DNA incomplete. Please complete the following fields: ${missing.join(', ')}`;
  }
  
  return null;
}

/**
 * Fetch website content using Firecrawl scrape
 * Returns raw content for AI to analyze - more flexible than rigid extraction
 */
async function fetchWebsiteContentWithFirecrawl(website: string): Promise<string | null> {
  try {
    console.log('[Firecrawl Fallback] Scraping website content:', website);
    
    // Import Firecrawl
    const Firecrawl = (await import('@mendable/firecrawl-js')).default;
    const apiKey = process.env.FIRECRAWL_API_KEY;
    
    if (!apiKey) {
      console.log('[Firecrawl Fallback] FIRECRAWL_API_KEY not configured');
      return null;
    }

    const firecrawl = new Firecrawl({ apiKey });

    // Use Firecrawl scrape (not extract) to get full content
    // Let AI decide what's relevant instead of forcing a schema
    const result = await firecrawl.scrape(website, {
      formats: ['markdown'],
      onlyMainContent: true, // Skip nav, footer, etc.
      timeout: 30000, // 30 seconds
    });

    // Get markdown content
    let content = '';
    if (result && typeof result === 'object') {
      const resultObj = result as { markdown?: string; content?: string };
      content = resultObj.markdown || resultObj.content || '';
    }

    if (content && content.length > 0) {
      // Limit content to first ~3000 chars to avoid token limits
      const truncatedContent = content.substring(0, 3000);
      console.log('[Firecrawl Fallback] Successfully scraped website content (' + truncatedContent.length + ' chars)');
      return truncatedContent;
    }

    console.log('[Firecrawl Fallback] No content scraped');
    return null;
  } catch (error) {
    console.error('[Firecrawl Fallback] Error:', error);
    return null;
  }
}

/**
 * Fetch dynamic website content with two-tier approach:
 * 1. Vertex AI Search (uses RAG tool during generation - no pre-query needed)
 * 2. Firecrawl scrape (provides raw website content for AI to analyze)
 * 
 * This returns raw content instead of structured data, letting the AI
 * decide what information is relevant for the specific generation task.
 */
async function fetchWebsiteContent(workspaceId: string): Promise<{
  content: string;
  source: 'vertex_search' | 'firecrawl';
  dataStoreId?: string; // For Vertex AI Search RAG tool
} | null> {
  try {
    // Get workspace searchConfig and Brand DNA
    const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
    if (!workspaceDoc.exists) {
      console.log('[Website Content] Workspace not found');
      return null;
    }

    const workspace = workspaceDoc.data();
    const searchConfig = workspace?.searchConfig;

    // TIER 1: Use Vertex AI Search RAG (if indexed)
    // Note: We don't pre-query - instead we return the dataStoreId
    // so Gemini can use it as a retrieval tool during generation
    if (searchConfig?.dataStoreId && searchConfig.status === 'indexed') {
      console.log('[Website Content] ✓ Tier 1: Vertex AI Search available (will use RAG tool)');
      return {
        content: '', // Empty - will use RAG tool instead
        source: 'vertex_search',
        dataStoreId: searchConfig.dataStoreId,
      };
    }

    console.log('[Website Content] Vertex AI Search not ready (status: ' + searchConfig?.status + '), trying Tier 2');

    // TIER 2: Scrape website with Firecrawl (if website available)
    const brandDnaQuery = await adminDb.collection('brand_dna').doc(workspaceId).get();
    if (brandDnaQuery.exists) {
      const brandDna = brandDnaQuery.data();
      const website = brandDna?.brandIdentity?.website;

      if (website) {
        console.log('[Website Content] Tier 2: Scraping website with Firecrawl');
        const scrapedContent = await fetchWebsiteContentWithFirecrawl(website);
        
        if (scrapedContent) {
          console.log('[Website Content] ✓ Tier 2 Success: Using Firecrawl scraped content');
          return {
            content: scrapedContent,
            source: 'firecrawl',
          };
        }
      }
    }

    // No website content available
    console.log('[Website Content] No website content available (will use only Brand DNA)');
    return null;
  } catch (error) {
    console.error('[Website Content] Error fetching website content:', error);
    return null;
  }
}

/**
 * Format previously generated posts for prompt to ensure uniqueness
 * Optimized to be concise to save tokens while maintaining uniqueness guidance
 */
function formatPreviouslyGeneratedPosts(
  previouslyGeneratedPosts?: Array<{
    content: string;
    theme?: string;
    primaryPurpose?: string;
    postStructure?: string;
    toneOfVoice?: string;
    targetAudience?: string;
    length?: string;
  }>
): string {
  if (!previouslyGeneratedPosts || previouslyGeneratedPosts.length === 0) {
    return '';
  }

  // Limit to last 5 posts to save tokens while still ensuring uniqueness
  const recentPosts = previouslyGeneratedPosts.slice(0, 5);
  
  const parts: string[] = [];
  parts.push('\n=== PREVIOUSLY GENERATED POSTS (AVOID REPETITION) ===');
  parts.push(`Already generated ${recentPosts.length} post(s). REQUIREMENTS:`);
  parts.push('- Use DIFFERENT angles and approaches');
  parts.push('- Use DIFFERENT angles and approaches');
  parts.push('- Vary hooks, storytelling, and CTAs');
  parts.push('- Do NOT repeat phrases or messaging patterns');
  parts.push('\nPrevious posts (content previews):');
  
  recentPosts.forEach((post, idx) => {
    // Truncate content to 200 chars to save tokens while showing enough context
    const contentPreview = post.content.substring(0, 200).trim();
    parts.push(`${idx + 1}. [${post.theme || 'N/A'}] ${contentPreview}${post.content.length > 200 ? '...' : ''}`);
  });
  
  parts.push('\nCRITICAL: Your new post must be UNIQUE. Use different data points and angles.');
  
  return parts.join('\n');
}

export async function POST(request: NextRequest) {
  try {
    // Check if this is an internal server-to-server call
    // Internal calls can pass userId in X-Internal-User-Id header
    const internalUserId = request.headers.get('X-Internal-User-Id');
    let userId: string;

    if (internalUserId && internalUserId.trim() !== '') {
      // Internal server call - use provided userId
      userId = internalUserId;
    } else {
      // External client call - verify authentication
      const authResult = await verifyAuthOrRespond(request);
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
      contentTheme,
      postStructure,
      primaryPurpose,
      toneOfVoice,
      length,
      includeHashtags,
      existingContent,
      refinementPrompt,
      userPrompt, // User's direct prompt - takes highest priority
      previouslyGeneratedPosts, // Previously generated posts for uniqueness
      language, // Language code for content generation (e.g., 'en', 'es', 'fr')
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
    // Pass toneOfVoice parameter so it can override Brand DNA requirement
    const brandDnaValidationError = validateBrandDNA(brandDna, toneOfVoice);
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

    // Build brand context from Brand DNA
    const brandContext = {
      brandName: brandDna.brandIdentity?.brandName || brandName,
      keyMessages: brandDna.contentGuidelines?.keyMessages || '',
    };

    // Target audience context (optional - from campaign settings or parameter)
    // In new architecture, detailed audience info should come from website via Vertex AI Search
    const targetAudienceContext = targetAudience ? {
      description: targetAudience,
    } : null;

    // Log which tier/source we're using for additional context
    if (websiteContent?.source === 'vertex_search') {
      console.log('[Generation] ✓ Tier 1: Vertex AI Search available (will use RAG tool with datastore)');
    } else if (websiteContent?.source === 'firecrawl') {
      console.log('[Generation] ✓ Tier 2: Using Firecrawl scraped content as additional context');
    } else {
      console.log('[Generation] Using only Brand DNA (no website content available)');
    }

    const previouslyGeneratedContext = formatPreviouslyGeneratedPosts(previouslyGeneratedPosts);

    // Determine content length guidance
    let lengthGuidance = '';
    if (length) {
      if (length.includes('Very Short')) {
        lengthGuidance = '1-2 sentences, very concise';
      } else if (length.includes('Short')) {
        lengthGuidance = '2-3 sentences, concise';
      } else if (length.includes('Medium')) {
        lengthGuidance = '1-2 paragraphs, moderate length';
      } else if (length.includes('Long')) {
        lengthGuidance = '3+ paragraphs, detailed';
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

${websiteContent?.source === 'vertex_search' && websiteContent.dataStoreId ? `
INFORMATION SOURCE:
You have access to the brand's complete website via Vertex AI Search (datastore ID: ${websiteContent.dataStoreId}). 
Use it to find relevant brand information, products, services, or any details that help fulfill the user's request.
Query the website whenever you need specific information not provided in the sections below.
` : ''}
${websiteContent?.source === 'firecrawl' && websiteContent.content ? `
WEBSITE CONTENT (Additional Context):
Below is content from the brand's website. Use this to find relevant information for the post:
---
${websiteContent.content}
---
` : ''}

CRITICAL RULE: You MUST ONLY use information from the sections below${websiteContent ? ' AND the website content/tool provided above' : ''}. DO NOT invent, fabricate, or make up ANY information including: target audience characteristics, products, customers, metrics, news, or content themes.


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

${contentTheme ? `CONTENT THEME: ${contentTheme}\n` : ''}
${postStructure ? `POST STRUCTURE: ${postStructure}\n` : ''}
${primaryPurpose ? `PRIMARY PURPOSE: ${primaryPurpose}\n` : ''}
${toneOfVoice ? `TONE OF VOICE: ${toneOfVoice}\n` : ''}
${lengthGuidance ? `LENGTH: ${lengthGuidance}\n` : ''}
${includeHashtags === 'always' ? 'INCLUDE HASHTAGS: Yes, add relevant hashtags\n' : includeHashtags === 'never' ? 'INCLUDE HASHTAGS: No, do not include hashtags\n' : ''}

${primaryUserRequest ? `CRITICAL: The user's request above is the PRIMARY directive. Follow it exactly. Use the brand context below only to inform tone and style, but the user's request takes absolute priority.` : 'Refine the post according to the refinement request while maintaining brand voice and ensuring it\'s engaging and appropriate for social media. Use ONLY the information provided in Brand DNA section above.'}

CRITICAL: Output ONLY the refined post text content as plain text. Do NOT include any markdown formatting (no asterisks *, no bold **text**, no headers #, no bullet points with *, no code blocks). Do NOT include any explanations, headers, labels, or formatting like "Here's a social media post" or "**Post Copy:**" or "**Image/Video Suggestion:**". Return ONLY plain text that can be directly used in the social media post. Use regular line breaks for paragraphs, but no markdown syntax whatsoever.

CRITICAL: You MUST complete the entire post. Do NOT cut off mid-sentence. Ensure the post has a proper ending with complete sentences. The post must be fully formed and complete.`;
    } else {
      // New generation mode
      prompt = `You are creating a social media post for ${brandContext.brandName}.

${websiteContent?.source === 'vertex_search' && websiteContent.dataStoreId ? `
INFORMATION SOURCE:
You have access to the brand's complete website via Vertex AI Search (datastore ID: ${websiteContent.dataStoreId}). 
Use it to find relevant brand information, products, services, or any details that help fulfill the user's request.
Query the website whenever you need specific information not provided in the sections below.
` : ''}
${websiteContent?.source === 'firecrawl' && websiteContent.content ? `
WEBSITE CONTENT (Additional Context):
Below is content from the brand's website. Use this to find relevant information for the post:
---
${websiteContent.content}
---
` : ''}

CRITICAL RULE: You MUST ONLY use information from the sections below${websiteContent ? ' AND the website content/tool provided above' : ''}. DO NOT invent, fabricate, or make up ANY information including: target audience characteristics, products, customers, metrics, news, or content themes.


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

${contentTheme ? `CONTENT THEME: ${contentTheme}\n` : ''}
${postStructure ? `POST STRUCTURE: ${postStructure}\n` : ''}
${primaryPurpose ? `PRIMARY PURPOSE: ${primaryPurpose}\n` : ''}
${toneOfVoice ? `TONE OF VOICE: ${toneOfVoice}\n` : ''}
${lengthGuidance ? `LENGTH: ${lengthGuidance}\n` : ''}
${includeHashtags === 'always' ? 'INCLUDE HASHTAGS: Yes, add relevant hashtags\n' : includeHashtags === 'never' ? 'INCLUDE HASHTAGS: No, do not include hashtags\n' : includeHashtags === 'sometimes' ? 'INCLUDE HASHTAGS: Include hashtags if appropriate\n' : ''}

${primaryUserRequest ? '' : 'Create an engaging social media post that aligns with the brand voice and guidelines. Make it authentic, valuable, and appropriate for the target audience. Use ONLY the information provided in Brand DNA section above. Before using any value, verify it exists in the provided section above.'}

${language && language !== 'en' ? `CRITICAL LANGUAGE REQUIREMENT: Generate the post content entirely in the language with code "${language}". All text, including hashtags if included, must be in this language. Do NOT mix languages.` : ''}

CRITICAL: Output ONLY the post text content as plain text. Do NOT include any markdown formatting (no asterisks *, no bold **text**, no headers #, no bullet points with *, no code blocks). Do NOT include any explanations, headers, labels, or formatting like "Here's a social media post" or "**Post Copy:**" or "**Image/Video Suggestion:**". Return ONLY plain text that can be directly used in the social media post. Use regular line breaks for paragraphs, but no markdown syntax whatsoever.

CRITICAL: You MUST complete the entire post. Do NOT cut off mid-sentence. Ensure the post has a proper ending with complete sentences. The post must be fully formed and complete.`;
    }

    // Generate content with Vertex AI
    const model = vertexAI.getGenerativeModel({
      model: 'gemini-3-flash-preview',
    });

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
        googleSearchRetrieval: {
          dataStore: string;
        };
      }> | undefined;
    }

    const generationRequest: GenerationRequest = {
      contents: [{
        role: 'user',
        parts: [{ text: prompt }]
      }],
      generationConfig: {
        temperature: 0.9,
        maxOutputTokens: 8192, // Increased to prevent truncation - Gemini 2.5 Flash supports up to 8192 output tokens
        topP: 0.95,
        topK: 40,
      },
    };

    // Add Vertex AI Search grounding tool if available (Tier 1)
    if (websiteContent?.source === 'vertex_search' && websiteContent.dataStoreId) {
      console.log('[Generation] Enabling Vertex AI Search grounding with datastore:', websiteContent.dataStoreId);
      generationRequest.tools = [{
        googleSearchRetrieval: {
          dataStore: `projects/${process.env.GCP_PROJECT_ID}/locations/${process.env.GCP_LOCATION || 'us-central1'}/collections/default_collection/dataStores/${websiteContent.dataStoreId}`
        }
      }];
    }

    // Use rate limiter + retry with truncated exponential backoff as per Google's recommendations
    const result = await textGenerationLimiter.execute(async () => {
      return await retryWithBackoff(async () => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return await model.generateContent(generationRequest as any);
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
            });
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

    // Deduct credits and record overage to Stripe
    if (creditsUsed > 0) {
      try {
        await recordAICreditUsage(userId, creditsUsed);
      } catch (error) {
        console.error('Error recording AI credit usage:', error);
        // Don't fail the request if credit recording fails
      }
    }

    return NextResponse.json({
      success: true,
      content: generatedText.trim(),
      tokenUsage: {
        creditsUsed,
        promptTokens,
        outputTokens,
        totalTokens: promptTokens + outputTokens,
      },
    });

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

