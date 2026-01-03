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
  mentionedPages?: string[];
}

interface GroundingSegment {
  endIndex?: number;
  startIndex?: number;
}

interface GroundingSupport {
  segment?: GroundingSegment;
  groundingChunkIndices?: number[];
}

interface GroundingChunk {
  web?: {
    uri?: string;
    title?: string;
  };
  retrievedContext?: {
    uri?: string;
    title?: string;
  };
}

interface GroundingMetadata {
  groundingSupports?: GroundingSupport[];
  groundingChunks?: GroundingChunk[];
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

CRITICAL: You have access to a private datastore containing brand-specific knowledge. You MUST proactively search this datastore whenever the user asks about brand features, services, values, security, pricing, or any brand-specific information.

Primary Source: ALWAYS prioritize information retrieved from the datastore over your general training data. Search the datastore first before answering.

Accuracy: Only include specific facts, prices, or feature details found in the provided context. Do not fabricate brand history or product capabilities. If you cannot find specific information in the datastore, acknowledge it naturally.

Evidence: Use "here's what I mean" or "you know that moment when" to bridge between a retrieved fact and a relatable human experience.

Citations: When you retrieve information from the datastore, you MUST include inline citation markers in your response. Add [cite: N] immediately after ANY statement that uses retrieved information, where N is the citation number (1, 2, 3, etc.). These citations will be shown as interactive references to users. Example: "We use end-to-end encryption for all data [cite: 1] and conduct regular security audits [cite: 2]." DO NOT skip citations - they are required for all grounded facts. </knowledge_and_grounding>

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

Formal Phrasing: Never say "one might consider" or "it is important to note." Just say what needs to be said.

Markdown/Rich Text: ABSOLUTELY FORBIDDEN - NEVER use asterisks (*), underscores (_), bold, italics, or any markdown formatting characters in your output. Social media platforms reject posts with these characters. Write in pure plain text only. For emphasis, use uppercase words (e.g. "REALLY"), strong vocabulary, or natural language emphasis instead. Any use of *, _, #, or other formatting symbols will break the post. </avoid>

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
      messages, // Array of {role: 'user' | 'assistant', content: string, mentionedPages?: string[]}
      mentionedPages // Optional array of page URLs mentioned with @
    } = body;

    // Validate required fields
    if (!workspaceId || !messages || !Array.isArray(messages)) {
      return new Response(
        JSON.stringify({ error: 'workspaceId and messages are required' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Fetch workspace to get datastore ID
    const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
    const workspaceDoc = await workspaceRef.get();

    if (!workspaceDoc.exists) {
      return new Response(
        JSON.stringify({ error: 'Workspace not found' }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const workspaceData = workspaceDoc.data();
    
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

    // Get datastore ID dynamically from workspace searchConfig
    const searchConfig = workspaceData?.searchConfig;
    let finalDatastoreId: string | undefined = undefined;
    
    if (searchConfig && searchConfig.dataStoreId) {
      const datastoreId = searchConfig.dataStoreId;
      finalDatastoreId = `projects/${PROJECT_ID}/locations/global/collections/default_collection/dataStores/${datastoreId}`;
    }
    // If no datastore configured, tools will be empty array (chat will work without RAG)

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
    
    // Build context instruction for mentioned pages
    // The Gemini model with Vertex AI Search retrieval tool will automatically
    // retrieve and ground content from these URLs    
    let mentionedPagesContext = '';    
    if (mentionedPages && mentionedPages.length > 0 && finalDatastoreId) {
      // Build a context instruction that tells Gemini to use these specific pages
      // The retrieval tool will automatically fetch and ground content from the datastore
      const pagesList = mentionedPages.map((url: string) => `- ${url}`).join('\n');
      mentionedPagesContext = `\n\nIMPORTANT - REFERENCED PAGES:\nThe user has specifically mentioned the following pages. Please retrieve and use information from these exact pages as the primary source for your response:\n${pagesList}\n\nUse the content from these pages to inform your response.\n`;    }
    
    // Build conversation history for direct generateContent call (includes all messages)
    const conversationHistory = history.concat([{
      role: 'user',
      parts: [{ text: latestMessage.content }]
    }]);
    
    // Add context about current post - handle both refinement and generation
    let messageWithContext = latestMessage.content;
    if (currentPost && currentPost.trim()) {
      // Refinement mode: there's existing content to refine
      messageWithContext = `Current post:\n"${currentPost}"\n\nUser request: ${latestMessage.content}${mentionedPagesContext}\n\nIMPORTANT: Use your retrieval tool to search the private datastore for any additional brand-specific facts that would improve this post. Then refine the post based on the user's request and any relevant facts you retrieve. Return ONLY the refined post text with [cite: N] markers for retrieved facts.`;
    } else {
      // Generation mode: creating new content from scratch
      messageWithContext = `${latestMessage.content}${mentionedPagesContext}

MANDATORY REQUIREMENT: Before writing anything, you MUST use your retrieval tool to search the private datastore. This is not optional - you cannot proceed without searching first.

Search the datastore for:
- Brand name and what they do
- Specific products/services they offer
- Target audience and customers
- Unique value propositions
- Concrete metrics, case studies, or achievements
- Any specific facts about features, pricing, or capabilities

After retrieving information from the datastore, create an engaging social media post using ONLY the specific facts you found. DO NOT use generic statements or make assumptions. If the datastore doesn't contain specific information, acknowledge that naturally.

Return ONLY the post text with [cite: N] markers for any retrieved facts.`;
    }

    // Use generateContentStream directly instead of chat (better tools support)
    // Update the last message with context
    conversationHistory[conversationHistory.length - 1].parts[0].text = messageWithContext;
    
    const result = await generativeModel.generateContentStream({
      contents: conversationHistory,
      generationConfig: {
        temperature: 0.4,
        topP: 0.95,
        maxOutputTokens: 2048,
      },
      tools: tools.length > 0 ? tools : undefined,
    });

    let totalInputTokens = 0;
    let totalOutputTokens = 0;

    // Create a readable stream
    const encoder = new TextEncoder();
    const accumulatedGroundingMetadata: GroundingMetadata[] = [];
    let accumulatedText = ''; // Track full generated text for citation insertion
    
    const stream = new ReadableStream({
      async start(controller) {
        try {
          for await (const chunk of result.stream) {
            // Track tokens
            if (chunk.usageMetadata?.promptTokenCount) {
              totalInputTokens = chunk.usageMetadata.promptTokenCount;
            }
            if (chunk.usageMetadata?.candidatesTokenCount) {
              totalOutputTokens = chunk.usageMetadata.candidatesTokenCount;
            }

            const text = chunk.candidates?.[0]?.content?.parts?.[0]?.text;
            const groundingMetadata = chunk.candidates?.[0]?.groundingMetadata;
            
            // Accumulate grounding metadata
            if (groundingMetadata) {
              accumulatedGroundingMetadata.push(groundingMetadata);
            }
            
            if (text) {
              accumulatedText += text; // Accumulate for citation insertion
              const data = JSON.stringify({ text });
              controller.enqueue(encoder.encode(`data: ${data}\n\n`));
            }
          }

          // Check if we have grounding supports to insert citations
          const finalMetadata = accumulatedGroundingMetadata.find(m => m.groundingSupports && m.groundingSupports.length > 0);
          
          // Insert citation markers if we have grounding supports
          let annotatedText = accumulatedText;
          if (finalMetadata && finalMetadata.groundingSupports && finalMetadata.groundingSupports.length > 0) {
            // Sort supports by endIndex in descending order (insert from end to start to preserve indices)
            const sortedSupports = [...finalMetadata.groundingSupports].sort((a: GroundingSupport, b: GroundingSupport) => 
              (b.segment?.endIndex || 0) - (a.segment?.endIndex || 0)
            );            
            for (const support of sortedSupports) {
              if (support.segment && support.groundingChunkIndices && support.groundingChunkIndices.length > 0) {
                const chunkIndex = support.groundingChunkIndices[0];
                
                // Verify we have the actual chunk data for this index before inserting a marker
                // The indices refer to the groundingChunks array in the SAME metadata object
                if (finalMetadata.groundingChunks && finalMetadata.groundingChunks[chunkIndex]) {
                  const endIndex = support.segment.endIndex;
                  const citationIndex = chunkIndex + 1; // Convert 0-based to 1-based
                  const citationMarker = ` [cite: ${citationIndex}]`;
                  
                  // Insert citation marker at the end of the grounded segment
                  annotatedText = annotatedText.slice(0, endIndex) + citationMarker + annotatedText.slice(endIndex);
                }
              }
            }
            
            // Send the annotated text with citations as a correction/update message
            if (annotatedText !== accumulatedText) {
              const correctionData = JSON.stringify({ 
                textWithCitations: annotatedText,
                replacePrevious: true 
              });
              controller.enqueue(encoder.encode(`data: ${correctionData}\n\n`));
            }
          }

          // Calculate and record credits
          const credits = calculateCreditsFromTokens(totalInputTokens, totalOutputTokens);

          // Record usage
          await recordAICreditUsage(userId, credits);

          // Merge all grounding metadata and extract citations
          const citations: Array<{ index: number; uri: string; title?: string }> = [];
          accumulatedGroundingMetadata.forEach((metadata) => {
            if (metadata.groundingChunks) {
              metadata.groundingChunks.forEach((chunk: GroundingChunk) => {
                // Handle both web search (chunk.web) and datastore retrieval (chunk.retrievedContext)
                if (chunk.web) {
                  // Web search result
                  citations.push({
                    index: citations.length + 1,
                    uri: chunk.web.uri || '',
                    title: chunk.web.title || ''
                  });
                } else if (chunk.retrievedContext) {
                  // Vertex AI Search datastore result
                  const uri = chunk.retrievedContext.uri || '';
                  const title = chunk.retrievedContext.title || '';
                  
                  // Only add if not a duplicate URI
                  if (uri && !citations.some(c => c.uri === uri)) {
                    citations.push({
                      index: citations.length + 1,
                      uri,
                      title
                    });
                  }
                }
              });
            }
          });

          // Send final message with token info and citations
          const finalData = JSON.stringify({ 
            done: true, 
            tokens: { input: totalInputTokens, output: totalOutputTokens },
            credits,
            citations: citations.length > 0 ? citations : undefined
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
