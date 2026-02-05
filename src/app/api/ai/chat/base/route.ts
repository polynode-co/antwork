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
      // Unified refinement mode - let the model decide the appropriate scope of changes
      messageWithContext = `CURRENT POST:
"""
${currentPost}
"""

USER REQUEST: ${latestMessage.content}${platformContext}${validationContextStr}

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
   - Keep the original voice and message intact.

4. OPEN-ENDED REQUESTS (e.g. "improve this", "make it better", "any suggestions?"):
   - Use your best judgment on what would genuinely improve the post.
   - Focus on clarity, engagement, and authenticity.

Use your intelligence to understand what the user actually wants. Don't over-edit when a small change is needed, and don't under-edit when a rewrite is requested.

FORMATTING RULES:
- Do NOT use asterisks (*), underscores (_), or any markdown formatting.
- For emphasis, use CAPS or strong vocabulary instead.
- Write in pure plain text only.

Return ONLY the edited post. No explanations.`;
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

