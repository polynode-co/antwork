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
  TEXT_MODEL,
  generateContentStreamWithRetry,
} from '@/lib/ai/shared-helpers';

// Build system instruction for base chat (no external tools)
const systemInstruction = buildBaseSystemInstruction({
  includeKnowledgeApproach: true,
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { currentPost, messages, activePlatform, validationContext } = body;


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

USER REQUEST: ${latestMessage.content}${platformContext}${validationContextStr}

INSTRUCTIONS:
1. KEEP the original message, tone, and key points
2. ADD new content to make it longer/more detailed as requested
3. Maintain the same writing style and voice
4. The expanded post should be noticeably longer than the original
5. Add supporting details, examples, or elaboration

CRITICAL - NO MARKDOWN:
- Do NOT use asterisks (*) for emphasis - social media rejects these
- Do NOT use underscores (_) for emphasis
- Do NOT use any markdown formatting
- For emphasis, use CAPS or strong vocabulary instead
- Write in pure plain text only

Return ONLY the expanded post. No explanations.`;
      } else {
        // Minimal edit mode - strict surgical editing
        messageWithContext = `TASK: Make a MINIMAL edit to this post.

POST TO EDIT:
"""
${currentPost}
"""

USER REQUEST: ${latestMessage.content}${platformContext}${validationContextStr}

STRICT RULES - YOU MUST FOLLOW THESE EXACTLY:

1. COPY the entire post exactly as written above
2. Make ONLY the specific change the user requested
3. DO NOT change ANY other words, sentences, or punctuation
4. DO NOT rephrase, improve, or rewrite anything else
5. DO NOT add or remove content unless specifically asked

EXAMPLE:
- Post: "Hello world! Check out our product. #Sales #Marketing"
- User request: "remove hashtags"
- CORRECT output: "Hello world! Check out our product."
- WRONG output: "Hello world! Discover our amazing product." (changed words = WRONG)

Return ONLY the edited post. No explanations. No markdown formatting.`;
      }
    } else {
      // Generation mode
      messageWithContext = `${latestMessage.content}${platformContext}${validationContextStr}\n\nWrite a social media post based on this request. Use your knowledge and writing expertise to create an authentic, engaging post. Return ONLY the final post text.\n\nCRITICAL: Do NOT use asterisks (*), underscores (_), or any markdown formatting. Social media platforms reject posts with these characters. Write in pure plain text only.`;
    }

    // Build conversation history for generation
    const conversationHistory = history.concat([
      {
        role: 'user',
        parts: [{ text: messageWithContext }],
      },
    ]);

    // Initialize model without any external tools using shared helper
    const generativeModel = getVertexAIModel(TEXT_MODEL, systemInstruction);

    // Determine temperature based on task type:
    // - Minimal editing (remove hashtags, fix typo): low temperature (0.1) for deterministic results
    // - Expansion requests (make it larger/longer): medium temperature (0.3) for creativity while maintaining coherence
    // - Generation mode (no existing post): higher temperature (0.4) for full creativity
    const userRequestLower = latestMessage.content.toLowerCase();
    const isExpansionRequest = /\b(larger|longer|expand|more detail|add more|elaborate|extend|lengthen|flesh out|build on|develop further)\b/i.test(userRequestLower);
    const isRefinementMode = currentPost && currentPost.trim();

    let temperature = 0.4; // Default for generation mode
    if (isRefinementMode) {
      temperature = isExpansionRequest ? 0.3 : 0.1;
    }

    const generationConfig = {
      temperature,
      topP: 0.95,
      maxOutputTokens: 2048,
    };

    // Generate without any tools
    // Use MINIMAL thinking level for faster responses and to prevent thinking output
    // Gemini 3 Flash has thinking enabled by default at HIGH level
    // MINIMAL reduces latency and prevents reasoning from appearing in output
    // Wrapped with retry logic to handle 429 rate limit errors gracefully
    const result = await generateContentStreamWithRetry(generativeModel, {
      contents: conversationHistory,
      generationConfig,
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
      operation: 'chat-base',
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

