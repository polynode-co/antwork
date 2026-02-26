import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { BrandDNA, Workspace, resolveBilingualArray } from '@/types/database';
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
  buildToolsForGeneration,
  TEXT_MODEL,
} from '@/lib/ai/shared-helpers';
import { PLATFORM_TEXT_LIMITS, Platform } from '@/lib/platforms/common/text-validations';
import { PLATFORM_RULES } from '@/lib/platforms/common/platform-rules';
import { firestoreCache } from '@/lib/cache/firestore-cache';

const adminDb = getAdminDb();

export async function POST(request: NextRequest) {
  try {
    // Check for internal auth header first (from Cloud Tasks or other internal services)
    const internalUserId = request.headers.get('X-Internal-User-Id');
    let userId: string;
    let isInternalCall = false;

    if (internalUserId) {
      // Internal call - trust the X-Internal-User-Id header
      // IMPORTANT: Internal calls should NOT record credits here
      // The parent operation (e.g., generate-post) will record the combined credits
      userId = internalUserId;
      isInternalCall = true;
    } else {
      // External call - verify authentication and subscription
      const authResult = await verifyAuthAndSubscription(request);
      if (authResult instanceof NextResponse) {
        return authResult;
      }
      userId = authResult.userId;
    }

    const body = await request.json();
    const { workspaceId, baseContent, platforms, includeHashtags, includeEmojis } = body;

    const locale = getLocaleFromRequest(request);

    // Validate required fields
    if (!workspaceId || !baseContent || !platforms || !Array.isArray(platforms) || platforms.length === 0) {
      return NextResponse.json(
        { error: getTranslatedError(locale, 'missing_fields') + ': workspaceId, baseContent, and platforms are required' },
        { status: 400 }
      );
    }

    // Fetch brand DNA (with in-memory cache)
    // Social-first: gracefully handle missing brand DNA
    const brandDnaCacheKey = `brand_dna:${workspaceId}`;
    let brandDna = firestoreCache.get<BrandDNA>(brandDnaCacheKey);
    if (!brandDna) {
      const brandDnaQuery = await adminDb
        .collection('brand_dna')
        .where('workspaceId', '==', workspaceId)
        .limit(1)
        .get();

      if (brandDnaQuery.empty) {
        brandDna = { workspaceId, brandIdentity: { brandName: '' }, contentGuidelines: {} } as BrandDNA;
      } else {
        brandDna = brandDnaQuery.docs[0].data() as BrandDNA;
        firestoreCache.set(brandDnaCacheKey, brandDna);
      }
    }

    // Fetch workspace to check for Vertex AI Search configuration (with cache)
    const workspaceCacheKey = `workspace:${workspaceId}`;
    let datastoreId: string | undefined;
    let workspaceName: string | undefined;
    try {
      let workspace = firestoreCache.get<Workspace>(workspaceCacheKey);
      if (!workspace) {
        const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
        if (workspaceDoc.exists) {
          workspace = workspaceDoc.data() as Workspace;
          firestoreCache.set(workspaceCacheKey, workspace);
        }
      }
      if (workspace) {
        workspaceName = workspace.name;
        const searchConfig = workspace.searchConfig;
        if (searchConfig?.dataStoreId && searchConfig.status === 'active') {
          datastoreId = searchConfig.dataStoreId;
          console.log('[Optimize Platforms] ✓ Vertex AI Search available for brand grounding');
        }
      }
    } catch (error) {
      console.error('[Optimize Platforms] Error fetching workspace searchConfig:', error);
    }

    // Check AI credits before generation
    try {
      await checkAICredits(userId, platforms.length); // Estimate credits based on number of platforms
    } catch (error) {
      return NextResponse.json(
        {
          error: error instanceof Error ? error.message : 'Insufficient AI credits',
        },
        { status: 403 }
      );
    }

    // Build brand context
    const brandContext = buildBrandContext(brandDna, brandDna.brandIdentity?.brandName || 'the brand');

    // Build the optimization prompt
    const platformPrompts = platforms.map((platform: string) => {
      const normalizedPlatform = platform.toLowerCase() as Platform;
      const limit = PLATFORM_TEXT_LIMITS[normalizedPlatform] || 3000;
      const rules = PLATFORM_RULES[normalizedPlatform] || PLATFORM_RULES.facebook;

      return `
## ${platform.charAt(0).toUpperCase() + platform.slice(1)}
- Character limit: ${limit}
- Tone: ${rules.tone}
- Hashtags: ${includeHashtags === 'never' ? 'Do NOT include any hashtags' : includeHashtags === 'always' ? `Always include hashtags. ${rules.hashtagCount}` : rules.hashtagCount}
- Emojis: ${includeEmojis === 'never' ? 'Do NOT include emojis' : includeEmojis === 'always' ? 'Always include emojis where appropriate' : 'Use emojis if appropriate'}
- Tips: ${rules.tips}`;
    }).join('\n');

    // Build brand search instructions if datastore is available
    const brandSearchInstructions = datastoreId ? `
=== BRAND KNOWLEDGE RETRIEVAL ===
CRITICAL: You have a retrieval tool that searches the brand's knowledge base. Use it to find:
- Specific facts about the brand/company
- Products, services, and features
- Target audience insights
- Achievements and metrics
- Brand voice and positioning details

Search the brand knowledge base BEFORE generating content to ensure accuracy and brand alignment.
` : '';

    // === PROMPT RESTRUCTURING FOR IMPLICIT CACHING ===
    // Split into shared context (Turn 1) and per-request content (Turn 3).
    // For batches, Turn 1 is identical across posts → implicit cache hits.

    const sharedContext = `You are an expert social media content optimizer. Your task is to adapt a single piece of content for multiple social media platforms while maintaining the brand's voice and core message.

=== BRAND CONTEXT ===
- Brand Name: ${brandContext.brandName}
${brandContext.keyMessages ? `- Key Messages: ${brandContext.keyMessages}` : ''}
${brandDna.contentGuidelines?.toneOfVoice ? `- Brand Voice: ${resolveBilingualArray(brandDna.contentGuidelines.toneOfVoice, locale).join(', ')}` : ''}
${brandSearchInstructions}
=== PLATFORM REQUIREMENTS ===
${platformPrompts}

=== OUTPUT FORMAT ===
You MUST respond with a valid JSON object containing optimized content for each platform. Use the following exact format:

\`\`\`json
{
  "platform_name": "optimized content for that platform",
  "another_platform": "optimized content for another platform"
}
\`\`\`

Use lowercase platform names as keys (e.g., "x", "linkedin", "instagram", "facebook", "tiktok", "pinterest", "threads", "youtube").

CRITICAL:
- Output ONLY the JSON object, no additional text before or after
- STRICTLY respect each platform's character limit. The content MUST fit entirely within the limit — do NOT write content that would be cut off. For short-limit platforms like X (280 chars), write a complete, self-contained post that fits well within the limit including hashtags. Never leave a post half-finished or with truncated hashtags.
- If the original content is too long for a platform, condense and prioritize the key message rather than trying to fit everything. A shorter, complete post is always better than a longer, cut-off one.
- Count characters carefully: include hashtags, line breaks, emojis, and spaces in your character count.
- Do not include markdown formatting within the content (no ** or other markdown)
- Do not include citations like [cite: 1] in the content
- Make each version unique and platform-appropriate while keeping the core message`;

    const dynamicPrompt = `=== ORIGINAL CONTENT ===
${baseContent}

=== INSTRUCTIONS ===
${datastoreId ? '1. First, search the brand knowledge base for relevant brand information to enhance the content' : ''}
${datastoreId ? '2' : '1'}. Adapt the original content for each platform listed above
${datastoreId ? '3' : '2'}. Maintain the core message and brand voice across all versions
${datastoreId ? '4' : '3'}. Respect each platform's character limit
${datastoreId ? '5' : '4'}. Adjust the tone and format according to each platform's best practices
${datastoreId ? '6' : '5'}. ${includeHashtags === 'never' ? 'Do NOT include any hashtags' : includeHashtags === 'always' ? 'Always include relevant hashtags for each platform' : 'Include appropriate hashtags for each platform'}
${datastoreId ? '7' : '6'}. ${includeEmojis === 'never' ? 'Do NOT include emojis' : includeEmojis === 'always' ? 'Always include emojis where appropriate' : 'Use emojis if appropriate for each platform'}
${datastoreId ? '8' : '7'}. Keep the content authentic and valuable for each audience`;

    // Generate content with Vertex AI
    const model = getVertexAIModel(TEXT_MODEL);

    // Build tools for brand knowledge retrieval if datastore is available
    const tools = datastoreId
      ? buildToolsForGeneration({
          enableVertexAISearch: true,
          vertexAISearchDataStoreId: datastoreId,
        })
      : undefined;

    // Multi-turn format for implicit caching
    const generationRequest = {
      contents: [
        { role: 'user' as const, parts: [{ text: sharedContext }] },
        { role: 'model' as const, parts: [{ text: 'Understood. Ready to optimize content for each platform.' }] },
        { role: 'user' as const, parts: [{ text: dynamicPrompt }] },
      ],
      generationConfig: {
        temperature: 0.8,
        maxOutputTokens: 8192,
        topP: 0.95,
        topK: 40,
      },
      ...(tools && { tools }),
      thinkingConfig: {
        thinkingLevel: 'MINIMAL',
      },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any;

    // Use rate limiter + retry with backoff
    const result = await textGenerationLimiter.execute(async () => {
      return await retryWithBackoff(async () => {
        return await model.generateContent(generationRequest);
      }, {
        maxRetries: 3,
        initialDelayMs: 1000,
        maxDelayMs: 10000,
        backoffMultiplier: 2,
        retryableErrors: (error: unknown) => {
          if (error instanceof Error) {
            const message = error.message.toLowerCase();
            return (
              message.includes('429') ||
              message.includes('rate limit') ||
              message.includes('resource exhausted') ||
              message.includes('too many requests')
            );
          }
          return false;
        }
      });
    });

    const response = result.response;
    const candidate = response.candidates?.[0];
    let generatedText = candidate?.content?.parts?.[0]?.text || '';

    if (!generatedText) {
      throw new Error('No content generated');
    }

    // Parse the JSON response
    let platformTexts: Record<string, string> = {};

    // Try to extract JSON from the response (handle both complete and truncated code blocks)
    let jsonMatch = generatedText.match(/```json\s*([\s\S]*?)\s*```/);
    if (jsonMatch) {
      generatedText = jsonMatch[1];
    } else {
      // Handle truncated response where closing ``` is missing
      jsonMatch = generatedText.match(/```json\s*([\s\S]*)/);
      if (jsonMatch) {
        generatedText = jsonMatch[1];
      }
    }

    // Clean up potential issues
    generatedText = generatedText.trim();
    if (!generatedText.startsWith('{')) {
      // Try to find the JSON object
      const startIndex = generatedText.indexOf('{');
      if (startIndex !== -1) {
        generatedText = generatedText.substring(startIndex);
      }
    }

    // Try to parse JSON, with fallback for truncated responses
    try {
      // First, try direct parse
      platformTexts = JSON.parse(generatedText);
    } catch {
      console.log('[Optimize Platforms] Direct JSON parse failed, attempting to repair truncated JSON...');

      // Try to repair truncated JSON by extracting complete key-value pairs
      platformTexts = {};

      // Match complete "platform": "content" pairs (handles multiline content with escaped quotes)
      const pairRegex = /"([a-z]+)":\s*"((?:[^"\\]|\\.)*)"/g;
      let match;

      while ((match = pairRegex.exec(generatedText)) !== null) {
        const platform = match[1];
        // Unescape the content
        const content = match[2]
          .replace(/\\n/g, '\n')
          .replace(/\\"/g, '"')
          .replace(/\\\\/g, '\\');
        platformTexts[platform] = content;
      }

      if (Object.keys(platformTexts).length === 0) {
        console.error('[Optimize Platforms] Failed to extract any platform content from:', generatedText.substring(0, 500));
        throw new Error('Failed to parse optimized content');
      }

      console.log(`[Optimize Platforms] Recovered ${Object.keys(platformTexts).length} platform(s) from truncated response`);
    }

    // Validate and clean up the response
    const validatedPlatformTexts: Record<string, string> = {};
    const missingPlatforms: string[] = [];

    for (const platform of platforms) {
      const normalizedPlatform = platform.toLowerCase();
      if (platformTexts[normalizedPlatform]) {
        // Remove any markdown formatting and citations
        let cleanedText = platformTexts[normalizedPlatform]
          .replace(/\*\*([^*]+)\*\*/g, '$1')
          .replace(/\*([^*]+)\*/g, '$1')
          .replace(/\[cite:\s*\d+\]/gi, '') // Remove [cite: 1] style citations
          .replace(/\[\d+\]/g, '') // Remove [1] style citations
          .trim();

        // Ensure it doesn't exceed the platform's character limit
        const limit = PLATFORM_TEXT_LIMITS[normalizedPlatform as Platform] || 3000;
        if (cleanedText.length > limit) {
          // Smart truncation: cut at the last complete sentence or line break that fits
          const truncTarget = limit - 3; // Reserve space for "..."
          let cutPoint = truncTarget;

          // Try to find the last sentence ending (. ! ?) followed by a space or newline
          const lastSentenceEnd = cleanedText.substring(0, truncTarget).search(/[.!?][)\]"']?\s[^.!?]*$/);
          if (lastSentenceEnd > 0 && lastSentenceEnd > truncTarget * 0.5) {
            // Cut right after the punctuation (and optional closing quote/bracket)
            const afterPunct = cleanedText.substring(lastSentenceEnd).match(/^[.!?][)\]"']?/);
            cutPoint = lastSentenceEnd + (afterPunct ? afterPunct[0].length : 1);
          } else {
            // Fallback: cut at last newline
            const lastNewline = cleanedText.lastIndexOf('\n', truncTarget);
            if (lastNewline > truncTarget * 0.5) {
              cutPoint = lastNewline;
            } else {
              // Fallback: cut at last space to avoid breaking a word/hashtag
              const lastSpace = cleanedText.lastIndexOf(' ', truncTarget);
              if (lastSpace > truncTarget * 0.5) {
                cutPoint = lastSpace;
              }
            }
          }

          cleanedText = cleanedText.substring(0, cutPoint).trimEnd();
          // Only add ellipsis if we actually cut mid-content (not at a natural end)
          if (cutPoint < cleanedText.length || cleanedText.length + 3 <= limit) {
            // Don't add ellipsis if it would push us over the limit
            if (cleanedText.length + 3 <= limit) {
              cleanedText = cleanedText + '...';
            }
          }
        }

        validatedPlatformTexts[normalizedPlatform] = cleanedText;
      } else {
        missingPlatforms.push(normalizedPlatform);
      }
    }

    // Log warning if some platforms are missing
    if (missingPlatforms.length > 0) {
      console.warn(`[Optimize Platforms] Missing optimized content for: ${missingPlatforms.join(', ')}`);
    }

    console.log(`[Optimize Platforms] Successfully optimized for: ${Object.keys(validatedPlatformTexts).join(', ')}`);

    // If no platforms were optimized, throw an error
    if (Object.keys(validatedPlatformTexts).length === 0) {
      throw new Error('No platforms could be optimized');
    }

    // Calculate token usage and credits
    const usageMetadata = response.usageMetadata;
    const promptTokens = usageMetadata?.promptTokenCount || 0;
    const outputTokens = usageMetadata?.candidatesTokenCount || 0;
    const creditsUsed = calculateCreditsFromTokens(promptTokens, outputTokens);

    // Record credits
    // IMPORTANT: Skip recording for internal calls - the parent operation will record combined credits
    if (creditsUsed > 0 && !isInternalCall) {
      try {
        await recordAICreditUsage(userId, creditsUsed, {
          workspaceId,
          workspaceName,
          operation: 'optimize-for-platforms',
          tokenUsage: {
            promptTokens,
            outputTokens,
            totalTokens: promptTokens + outputTokens,
          },
        });
      } catch (error) {
        console.error('Error recording AI credit usage:', error);
      }
    }

    return NextResponse.json({
      success: true,
      platformTexts: validatedPlatformTexts,
      ...(missingPlatforms.length > 0 && {
        partialSuccess: true,
        missingPlatforms,
      }),
      tokenUsage: {
        creditsUsed,
        promptTokens,
        outputTokens,
        totalTokens: promptTokens + outputTokens,
      },
    });

  } catch (error) {
    console.error('Error optimizing content for platforms:', error);
    const locale = getLocaleFromRequest(request);
    return NextResponse.json(
      {
        error: getTranslatedError(locale, 'failed', 'Failed to optimize content'),
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}
