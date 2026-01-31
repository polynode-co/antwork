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

// Build system instruction for brand search chat
const systemInstruction = buildBaseSystemInstruction({
  includeBrandSearch: true,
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
    const { userId, workspaceId, workspaceData, datastoreId } = authResult.data;

    // Check if datastore is available
    if (!datastoreId) {
      return new Response(
        JSON.stringify({
          error: 'Brand search is not configured for this workspace. Please configure a datastore first.',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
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

    // Build message with context
    let messageWithContext = latestMessage.content;

    // Add platform context if available (for platform-optimized posts)
    const platformContext = activePlatform
      ? `\n\nIMPORTANT PLATFORM CONTEXT: You are currently editing content specifically for ${activePlatform.toUpperCase()}. Focus ONLY on this platform's content. Ignore any content in the conversation history that may be for other platforms. Your response should be optimized for ${activePlatform} only.`
      : '';

    if (currentPost && currentPost.trim()) {
      // Refinement mode
      messageWithContext = `Current post:\n"${currentPost}"\n\nUser request: ${latestMessage.content}${mentionedPagesContext}${platformContext}\n\nRefine the post according to the user's request. Search the brand knowledge base for specific details to enhance accuracy and specificity. Return ONLY the refined post text.\n\nCRITICAL: Do NOT use asterisks (*), underscores (_), or any markdown formatting. Social media platforms reject posts with these characters. Write in pure plain text only. Do NOT include a "Sources:" section - sources will be tracked automatically.`;
    } else {
      // Generation mode
      messageWithContext = `${latestMessage.content}${mentionedPagesContext}${platformContext}

CRITICAL: You have a retrieval tool. Search the brand knowledge base for relevant information. Find facts about:
- Company/brand name and what they do
- Products, services, features
- Target audience
- Achievements, metrics, case studies
- Pricing or capabilities

After retrieving brand information, write the social media post using those specific facts naturally. Return ONLY the post text itself.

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

    // Extract dataStoreId from the full path (format: projects/.../dataStores/ID)
    // The datastoreId from verifyAuthAndWorkspace is already the full path
    // We need to extract just the ID for buildToolsForGeneration
    let dataStoreIdOnly: string | undefined;
    if (datastoreId) {
      // Extract ID from path like: projects/.../dataStores/ID
      const match = datastoreId.match(/dataStores\/([^/]+)$/);
      dataStoreIdOnly = match ? match[1] : undefined;
    }
    
    if (!dataStoreIdOnly) {
      return new Response(
        JSON.stringify({
          error: 'Brand search is not configured for this workspace. Please configure a datastore first.',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }
    
    // Build tools using shared helper
    const tools = buildToolsForGeneration({
      enableVertexAISearch: true,
      vertexAISearchDataStoreId: dataStoreIdOnly,
    });

    // Initialize model with brand search tool using shared helper
    const generativeModel = getVertexAIModel(TEXT_MODEL, systemInstruction);

    // Generate with brand search tool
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

    // Create continuation function for incomplete text
    // Create and return stream
    const stream = createStreamHandler(result, userId, undefined, {
      workspaceId,
      workspaceName: workspaceData.name,
      operation: 'chat-brand-search',
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
      },
    });
  } catch (error) {
    console.error('Error in brand-search:', error);
    return new Response(
      JSON.stringify({
        error: error instanceof Error ? error.message : 'Unknown error',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

