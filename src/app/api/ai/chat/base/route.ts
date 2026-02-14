import { NextRequest } from 'next/server';
import {
  ChatMessage,
  verifyAuthAndWorkspace,
  verifyAICredits,
  buildConversationHistory,
  createStreamHandler,
} from '@/lib/ai-chat-helpers';
import {
  getVertexAIModel,
  buildBaseSystemInstruction,
  buildToolsForGeneration,
  TEXT_MODEL,
  generateContentStreamWithRetry,
} from '@/lib/ai/shared-helpers';
import { getAdminDb } from '@/lib/firebase-admin';
import type { BrandDNA, BilingualString, BilingualStringArray } from '@/types/database';
import { firestoreCache } from '@/lib/cache/firestore-cache';

const adminDb = getAdminDb();

// Helper to extract string value from potentially bilingual field
function getStringValue(value: string | BilingualString | undefined): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  // For bilingual, prefer English, fallback to Spanish
  return value.en || value.es || '';
}

// Helper to extract string array from potentially bilingual array field
function getStringArrayValue(value: string[] | BilingualStringArray | undefined): string[] {
  if (!value) return [];
  if (Array.isArray(value) && (value.length === 0 || typeof value[0] === 'string')) {
    return value as string[];
  }
  // For bilingual array, prefer English, fallback to Spanish
  const bilingualArray = value as BilingualStringArray;
  return bilingualArray.en || bilingualArray.es || [];
}

// System instruction will be built dynamically based on datastore availability

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { currentPost, messages, activePlatform, validationContext, model } = body;


    // Validate messages
    if (!messages || !Array.isArray(messages)) {
      return new Response(
        JSON.stringify({ error: 'messages array is required' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Verify auth and workspace
    const authResult = await verifyAuthAndWorkspace(request, body);
    if (!authResult.success) {
      return authResult.response;
    }
    const { userId, workspaceId, workspaceData, datastoreId } = authResult.data;

    // Extract dataStoreId from the full path if available (format: projects/.../dataStores/ID)
    let dataStoreIdOnly: string | undefined;
    if (datastoreId) {
      const match = datastoreId.match(/dataStores\/([^/]+)$/);
      dataStoreIdOnly = match ? match[1] : undefined;
    }
    const hasDatastore = !!dataStoreIdOnly;

    // Fetch brand DNA to provide brand context (with in-memory cache)
    let brandContext = '';
    try {
      const brandDnaCacheKey = `brand_dna:${workspaceId}`;
      let brandDna = firestoreCache.get<BrandDNA>(brandDnaCacheKey);
      if (!brandDna) {
        const brandDnaRef = adminDb.collection('brand_dna').doc(workspaceId);
        const brandDnaDoc = await brandDnaRef.get();
        if (brandDnaDoc.exists) {
          brandDna = brandDnaDoc.data() as BrandDNA;
          firestoreCache.set(brandDnaCacheKey, brandDna);
        }
      }
      if (brandDna) {
        const identity = brandDna.brandIdentity;
        const guidelines = brandDna.contentGuidelines;

        const contextParts: string[] = [];

        // Brand identity
        if (identity?.brandName) {
          contextParts.push(`Brand Name: ${identity.brandName}`);
        }
        if (identity?.website) {
          contextParts.push(`Website: ${identity.website}`);
        }

        // Content guidelines
        if (guidelines) {
          const toneOfVoice = getStringArrayValue(guidelines.toneOfVoice);
          if (toneOfVoice.length > 0) {
            contextParts.push(`Tone of Voice: ${toneOfVoice.join(', ')}`);
          }

          const targetAudience = getStringArrayValue(guidelines.targetAudience);
          if (targetAudience.length > 0) {
            contextParts.push(`Target Audience: ${targetAudience.join(', ')}`);
          }

          const mainGoals = getStringArrayValue(guidelines.mainGoals);
          if (mainGoals.length > 0) {
            contextParts.push(`Content Goals: ${mainGoals.join(', ')}`);
          }

          if (guidelines.keyMessages) {
            contextParts.push(`Key Messages: ${guidelines.keyMessages}`);
          }

          if (guidelines.contentThemes) {
            contextParts.push(`Content Themes: ${guidelines.contentThemes}`);
          }

          const additionalGuidance = getStringValue(guidelines.additionalGuidance);
          if (additionalGuidance) {
            contextParts.push(`Additional Guidelines: ${additionalGuidance}`);
          }

          if (guidelines.language) {
            contextParts.push(`Preferred Language: ${guidelines.language}`);
          }

          if (guidelines.includeHashtags) {
            contextParts.push(`Hashtags: ${guidelines.includeHashtags}`);
          }

          if (guidelines.includeEmojis) {
            contextParts.push(`Emojis: ${guidelines.includeEmojis}`);
          }
        }

        if (contextParts.length > 0) {
          brandContext = `\n\nBRAND CONTEXT (use this to maintain brand consistency):
${contextParts.map(part => `- ${part}`).join('\n')}`;
        }
      }
    } catch (error) {
      console.error('[Base Chat] Error fetching brand DNA:', error);
      // Continue without brand context - non-critical
    }

    // Check AI credits
    const estimatedCredits = 10;
    const creditsError = await verifyAICredits(userId, estimatedCredits);
    if (creditsError) {
      return creditsError;
    }

    // Build conversation history
    // For refinement mode with currentPost, only include history if there are previous user messages
    // This ensures the first iteration focuses solely on refining the currentPost
    const historyMessages = messages.slice(0, -1);
    const history = currentPost && currentPost.trim() && historyMessages.length === 0 
      ? [] // No history for first iteration - focus on currentPost only
      : buildConversationHistory(historyMessages);
    const latestMessage = messages[messages.length - 1] as ChatMessage;


    // Build message with context
    let messageWithContext = latestMessage.content;

    // Add platform context if available (for platform-optimized posts)
    const platformContext = activePlatform
      ? `\n\nIMPORTANT PLATFORM CONTEXT: You are currently editing content specifically for ${activePlatform.toUpperCase()}. Focus ONLY on this platform's content. Ignore any content in the conversation history that may be for other platforms. Your response should be optimized for ${activePlatform} only.`
      : '';

    // Build validation context string if validation errors exist
    let validationContextStr = '';
    if (validationContext) {
      const { errors, characterLimit, currentCharacterCount } = validationContext;
      if (errors && errors.length > 0) {
        validationContextStr = `\n\nCRITICAL VALIDATION ERRORS TO FIX:\n${errors.map((e: string) => `- ${e}`).join('\n')}`;
      }
      if (characterLimit && currentCharacterCount) {
        const overBy = currentCharacterCount - characterLimit;
        if (overBy > 0) {
          validationContextStr += `\n\nCHARACTER LIMIT CONSTRAINT: The current post has ${currentCharacterCount} characters but the platform limit is ${characterLimit} characters. You MUST reduce the post by at least ${overBy} characters while preserving the key message. This is a hard requirement - the post cannot be published until it meets the character limit.`;
        } else {
          validationContextStr += `\n\nCharacter budget: ${currentCharacterCount}/${characterLimit} characters used.`;
        }
      }
    }

    if (currentPost && currentPost.trim()) {
      // Unified refinement mode - let the model decide the appropriate scope of changes
      messageWithContext = `CURRENT POST:
"""
${currentPost}
"""

USER REQUEST: ${latestMessage.content}${brandContext}${platformContext}${validationContextStr}

EDITING PRINCIPLES - Read the user's request carefully and calibrate your response:

1. TARGETED EDITS (e.g. "remove hashtags", "fix the typo", "change the CTA"):
   - Change ONLY what was specifically asked. Keep everything else identical.
   - Do not rephrase, improve, or touch any text the user didn't mention.

2. STYLE/TONE CHANGES (e.g. "make it more natural", "sound more professional", "make it casual"):
   - You have FULL freedom to rephrase, restructure, and rewrite the entire post.
   - Preserve the core message and key points, but change how they're expressed.
   - The result should feel like a fresh take with the requested tone/style.

3. LENGTH CHANGES (e.g. "make it longer", "shorten it", "expand on the second point"):
   - Add or remove content as needed to fulfill the request.
   - ${hasDatastore ? 'Search the brand knowledge base' : 'Use Google Search'} to find relevant facts when expanding.
   - Keep the original voice and message intact.

4. OPEN-ENDED REQUESTS (e.g. "improve this", "make it better", "any suggestions?"):
   - Use your best judgment on what would genuinely improve the post.
   - Focus on clarity, engagement, and authenticity.

Use your intelligence to understand what the user actually wants. Don't over-edit when a small change is needed, and don't under-edit when a rewrite is requested.

FORMATTING RULES:
- Do NOT use asterisks (*), underscores (_), or any markdown formatting.
- For emphasis, use CAPS or strong vocabulary instead.
- Write in pure plain text only.

RESPONSE FORMAT:
First, write a short reasoning (1-2 sentences max) in Spanish from Spain explaining what you're changing and why. Use present tense (NOT past tense - you are presenting the change, not reporting what you did). Keep it natural and conversational, like a colleague explaining their suggestion casually. Avoid robotic or overly formal language.
Then on a new line, write exactly: <<<SUGGESTED_POST>>>
Then on a new line, write the edited post text.

Example format:
Le doy un tono más cercano y quito las partes que sonaban demasiado corporativas para que conecte mejor con tu audiencia.
<<<SUGGESTED_POST>>>
[the edited post text here]`;
    } else {
      // Generation mode
      const searchInstructions = hasDatastore
        ? `

IMPORTANT: You have a retrieval tool. Search the brand knowledge base for relevant information. Find facts about:
- Company/brand name and what they do
- Products, services, features
- Target audience
- Achievements, metrics, case studies
- Pricing or capabilities

After retrieving brand information, write the social media post using those specific facts naturally.`
        : `

You have Google Search available. Use it to find current, relevant information when needed. If the brand context mentions a company name or website, you can search for more information about them.`;

      messageWithContext = `${latestMessage.content}${brandContext}${platformContext}${validationContextStr}${searchInstructions}

Write a social media post based on this request. Use your knowledge and writing expertise to create an authentic, engaging post that aligns with the brand context above (if provided).

CRITICAL:
- Do NOT use asterisks (*), underscores (_), or any markdown formatting
- Do NOT add inline citations like [cite: 1]
- Do NOT include a "Sources:" section at the end
- Write in pure plain text only

RESPONSE FORMAT:
First, write a short reasoning (1-2 sentences max) in Spanish from Spain explaining the approach you're taking and why. Use present tense (NOT past tense - you are presenting the result, not reporting what you did). Keep it natural and conversational, like a colleague explaining their suggestion casually. Avoid robotic or overly formal language.
Then on a new line, write exactly: <<<SUGGESTED_POST>>>
Then on a new line, write the post text.

Example format:
Te propongo un post con un tono más cercano y directo, enfocado en enganchar desde la primera frase.
<<<SUGGESTED_POST>>>
[the post text here]`;
    }

    // Build conversation history for generation
    const conversationHistory = history.concat([
      {
        role: 'user',
        parts: [{ text: messageWithContext }],
      },
    ]);

    // Build system instruction based on datastore availability
    // If datastore available: use Vertex AI Search (brand knowledge base)
    // If no datastore: use Google Web Search as fallback
    const systemInstruction = buildBaseSystemInstruction({
      includeBrandSearch: hasDatastore,
      includeWebSearch: !hasDatastore, // Fallback to web search if no datastore
    });

    // Build tools - use Vertex AI Search if datastore is available, otherwise Google Web Search
    const tools = hasDatastore
      ? buildToolsForGeneration({
          enableVertexAISearch: true,
          vertexAISearchDataStoreId: dataStoreIdOnly,
        })
      : buildToolsForGeneration({
          enableGoogleSearch: true,
        });

    // Initialize model using shared helper
    // Use the model passed from the client, or default to TEXT_MODEL
    const selectedModel = model || TEXT_MODEL;
    const generativeModel = getVertexAIModel(selectedModel, systemInstruction);

    // Temperature: 0.3 for refinement (balanced between precision and creativity),
    // 0.4 for generation (full creativity)
    const temperature = (currentPost && currentPost.trim()) ? 0.3 : 0.4;

    const generationConfig = {
      temperature,
      topP: 0.95,
      maxOutputTokens: 2048,
    };

    // Generate with search tools (Vertex AI Search if datastore available, otherwise Google Web Search)
    // Wrapped with retry logic to handle 429 rate limit errors gracefully
    const result = await generateContentStreamWithRetry(generativeModel, {
      contents: conversationHistory,
      generationConfig,
      tools,
    });

    // Create and return stream
    const stream = createStreamHandler(result, userId, undefined, {
      workspaceId,
      workspaceName: workspaceData.name,
      operation: 'chat-base',
      model: selectedModel,
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
      },
    });
  } catch (error) {
    console.error('Error in base chat:', error);
    return new Response(
      JSON.stringify({
        error: error instanceof Error ? error.message : 'Unknown error',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

