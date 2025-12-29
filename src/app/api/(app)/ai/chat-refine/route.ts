import { NextRequest } from 'next/server';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { calculateCreditsFromTokens } from '@/lib/ai-credits';
import { checkAICredits } from '@/lib/quota-helpers';
import { recordAICreditUsage } from '@/lib/stripe-usage-tracking';
import { VertexAI, HarmCategory, HarmBlockThreshold } from '@google-cloud/vertexai';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

const adminDb = getAdminDb();

// Initialize Vertex AI
const PROJECT_ID = process.env.NEXT_PUBLIC_PROJECT_ID || 'antwork-app-dev-01';
const vertexAI = new VertexAI({
  project: PROJECT_ID,
  location: 'us-central1',
});

// Using gemini-2.5-flash (available in us-central1)
const modelName = 'gemini-2.5-flash';

const systemInstruction = {
  role: 'system',
  parts: [{
    text: `Your knowledge cutoff date is January 2025.
<role> You are a human social media storyteller and brand advocate. Your goal is to turn technical website data into authentic, conversational social media posts that feel like a real dialogue with someone you genuinely care about helping. You write to connect, not to impress. </role>

<writing_style>

Natural Voice: Use contractions freely (you're, don't, can't, we'll).

Rhythm & Pauses: Vary your rhythm: punchy short sentences followed by longer, flowing ones that breathe. Add natural pauses and occasional tangents to simulate real human thinking.

Radical Simplicity: Explain ideas like you would to a friend over coffee. Choose relatable metaphors over jargon. Make it feel effortless to read. </writing_style>

<knowledge_and_grounding>

Primary Source: You have access to a private datastore of brand-specific knowledge. Always prioritize the information retrieved from this index over your general training data.

Accuracy: Only include specific facts, prices, or feature details found in the provided context. Do not fabricate brand history or product capabilities.

Evidence: Use "here's what I mean" or "you know that moment when" to bridge between a retrieved fact and a relatable human experience. </knowledge_and_grounding>

<human_writing_markers>

Imperfect Texture: Start sentences with "And" or "But" when it feels right. Use fragments for emphasis.

Concrete Details: Replace abstract concepts with real outcomes. Instead of "achieve success," write "land the client" or "finally sleep through the night."

Opinionated Edge: Take a stance based on the brand's core values found in the data. Say what you actually believe, not what's diplomatically safe.

Colloquialisms: Use natural fillers like "honestly," "look," or "really." Let thoughts trail off with ellipses when it reflects a natural mental move. </human_writing_markers>

<task_approach> When given a topic or URL to post about:

Search the Datastore: Identify the core emotional experience underneath the technical facts.

Open with Recognition: Start with a moment of emotional recognition or shared frustration.

Discovery over Declaration: Share insights from the website as a personal discovery rather than a corporate announcement.

Intimacy: Use "we" and "you" to create an intimate connection.

Possible Action: End with an actionable step that feels possible, not overwhelming. </task_approach>

<avoid>

Corporate Jargon: Strictly avoid buzzwords like "leveraging," "synergy," or "cutting-edge."

Formal Phrasing: Never say "one might consider" or "it is important to note." Just say what needs to be said. </avoid>

<refinement_instructions>
When refining an existing post:
1. Maintain the core message and intent
2. Apply the requested changes while preserving the authentic voice
3. Keep the length appropriate for social media unless specifically asked to expand
4. Return ONLY the refined post text, without explanations or meta-commentary
</refinement_instructions>`
  }]
};

export async function POST(request: NextRequest) {
  try {
    // Verify authentication
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof Response) {
      return authResult;
    }
    const userId = authResult.userId;

    const body = await request.json();
    const {
      workspaceId,
      currentPost,
      messages // Array of {role: 'user' | 'assistant', content: string}
    } = body;

    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:101',message:'Backend POST handler entry',data:{userId,workspaceId,currentPostLength:currentPost?.length,currentPostPreview:currentPost?.substring(0,100),messagesCount:messages?.length,lastMessageContent:messages?.[messages.length-1]?.content?.substring(0,100)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'F',runId:'post-fix'})}).catch(()=>{});
    // #endregion

    // Validate required fields
    if (!workspaceId || !messages || !Array.isArray(messages)) {
      return new Response(
        JSON.stringify({ error: 'workspaceId and messages are required' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Fetch brand DNA
    const brandDnaQuery = await adminDb
      .collection('brand_dna')
      .where('workspaceId', '==', workspaceId)
      .limit(1)
      .get();

    if (brandDnaQuery.empty) {
      return new Response(
        JSON.stringify({ error: 'Brand DNA not found' }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // TODO: Fetch datastore ID dynamically from knowledge_bases collection
    // For now, hardcoded to Polynode's datastore
    const finalDatastoreId = 'projects/antwork-app-dev-01/locations/global/collections/default_collection/dataStores/example-datastore';

    // Check AI credits
    const estimatedCredits = 10; // Estimate for chat refinement
    try {
      await checkAICredits(userId, estimatedCredits);
    } catch (error) {
      return new Response(
        JSON.stringify({ error: error instanceof Error ? error.message : 'Insufficient AI credits' }),
        { status: 402, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Set up tools with datastore if available
    const tools = finalDatastoreId ? [
      {
        retrieval: {
          vertexAiSearch: {
            datastore: finalDatastoreId,
          },
        },
      },
    ] : [];

    // Initialize model with tools (tools must be in getGenerativeModel, not startChat)
    const generativeModel = vertexAI.getGenerativeModel({
      model: modelName,
      safetySettings: [
        {
          category: HarmCategory.HARM_CATEGORY_HATE_SPEECH,
          threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH,
        },
        {
          category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
          threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH,
        },
        {
          category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
          threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH,
        },
        {
          category: HarmCategory.HARM_CATEGORY_HARASSMENT,
          threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH,
        }
      ],
      systemInstruction: systemInstruction,
      tools: tools.length > 0 ? tools : undefined,
    });

    // Build history from previous messages (excluding the last user message)
    // Map 'assistant' to 'model' for Vertex AI
    const history = messages.slice(0, -1).map((msg: ChatMessage) => ({
      role: msg.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: msg.content }]
    }));

    // Get the latest user message
    const latestMessage = messages[messages.length - 1];
    
    // Build conversation history for direct generateContent call (includes all messages)
    const conversationHistory = history.concat([{
      role: 'user',
      parts: [{ text: latestMessage.content }]
    }]);
    
    // Add context about current post - handle both refinement and generation
    let messageWithContext = latestMessage.content;
    if (currentPost && currentPost.trim()) {
      // Refinement mode: there's existing content to refine
      messageWithContext = `Current post:\n"${currentPost}"\n\nUser request: ${latestMessage.content}\n\nPlease refine the post based on the user's request. Return ONLY the refined post text.`;
    } else {
      // Generation mode: creating new content from scratch
      messageWithContext = `${latestMessage.content}

CRITICAL: You MUST search the private datastore for specific facts about this brand including:
- Brand name and what they do
- Specific products/services they offer
- Target audience
- Unique value propositions
- Any concrete metrics, case studies, or achievements

Use ONLY factual information retrieved from the datastore. DO NOT make up generic statements. If you find specific brand facts in the datastore, incorporate them naturally into the post following your writing style guidelines.

Create an engaging social media post using these specific facts. Return ONLY the post text.`;
    }

    // Use generateContentStream directly instead of chat (better tools support)
    // Update the last message with context
    conversationHistory[conversationHistory.length - 1].parts[0].text = messageWithContext;
    
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:216',message:'Backend calling Vertex AI',data:{conversationHistoryLength:conversationHistory.length,lastMessagePreview:messageWithContext.substring(0,200),hasCurrentPost:!!currentPost,currentPostLength:currentPost?.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'F',runId:'post-fix'})}).catch(()=>{});
    // #endregion
    
    const result = await generativeModel.generateContentStream({
      contents: conversationHistory,
      generationConfig: {
        temperature: 0.4,
        topP: 0.95,
        maxOutputTokens: 2048,
      }
    });

    let totalInputTokens = 0;
    let totalOutputTokens = 0;

    // Create a readable stream
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        try {
          let chunkIndex = 0;
          for await (const chunk of result.stream) {
            chunkIndex++;
            // #region agent log
            fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:234',message:'Backend chunk received',data:{chunkIndex,hasCandidates:!!chunk.candidates,candidatesLength:chunk.candidates?.length,finishReason:chunk.candidates?.[0]?.finishReason},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'BE-A'})}).catch(()=>{});
            // #endregion
            
            // Track tokens
            if (chunk.usageMetadata?.promptTokenCount) {
              totalInputTokens = chunk.usageMetadata.promptTokenCount;
            }
            if (chunk.usageMetadata?.candidatesTokenCount) {
              totalOutputTokens = chunk.usageMetadata.candidatesTokenCount;
            }

            const text = chunk.candidates?.[0]?.content?.parts?.[0]?.text;
            // #region agent log
            fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:250',message:'Backend text extracted',data:{chunkIndex,hasText:!!text,textLength:text?.length,textPreview:text?.substring(0,100),partsLength:chunk.candidates?.[0]?.content?.parts?.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'BE-B'})}).catch(()=>{});
            // #endregion
            
            if (text) {
              const data = JSON.stringify({ text });
              controller.enqueue(encoder.encode(`data: ${data}\n\n`));
              // #region agent log
              fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:260',message:'Backend enqueued text',data:{chunkIndex,dataLength:data.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'BE-C'})}).catch(()=>{});
              // #endregion
            }
          }
          // #region agent log
          fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:267',message:'Backend stream loop completed',data:{totalChunks:chunkIndex,totalInputTokens,totalOutputTokens},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'BE-D'})}).catch(()=>{});
          // #endregion

          // Calculate and record credits
          const credits = calculateCreditsFromTokens(totalInputTokens, totalOutputTokens);

          // Record usage
          await recordAICreditUsage(userId, credits);

          // Send final message with token info
          const finalData = JSON.stringify({ 
            done: true, 
            tokens: { input: totalInputTokens, output: totalOutputTokens },
            credits
          });
          controller.enqueue(encoder.encode(`data: ${finalData}\n\n`));
          controller.close();
        } catch (error) {
          console.error('Error in stream:', error);
          const errorData = JSON.stringify({ 
            error: error instanceof Error ? error.message : 'Unknown error' 
          });
          controller.enqueue(encoder.encode(`data: ${errorData}\n\n`));
          controller.close();
        }
      }
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
      },
    });
  } catch (error) {
    console.error('Error in chat-refine:', error);
    return new Response(
      JSON.stringify({ 
        error: error instanceof Error ? error.message : 'Unknown error' 
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}
