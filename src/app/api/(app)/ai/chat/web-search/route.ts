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
} from '@/lib/ai/shared-helpers';

// Build system instruction for web search chat
const systemInstruction = buildBaseSystemInstruction({
  includeWebSearch: true,
});

// Build tools for web search
const tools = buildToolsForGeneration({
  enableGoogleSearch: true,
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { currentPost, messages } = body;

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
    const { userId } = authResult.data;

    // Check AI credits
    const estimatedCredits = 10;
    const creditsError = await verifyAICredits(userId, estimatedCredits);
    if (creditsError) {
      return creditsError;
    }

    // Build conversation history
    const history = buildConversationHistory(messages.slice(0, -1));
    const latestMessage = messages[messages.length - 1] as ChatMessage;

    // Build message with context
    let messageWithContext = latestMessage.content;
    if (currentPost && currentPost.trim()) {
      // Refinement mode
      messageWithContext = `Current post:\n"${currentPost}"\n\nUser request: ${latestMessage.content}\n\nRefine the post according to the user's request. Use Google Search to find current, relevant information to enhance the post. Return ONLY the refined post text.\n\nCRITICAL: Do NOT use asterisks (*), underscores (_), or any markdown formatting. Social media platforms reject posts with these characters. Write in pure plain text only.`;
    } else {
      // Generation mode
      messageWithContext = `${latestMessage.content}

CRITICAL: Use Google Search to find relevant, current information. Search the web for:
- Recent trends or developments related to the topic
- Current statistics and data
- Real-world examples
- Expert insights

After searching and finding relevant information, write the social media post using those specific facts. Add [cite: N] markers for facts from search results. Return ONLY the final post text.

CRITICAL: Do NOT use asterisks (*), underscores (_), or any markdown formatting. Social media platforms reject posts with these characters. Write in pure plain text only.`;
    }

    // Build conversation history for generation
    const conversationHistory = history.concat([
      {
        role: 'user',
        parts: [{ text: messageWithContext }],
      },
    ]);

    // Initialize model with Google Search tool using shared helper
    const generativeModel = getVertexAIModel(TEXT_MODEL, systemInstruction);

    // Generate with Google Search tool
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
    console.error('Error in web-search:', error);
    return new Response(
      JSON.stringify({
        error: error instanceof Error ? error.message : 'Unknown error',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

