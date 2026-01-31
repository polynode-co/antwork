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

const adminDb = getAdminDb();

// Platform optimization rules
const PLATFORM_RULES: Record<string, { tone: string; hashtagCount: string; tips: string }> = {
  x: {
    tone: 'Concise, punchy, and attention-grabbing',
    hashtagCount: '1-2 strategic hashtags',
    tips: 'Use short sentences, create urgency, ask questions for engagement. Every character counts.'
  },
  linkedin: {
    tone: 'Professional, insightful, and thought-leading',
    hashtagCount: '3-5 relevant professional hashtags',
    tips: 'Start with a hook, use line breaks for readability, include a clear call to action. Share insights and add value.'
  },
  instagram: {
    tone: 'Visual-first, relatable, and authentic',
    hashtagCount: '10-15 relevant hashtags (can be placed at the end)',
    tips: 'Write captions that complement visuals, use emojis naturally, encourage saves and shares.'
  },
  tiktok: {
    tone: 'Casual, trendy, and energetic',
    hashtagCount: '3-5 trending hashtags',
    tips: 'Use trending phrases, be conversational, hook viewers immediately. Keep it fun and relatable.'
  },
  facebook: {
    tone: 'Engaging, conversational, and community-focused',
    hashtagCount: '1-3 hashtags (optional)',
    tips: 'Tell stories, ask questions, encourage comments and shares. Create content worth discussing.'
  },
  pinterest: {
    tone: 'Descriptive, SEO-optimized, and inspiring',
    hashtagCount: '5-10 searchable hashtags',
    tips: 'Focus on keywords, be specific about what the content offers, include clear calls to action for saves.'
  },
  threads: {
    tone: 'Conversational, authentic, and community-driven',
    hashtagCount: '1-3 hashtags',
    tips: 'Be genuine, join conversations, keep it casual yet meaningful.'
  },
  youtube: {
    tone: 'Descriptive, keyword-rich, and informative',
    hashtagCount: '3-5 hashtags',
    tips: 'Use keywords for SEO, clearly describe what viewers will learn or experience, include timestamps if relevant.'
  }
};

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
    const { workspaceId, baseContent, platforms } = body;

    const locale = getLocaleFromRequest(request);

    // Validate required fields
    if (!workspaceId || !baseContent || !platforms || !Array.isArray(platforms) || platforms.length === 0) {
      return NextResponse.json(
        { error: getTranslatedError(locale, 'missing_fields') + ': workspaceId, baseContent, and platforms are required' },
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

    // Fetch workspace to check for Vertex AI Search configuration
    let datastoreId: string | undefined;
    let workspaceName: string | undefined;
    try {
      const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
      if (workspaceDoc.exists) {
        const workspace = workspaceDoc.data() as Workspace;
        workspaceName = workspace?.name;
        const searchConfig = workspace?.searchConfig;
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
- Hashtags: ${rules.hashtagCount}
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

    const prompt = `You are an expert social media content optimizer. Your task is to adapt a single piece of content for multiple social media platforms while maintaining the brand's voice and core message.

=== BRAND CONTEXT ===
- Brand Name: ${brandContext.brandName}
${brandContext.keyMessages ? `- Key Messages: ${brandContext.keyMessages}` : ''}
${brandDna.contentGuidelines?.toneOfVoice ? `- Brand Voice: ${resolveBilingualArray(brandDna.contentGuidelines.toneOfVoice, locale).join(', ')}` : ''}
${brandSearchInstructions}
=== ORIGINAL CONTENT ===
${baseContent}

=== PLATFORM REQUIREMENTS ===
${platformPrompts}

=== INSTRUCTIONS ===
${datastoreId ? '1. First, search the brand knowledge base for relevant brand information to enhance the content' : ''}
${datastoreId ? '2' : '1'}. Adapt the original content for each platform listed above
${datastoreId ? '3' : '2'}. Maintain the core message and brand voice across all versions
${datastoreId ? '4' : '3'}. Respect each platform's character limit
${datastoreId ? '5' : '4'}. Adjust the tone and format according to each platform's best practices
${datastoreId ? '6' : '5'}. Include appropriate hashtags for each platform
${datastoreId ? '7' : '6'}. Keep the content authentic and valuable for each audience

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
- Ensure the content for each platform respects its character limit
- Do not include markdown formatting within the content (no ** or other markdown)
- Do not include citations like [cite: 1] in the content
- Make each version unique and platform-appropriate while keeping the core message`;

    // Generate content with Vertex AI
    const model = getVertexAIModel(TEXT_MODEL);

    // Build tools for brand knowledge retrieval if datastore is available
    const tools = datastoreId
      ? buildToolsForGeneration({
          enableVertexAISearch: true,
          vertexAISearchDataStoreId: datastoreId,
        })
      : undefined;

    const generationRequest = {
      contents: [{
        role: 'user' as const,
        parts: [{ text: prompt }]
      }],
      generationConfig: {
        temperature: 0.8,
        maxOutputTokens: 8192, // Increased to handle multiple platforms without truncation
        topP: 0.95,
        topK: 40,
      },
      ...(tools && { tools }),
      // Use MINIMAL thinking for faster responses
      // Gemini 3 Flash has thinking enabled by default at HIGH level
      // MINIMAL reduces latency - content adaptation doesn't need deep reasoning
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
          cleanedText = cleanedText.substring(0, limit - 3) + '...';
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
