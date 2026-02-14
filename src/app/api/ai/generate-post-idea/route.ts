import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { BrandDNA, Workspace, Campaign, resolveBilingualArray } from '@/types/database';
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
import { firestoreCache } from '@/lib/cache/firestore-cache';

const adminDb = getAdminDb();

export interface PostIdeaResponse {
  success: boolean;
  postFocus: string;
  topics: string[];
  suggestedGoal?: string;
  suggestedAudience?: string;
  suggestedVoice?: string;
  tokenUsage?: {
    creditsUsed: number;
    promptTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
}

export async function POST(request: NextRequest) {
  try {
    // Verify authentication and subscription
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const { userId } = authResult;

    const body = await request.json();
    const {
      workspaceId,
      campaignId,
      platforms,
      themeHint,
      currentIdea,
      targetAudience,
      goal,
      availableGoals,
      availableAudiences,
      availableVoices,
    } = body;

    const locale = getLocaleFromRequest(request);

    // Validate required fields
    if (!workspaceId) {
      return NextResponse.json(
        { error: getTranslatedError(locale, 'missing_fields') + ': workspaceId is required' },
        { status: 400 }
      );
    }

    // Fetch brand DNA (with in-memory cache)
    const brandDnaCacheKey = `brand_dna:${workspaceId}`;
    let brandDna = firestoreCache.get<BrandDNA>(brandDnaCacheKey);
    if (!brandDna) {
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

      brandDna = brandDnaQuery.docs[0].data() as BrandDNA;
      firestoreCache.set(brandDnaCacheKey, brandDna);
    }

    // Fetch workspace for Vertex AI Search configuration (with cache)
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
          console.log('[Generate Post Idea] ✓ Vertex AI Search available for brand grounding');
        }
      }
    } catch (error) {
      console.error('[Generate Post Idea] Error fetching workspace:', error);
    }

    // Fetch campaign context if provided
    let campaignContext = '';
    if (campaignId) {
      try {
        const campaignDoc = await adminDb.collection('campaigns').doc(campaignId).get();
        if (campaignDoc.exists) {
          const campaign = campaignDoc.data() as Campaign;
          campaignContext = `
=== CAMPAIGN CONTEXT ===
- Campaign Name: ${campaign.name}
- Campaign Description: ${campaign.description || 'Not provided'}
`;
        }
      } catch (error) {
        console.error('[Generate Post Idea] Error fetching campaign:', error);
      }
    }

    // Check AI credits
    try {
      await checkAICredits(userId, 2); // Estimate 2 credits for a post idea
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

    // Build brand search instructions if datastore is available
    const brandSearchInstructions = datastoreId ? `
=== BRAND KNOWLEDGE RETRIEVAL ===
CRITICAL: You have a retrieval tool that searches the brand's knowledge base. Use it to find:
- Specific facts about the brand/company
- Products, services, and features
- Target audience insights
- Achievements, metrics, and case studies
- Brand voice and positioning details

Search the brand knowledge base BEFORE generating the post idea to ensure it's grounded in real brand data.
` : '';

    // Build context sections
    const platformContext = platforms?.length > 0
      ? `- Target Platforms: ${platforms.join(', ')}`
      : '';

    const themeContext = themeHint
      ? `- Theme/Topic Hint: ${themeHint}`
      : '';

    const audienceContext = targetAudience
      ? `- Target Audience: ${Array.isArray(targetAudience) ? targetAudience.join(', ') : targetAudience}`
      : '';

    const goalContext = goal
      ? `- Post Goal: ${goal}`
      : '';

    const regenerationContext = currentIdea
      ? `
=== REGENERATION CONTEXT ===
The user wants a DIFFERENT idea from this one: "${currentIdea}"
Generate something fresh and distinctly different while still being relevant to the brand.
`
      : '';

    // Determine language for content generation
    const outputLanguage = locale === 'es' ? 'Spanish' : 'English';

    // === PROMPT RESTRUCTURING FOR IMPLICIT CACHING ===
    // Turn 1: Brand context and rules (shared across requests for same workspace)
    // Turn 3: Per-request dynamic content (theme, regeneration context, etc.)

    const sharedContext = `You are a creative social media strategist. Your task is to generate a single compelling post focus idea for a brand.

=== LANGUAGE REQUIREMENT ===
CRITICAL: Generate ALL content (postFocus and topics) in ${outputLanguage}. The entire response must be in ${outputLanguage}.

=== BRAND CONTEXT ===
- Brand Name: ${brandContext.brandName}
${brandContext.keyMessages ? `- Key Messages: ${brandContext.keyMessages}` : ''}
${brandDna.contentGuidelines?.toneOfVoice ? `- Brand Voice: ${resolveBilingualArray(brandDna.contentGuidelines.toneOfVoice, locale).join(', ')}` : ''}
${brandDna.contentGuidelines?.targetAudience ? `- Primary Audience: ${resolveBilingualArray(brandDna.contentGuidelines.targetAudience, locale).join(', ')}` : ''}
${brandSearchInstructions}
${campaignContext}
=== OUTPUT FORMAT ===
Respond with a valid JSON object:

\`\`\`json
{
  "postFocus": "A 1-2 sentence description of what the post should focus on and why it matters to the audience",
  "topics": ["Specific topic 1", "Specific topic 2", "Specific topic 3"],
  "suggestedGoal": "Pick one from the available goals",
  "suggestedAudience": "Pick one from the available audiences",
  "suggestedVoice": "Pick one from the available voices"
}
\`\`\`

CRITICAL:
- Output ONLY the JSON object, no additional text
- ALL content (postFocus and topics) MUST be in ${outputLanguage}
- postFocus should be 1-2 sentences, clear and specific
- topics should be an array of 3-5 specific items
- suggestedGoal: Pick the BEST FIT for this specific post from: ${availableGoals?.length ? availableGoals.join(', ') : 'Educate, Inspire, Entertain, Promote, Engage, Inform'}
- suggestedAudience: Pick the BEST FIT for this specific post from: ${availableAudiences?.length ? availableAudiences.join(', ') : 'General audience, Professionals, Entrepreneurs, Consumers, Tech enthusiasts'}
- suggestedVoice: Pick the BEST FIT for this specific post from: ${availableVoices?.length ? availableVoices.join(', ') : 'Professional, Casual, Friendly, Authoritative, Playful, Empathetic'}
- Match goal, audience, and voice to the CONTENT of the post idea - different ideas naturally call for different combinations
- Do not include markdown formatting or citations in the content`;

    const dynamicPrompt = `=== REQUEST CONTEXT ===
${platformContext}
${themeContext}
${audienceContext}
${goalContext}
${regenerationContext}
=== INSTRUCTIONS ===
${datastoreId ? '1. First, search the brand knowledge base for relevant information about products, services, and brand positioning' : ''}
${datastoreId ? '2' : '1'}. Generate ONE compelling post focus idea that:
   - Is specific and actionable (not vague or generic)
   - Aligns with the brand's voice and values
   - Would resonate with the target audience
   - Has potential for engagement
   - Is grounded in real brand data (if available)

${datastoreId ? '3' : '2'}. Suggest 3-5 specific topics that could be covered in this post:
   - Topics should be concrete and specific
   - Based on actual brand information (products, features, benefits, case studies)
   - Do NOT invent features or claims - only use information from the brand data
   - If no specific brand data is available, suggest general topic angles`;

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
        { role: 'model' as const, parts: [{ text: 'Understood. Ready to generate a post idea based on the brand context.' }] },
        { role: 'user' as const, parts: [{ text: dynamicPrompt }] },
      ],
      generationConfig: {
        temperature: 0.9,
        maxOutputTokens: 2048,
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
    let parsedResponse: {
      postFocus: string;
      topics: string[];
      suggestedGoal?: string;
      suggestedAudience?: string;
      suggestedVoice?: string;
    };

    // Try to extract JSON from the response
    const jsonMatch = generatedText.match(/```json\s*([\s\S]*?)\s*```/);
    if (jsonMatch) {
      generatedText = jsonMatch[1];
    }

    // Clean up potential issues
    generatedText = generatedText.trim();
    if (!generatedText.startsWith('{')) {
      const startIndex = generatedText.indexOf('{');
      const endIndex = generatedText.lastIndexOf('}');
      if (startIndex !== -1 && endIndex !== -1) {
        generatedText = generatedText.substring(startIndex, endIndex + 1);
      }
    }

    try {
      parsedResponse = JSON.parse(generatedText);
    } catch {
      console.error('Failed to parse JSON response, attempting fallback parsing:', generatedText);

      // Fallback: Try to extract individual fields from truncated JSON
      parsedResponse = {
        postFocus: '',
        topics: [],
        suggestedGoal: undefined,
        suggestedAudience: undefined,
        suggestedVoice: undefined,
      };

      // Extract postFocus - handle both complete and truncated strings
      const postFocusMatch = generatedText.match(/"postFocus"\s*:\s*"([^"]*(?:\\.[^"]*)*)"?/);
      if (postFocusMatch) {
        parsedResponse.postFocus = postFocusMatch[1].replace(/\\"/g, '"').replace(/\\n/g, '\n');
      }

      // Extract topics array - handle partial arrays
      const topicsMatch = generatedText.match(/"topics"\s*:\s*\[([^\]]*)\]?/);
      if (topicsMatch) {
        const topicsStr = topicsMatch[1];
        // Extract complete strings from the array
        const topicMatches = Array.from(topicsStr.matchAll(/"([^"]*(?:\\.[^"]*)*)"/g));
        for (const match of topicMatches) {
          const topic = match[1].replace(/\\"/g, '"').replace(/\\n/g, '\n');
          if (topic.trim()) {
            parsedResponse.topics.push(topic);
          }
        }
      }

      // Extract suggestedGoal
      const goalMatch = generatedText.match(/"suggestedGoal"\s*:\s*"([^"]*(?:\\.[^"]*)*)"/);
      if (goalMatch) {
        parsedResponse.suggestedGoal = goalMatch[1].replace(/\\"/g, '"');
      }

      // Extract suggestedAudience
      const audienceMatch = generatedText.match(/"suggestedAudience"\s*:\s*"([^"]*(?:\\.[^"]*)*)"/);
      if (audienceMatch) {
        parsedResponse.suggestedAudience = audienceMatch[1].replace(/\\"/g, '"');
      }

      // Extract suggestedVoice
      const voiceMatch = generatedText.match(/"suggestedVoice"\s*:\s*"([^"]*(?:\\.[^"]*)*)"/);
      if (voiceMatch) {
        parsedResponse.suggestedVoice = voiceMatch[1].replace(/\\"/g, '"');
      }

      // If we couldn't extract a postFocus, the response is unusable
      if (!parsedResponse.postFocus) {
        throw new Error('Failed to parse generated idea - no postFocus found');
      }

      console.log('[Generate Post Idea] Fallback parsing succeeded:', {
        postFocus: parsedResponse.postFocus?.substring(0, 50) + '...',
        topicsCount: parsedResponse.topics.length,
        suggestedGoal: parsedResponse.suggestedGoal,
      });
    }

    // Validate and clean the response
    const cleanText = (text: string) =>
      (text || '')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/\*([^*]+)\*/g, '$1')
        .replace(/\[cite:\s*\d+\]/gi, '')
        .replace(/\[\d+\]/g, '')
        .trim();

    const postFocus = cleanText(parsedResponse.postFocus);

    const topics = (parsedResponse.topics || [])
      .map((topic: string) => cleanText(topic))
      .filter((topic: string) => topic.length > 0)
      .slice(0, 5); // Limit to 5 topics

    const suggestedGoal = cleanText(parsedResponse.suggestedGoal || '');
    const suggestedAudience = cleanText(parsedResponse.suggestedAudience || '');
    const suggestedVoice = cleanText(parsedResponse.suggestedVoice || '');

    if (!postFocus) {
      throw new Error('Generated idea is empty');
    }

    // Calculate token usage and credits
    const usageMetadata = response.usageMetadata;
    const promptTokens = usageMetadata?.promptTokenCount || 0;
    const outputTokens = usageMetadata?.candidatesTokenCount || 0;
    const creditsUsed = calculateCreditsFromTokens(promptTokens, outputTokens);

    // Record credits
    if (creditsUsed > 0) {
      try {
        await recordAICreditUsage(userId, creditsUsed, {
          workspaceId,
          workspaceName,
          operation: 'generate-post-idea',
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
      postFocus,
      topics,
      suggestedGoal: suggestedGoal || undefined,
      suggestedAudience: suggestedAudience || undefined,
      suggestedVoice: suggestedVoice || undefined,
      tokenUsage: {
        creditsUsed,
        promptTokens,
        outputTokens,
        totalTokens: promptTokens + outputTokens,
      },
    } as PostIdeaResponse);

  } catch (error) {
    console.error('Error generating post idea:', error);
    const locale = getLocaleFromRequest(request);
    return NextResponse.json(
      {
        error: getTranslatedError(locale, 'failed', 'Failed to generate post idea'),
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}
