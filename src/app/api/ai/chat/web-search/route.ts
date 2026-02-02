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
    const { currentPost, messages, mentionedPages, activePlatform } = body;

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
      // Refinement mode - determine if this is an expansion request or a minimal edit
      const userRequestLower = latestMessage.content.toLowerCase();
      const isExpansionRequest = /\b(larger|longer|expand|more detail|add more|elaborate|extend|lengthen|flesh out|build on|develop further)\b/i.test(userRequestLower);

      if (isExpansionRequest) {
        // Expansion mode - user wants to add content
        messageWithContext = `TASK: Expand this post as the user requested.

POST TO EXPAND:
"""
${currentPost}
"""

USER REQUEST: ${latestMessage.content}${mentionedPagesContext}${companyContext}${platformContext}

INSTRUCTIONS:
1. KEEP the original message, tone, and key points
2. Use Google Search to find relevant facts and details to add
3. ADD new content to make it longer/more detailed as requested
4. Maintain the same writing style and voice
5. The expanded post should be noticeably longer than the original

CRITICAL - NO MARKDOWN:
- Do NOT use asterisks (*) for emphasis - social media rejects these
- Do NOT use underscores (_) for emphasis
- Do NOT use any markdown formatting
- For emphasis, use CAPS or strong vocabulary instead
- Do NOT add inline citations like [cite: 1]
- Do NOT include a "Sources:" section at the end
- Write in pure plain text only

Return ONLY the expanded post.`;
      } else {
        // Minimal edit mode - strict surgical editing
        messageWithContext = `TASK: Make a MINIMAL edit to this post.

POST TO EDIT:
"""
${currentPost}
"""

USER REQUEST: ${latestMessage.content}${mentionedPagesContext}${companyContext}${platformContext}

STRICT RULES - YOU MUST FOLLOW THESE EXACTLY:

1. COPY the entire post exactly as written above
2. Make ONLY the specific change the user requested
3. DO NOT change ANY other words, sentences, or punctuation
4. DO NOT rephrase, improve, or rewrite anything else
5. If user asks to add facts, use Google Search then add WITHOUT changing existing text

EXAMPLE:
- Post: "Hello world! Check out our product. #Sales #Marketing"
- User request: "remove hashtags"
- CORRECT output: "Hello world! Check out our product."
- WRONG output: "Hello world! Discover our amazing product." (changed words = WRONG)

Return ONLY the edited post. No explanations. No markdown. No "Sources:" section.`;
      }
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
    const generativeModel = getVertexAIModel(TEXT_MODEL, systemInstruction);

    // Generate with ONLY Google Search tool
    // Use MINIMAL thinking level for faster responses and to prevent thinking output
    // Determine temperature based on task type
    const userRequestLowerForTemp = latestMessage.content.toLowerCase();
    const isExpansionRequestForTemp = /\b(larger|longer|expand|more detail|add more|elaborate|extend|lengthen|flesh out|build on|develop further)\b/i.test(userRequestLowerForTemp);
    const isRefinementMode = currentPost && currentPost.trim();

    let temperature = 0.4; // Default for generation mode
    if (isRefinementMode) {
      temperature = isExpansionRequestForTemp ? 0.3 : 0.1;
    }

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
