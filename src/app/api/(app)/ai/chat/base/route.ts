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
} from '@/lib/ai/shared-helpers';

// Build system instruction for base chat (no external tools)
const systemInstruction = buildBaseSystemInstruction({
  includeKnowledgeApproach: true,
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { currentPost, messages } = body;

    // #region agent log
    await fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'api/ai/chat/base:entry',message:'API route entry',data:{hasCurrentPost:!!currentPost,currentPostLength:currentPost?.length||0,currentPostPreview:currentPost?.substring(0,50)||'',messagesLength:messages?.length||0},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'F'})}).catch(()=>{});
    // #endregion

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
    // For refinement mode with currentPost, only include history if there are previous user messages
    // This ensures the first iteration focuses solely on refining the currentPost
    const historyMessages = messages.slice(0, -1);
    const history = currentPost && currentPost.trim() && historyMessages.length === 0 
      ? [] // No history for first iteration - focus on currentPost only
      : buildConversationHistory(historyMessages);
    const latestMessage = messages[messages.length - 1] as ChatMessage;

    // #region agent log
    await fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'api/ai/chat/base:before-context',message:'Before building message context',data:{historyLength:history.length,historyMessagesLength:historyMessages.length,latestMessageContent:latestMessage.content.substring(0,50),hasCurrentPost:!!currentPost,currentPostLength:currentPost?.length||0,isFirstIteration:currentPost && currentPost.trim() && historyMessages.length === 0},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'G'})}).catch(()=>{});
    // #endregion

    // Build message with context
    let messageWithContext = latestMessage.content;
    if (currentPost && currentPost.trim()) {
      // Refinement mode
      messageWithContext = `Current post:\n"${currentPost}"\n\nUser request: ${latestMessage.content}\n\nIMPORTANT: You must preserve the original post content and structure. Only make the specific change requested by the user. Do NOT rewrite or regenerate the post. Keep all original text, formatting, and structure exactly as it is, except for the specific modification requested. Return ONLY the refined post text with the requested change applied.\n\nCRITICAL: Do NOT use asterisks (*), underscores (_), or any markdown formatting. Social media platforms reject posts with these characters. Write in pure plain text only.`;
      // #region agent log
      await fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'api/ai/chat/base:refinement-mode',message:'Using refinement mode with currentPost',data:{messageWithContextLength:messageWithContext.length,messageWithContextPreview:messageWithContext.substring(0,300),currentPostIncluded:messageWithContext.includes(currentPost.substring(0,50)),historyLength:history.length,userRequest:latestMessage.content,fullPrompt:messageWithContext},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'G'})}).catch(()=>{});
      // #endregion
    } else {
      // Generation mode
      messageWithContext = `${latestMessage.content}\n\nWrite a social media post based on this request. Use your knowledge and writing expertise to create an authentic, engaging post. Return ONLY the final post text.\n\nCRITICAL: Do NOT use asterisks (*), underscores (_), or any markdown formatting. Social media platforms reject posts with these characters. Write in pure plain text only.`;
      // #region agent log
      await fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'api/ai/chat/base:generation-mode',message:'Using generation mode (no currentPost)',data:{messageWithContextLength:messageWithContext.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'F'})}).catch(()=>{});
      // #endregion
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

    // Generate without any tools
    const result = await generativeModel.generateContentStream({
      contents: conversationHistory,
      generationConfig: {
        temperature: 0.4,
        topP: 0.95,
        maxOutputTokens: 2048,
      },
      // No tools array - pure model knowledge
    });
    // #region agent log
    await fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'api/ai/chat/base:stream-created',message:'Stream created from generateContentStream',data:{maxOutputTokens:2048,conversationHistoryLength:conversationHistory.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H3'})}).catch(()=>{});
    // #endregion

    // Create continuation function for incomplete text
    const continuationStream = async (incompleteText: string) => {
      // Build continuation prompt with the incomplete text
      const continuationPrompt = `Complete the following social media post. It was cut off mid-sentence. Finish it naturally with proper punctuation. Do not repeat any content, just complete it from where it left off:

${incompleteText}

Complete the post:`;
      
      // Create continuation request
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
          maxOutputTokens: 1024, // Enough to complete the post
        },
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
    console.error('Error in base chat:', error);
    return new Response(
      JSON.stringify({
        error: error instanceof Error ? error.message : 'Unknown error',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

