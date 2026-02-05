import { NextRequest } from 'next/server';
import {
  ChatMessage,
  verifyAuthAndWorkspace,
  verifyAICredits,
  buildConversationHistory,
  buildMentionedPagesContext,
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
import type { BrandDNA } from '@/types/database';

const adminDb = getAdminDb();

// Build system instruction for web search chat
// ONLY include web search instructions (Vertex AI Search is incompatible with Google Search in same call)
const systemInstruction = buildBaseSystemInstruction({
  includeWebSearch: true,
  includeBrandSearch: false, // Can't use both tools together
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { currentPost, messages, mentionedPages, activePlatform, model } = body;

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
    const { userId, workspaceId, workspaceData } = authResult.data;

    // Fetch brand DNA to get company context for Google Search
    let companyName = '';
    let companyWebsite = '';
    try {
      const brandDnaRef = adminDb.collection('brand_dna').doc(workspaceId);
      const brandDnaDoc = await brandDnaRef.get();
      if (brandDnaDoc.exists) {
        const brandDna = brandDnaDoc.data() as BrandDNA;
        companyName = brandDna.brandIdentity?.brandName || '';
        companyWebsite = brandDna.brandIdentity?.website || '';
      }
    } catch (error) {
      console.error('[Web Search] Error fetching brand DNA:', error);
    }

    // Check AI credits
    const estimatedCredits = 10;
    const creditsError = await verifyAICredits(userId, estimatedCredits);
    if (creditsError) {
      return creditsError;
    }

    // Build conversation history
    const history = buildConversationHistory(messages.slice(0, -1));
    const latestMessage = messages[messages.length - 1] as ChatMessage;

    // Build mentioned pages context
    const mentionedPagesContext = buildMentionedPagesContext(mentionedPages);

    // Build company context for prompt
    const companyContext = companyName || companyWebsite
      ? `\n\nCOMPANY CONTEXT (use this when user refers to "our company", "our brand", "we", "us"):
- Company Name: ${companyName || 'Not specified'}
- Website: ${companyWebsite || 'Not specified'}
- When the user mentions "our company" or similar terms, use Google Search to find information about "${companyName}" (${companyWebsite})`
      : '';

    // Build message with context
    let messageWithContext = latestMessage.content;

    // Add platform context if available (for platform-optimized posts)
    const platformContext = activePlatform
      ? `\n\nIMPORTANT PLATFORM CONTEXT: You are currently editing content specifically for ${activePlatform.toUpperCase()}. Focus ONLY on this platform's content. Ignore any content in the conversation history that may be for other platforms. Your response should be optimized for ${activePlatform} only.`
      : '';

    if (currentPost && currentPost.trim()) {
      // Unified refinement mode - let the model decide the appropriate scope of changes
      messageWithContext = `CURRENT POST:
"""
${currentPost}
"""

USER REQUEST: ${latestMessage.content}${mentionedPagesContext}${companyContext}${platformContext}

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
   - Use Google Search to find relevant facts when expanding.
   - Keep the original voice and message intact.

4. OPEN-ENDED REQUESTS (e.g. "improve this", "make it better", "any suggestions?"):
   - Use your best judgment on what would genuinely improve the post.
   - Focus on clarity, engagement, and authenticity.

Use your intelligence to understand what the user actually wants. Don't over-edit when a small change is needed, and don't under-edit when a rewrite is requested.

FORMATTING RULES:
- Do NOT use asterisks (*), underscores (_), or any markdown formatting.
- Do NOT add inline citations like [cite: 1] or a "Sources:" section.
- For emphasis, use CAPS or strong vocabulary instead.
- Write in pure plain text only.

Return ONLY the edited post. No explanations.`;
    } else {
      // Generation mode
      messageWithContext = `${latestMessage.content}${mentionedPagesContext}${companyContext}${platformContext}

Use Google Search to find current, relevant information. If the user mentions "our company" or similar terms, search for information about the company specified in the context above.

Write the social media post naturally and engagingly. Return ONLY the post text itself.

CRITICAL: 
- Do NOT use asterisks (*), underscores (_), or any markdown formatting
- Do NOT add inline citations like [cite: 1]
- Do NOT include a "Sources:" section at the end
- Write in pure plain text only
- Sources will be tracked automatically by the system`;
    }

    // Build conversation history for generation
    const conversationHistory = history.concat([
      {
        role: 'user',
        parts: [{ text: messageWithContext }],
      },
    ]);

    // Build tools - ONLY Google Search (Vertex AI Search is incompatible in same call)
    const tools = buildToolsForGeneration({
      enableGoogleSearch: true,
      enableVertexAISearch: false, // Incompatible with Google Search
      vertexAISearchDataStoreId: undefined,
    });

    // Initialize model with Google Search only
    // Use the model passed from the client, or default to TEXT_MODEL
    const selectedModel = model || TEXT_MODEL;
    const generativeModel = getVertexAIModel(selectedModel, systemInstruction);

    // Generate with ONLY Google Search tool
    // Temperature: 0.3 for refinement (balanced between precision and creativity),
    // 0.4 for generation (full creativity)
    const temperature = (currentPost && currentPost.trim()) ? 0.3 : 0.4;

    // Use MINIMAL thinking level for faster responses and to prevent thinking output
    // Gemini 3 Flash has thinking enabled by default at HIGH level
    // MINIMAL reduces latency and prevents reasoning from appearing in output
    // Wrapped with retry logic to handle 429 rate limit errors gracefully
    const result = await generateContentStreamWithRetry(generativeModel, {
      contents: conversationHistory,
      generationConfig: {
        temperature,
        topP: 0.95,
        maxOutputTokens: 2048,
      },
      tools,
      // thinkingConfig is a Gemini 3 feature not yet in SDK types
      thinkingConfig: {
        thinkingLevel: 'MINIMAL',
      },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    // Create and return stream
    const stream = createStreamHandler(result, userId, undefined, {
      workspaceId,
      workspaceName: workspaceData.name,
      operation: 'chat-web-search',
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
      },
    });
  } catch (error) {
    console.error('Error in web-search:', error);
    return new Response(
      JSON.stringify({
        error: error instanceof Error ? error.message : 'Unknown error',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}
