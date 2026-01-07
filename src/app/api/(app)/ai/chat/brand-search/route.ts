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
    const { currentPost, messages, mentionedPages } = body;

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
    const { userId, datastoreId } = authResult.data;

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
    if (currentPost && currentPost.trim()) {
      // Refinement mode
      messageWithContext = `Current post:\n"${currentPost}"\n\nUser request: ${latestMessage.content}${mentionedPagesContext}\n\nRefine the post according to the user's request. Search the brand knowledge base for specific details to enhance accuracy and specificity. Return ONLY the refined post text.\n\nCRITICAL: Do NOT use asterisks (*), underscores (_), or any markdown formatting. Social media platforms reject posts with these characters. Write in pure plain text only.`;
    } else {
      // Generation mode
      messageWithContext = `${latestMessage.content}${mentionedPagesContext}

CRITICAL: You have a retrieval tool. Search the brand knowledge base for relevant information. Find facts about:
- Company/brand name and what they do
- Products, services, features
- Target audience
- Achievements, metrics, case studies
- Pricing or capabilities

After retrieving brand information, write the social media post using those specific facts. Add [cite: N] markers for facts you retrieved. Return ONLY the final post text.

CRITICAL: Do NOT use asterisks (*), underscores (_), or any markdown formatting. Social media platforms reject posts with these characters. Write in pure plain text only.`;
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
    const result = await generativeModel.generateContentStream({
      contents: conversationHistory,
      generationConfig: {
        temperature: 0.4,
        topP: 0.95,
        maxOutputTokens: 2048,
      },
      tools,
    });

    // Create continuation function for incomplete text
    const continuationStream = async (incompleteText: string) => {
      const continuationPrompt = `Complete the following social media post. It was cut off mid-sentence. Finish it naturally with proper punctuation. Do not repeat any content, just complete it from where it left off:

${incompleteText}

Complete the post:`;
      
      const continuationResult = await generativeModel.generateContentStream({
        contents: [
          ...conversationHistory,
          {
            role: 'user',
            parts: [{ text: continuationPrompt }],
          },
        ],
        generationConfig: {
          temperature: 0.4,
          topP: 0.95,
          maxOutputTokens: 1024,
        },
        tools,
      });
      
      return continuationResult;
    };

    // Create and return stream with continuation function
    const stream = createStreamHandler(result, userId, undefined, continuationStream);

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

