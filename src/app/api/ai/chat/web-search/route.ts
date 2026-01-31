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
      // Refinement mode
      messageWithContext = `Current post:\n"${currentPost}"\n\nUser request: ${latestMessage.content}${mentionedPagesContext}${companyContext}${platformContext}\n\nRefine the post according to the user's request. Use Google Search to find current, relevant information. Return ONLY the refined post text.\n\nCRITICAL: Do NOT use asterisks (*), underscores (_), or any markdown formatting. Social media platforms reject posts with these characters. Write in pure plain text only. Do NOT include a "Sources:" section - sources will be tracked automatically.`;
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
    // Gemini 3 Flash has thinking enabled by default at HIGH level
    // MINIMAL reduces latency and prevents reasoning from appearing in output
    const result = await generativeModel.generateContentStream({
      contents: conversationHistory,
      generationConfig: {
        temperature: 0.4,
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
