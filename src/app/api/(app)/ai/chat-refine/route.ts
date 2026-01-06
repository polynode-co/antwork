/**
 * @deprecated This endpoint is deprecated and will be removed in a future version.
 * Please migrate to the new specialized endpoints:
 * 
 * - /api/ai/chat/brand-search - For brand-specific content with Vertex AI Search
 * - /api/ai/chat/web-search - For web-grounded content with Google Search
 * - /api/ai/chat/base - For content without external tools
 * - /api/ai/chat/create-image - For image generation (coming soon)
 * 
 * Benefits of the new endpoints:
 * - Optimized prompts for each tool type
 * - Better performance (no unnecessary fallback logic)
 * - Clearer intent and more predictable behavior
 * - Easier to test and maintain
 */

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
    domain?: string;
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

/**
 * Check if grounding metadata is insufficient
 * Returns true if the response lacks sufficient grounding data from Vertex AI Search
 */
function hasInsufficientGrounding(groundingMetadata: GroundingMetadata[]): boolean {
  if (!groundingMetadata || groundingMetadata.length === 0) {
    return true;
  }
  
  // Check if we have meaningful grounding chunks
  const totalChunks = groundingMetadata.reduce((sum, metadata) => {
    return sum + (metadata.groundingChunks?.length || 0);
  }, 0);
  
  // Check if we have grounding supports (indicates actual grounded content)
  const totalSupports = groundingMetadata.reduce((sum, metadata) => {
    return sum + (metadata.groundingSupports?.length || 0);
  }, 0);
  
  // Consider grounding sufficient if we have at least 1 chunk with supports
  // A single chunk with multiple supports is valuable
  return totalChunks === 0 || totalSupports === 0;
}


/**
 * Generate content with Google Search grounding using Vertex AI
 * Fallback when Vertex AI Search Datastore has insufficient data
 */
async function generateWithGoogleSearch(
  vertexAI: VertexAI,
  conversationHistory: any[],
  messageWithContext: string,
  modelName: string,
  systemInstruction: any
): Promise<{ success: boolean; content?: string; groundingMetadata?: GroundingMetadata[] }> {
  try {
    console.log('[Chat Refine - Google Search Fallback] Starting Google Search generation');
    
    // Create a model with Google Search grounding tool
    const googleSearchModel = vertexAI.getGenerativeModel({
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
    });

    // Update conversation with explicit search instruction
    const searchConversation = [...conversationHistory];
    searchConversation[searchConversation.length - 1] = {
      role: 'user',
      parts: [{
        text: `${messageWithContext}\n\nCRITICAL: Use Google Search to find relevant information. Search the web for facts about the topic and use those facts in your response. Add [cite: N] markers for any facts you find.`
      }]
    };

    // Generate with Google Search
    const result = await googleSearchModel.generateContent({
      contents: searchConversation,
      generationConfig: {
        temperature: 0.4,
        topP: 0.95,
        maxOutputTokens: 2048,
      },
      tools: [
        {
          google_search: {}
        }
      ] as any,
    });

    const candidate = result.response.candidates?.[0];
    
    // Get the full response text
    let responseText = '';
    if (candidate?.content?.parts) {
      for (const part of candidate.content.parts) {
        if (part.text) {
          responseText += part.text;
        }
      }
    }

    // Check if we got grounding from Google Search
    const groundingMetadata = candidate?.groundingMetadata;
    const hasGrounding = groundingMetadata && 
                        groundingMetadata.groundingChunks && 
                        groundingMetadata.groundingChunks.length > 0;

    // #region agent log
    fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:143',message:'Google Search fallback result',data:{hasGrounding,groundingChunksCount:groundingMetadata?.groundingChunks?.length||0,responseTextLength:responseText.length,hasCandidate:!!candidate},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'E'})}).catch(()=>{});
    // #endregion

    if (hasGrounding && responseText.length > 100) {
      console.log('[Chat Refine - Google Search Fallback] Success:', 
                  groundingMetadata.groundingChunks?.length, 'grounding chunks');
      
      return {
        success: true,
        content: responseText,
        groundingMetadata: groundingMetadata ? [groundingMetadata] : []
      };
    }

    console.log('[Chat Refine - Google Search Fallback] Insufficient grounding from search');
    return { success: false };
    
  } catch (error) {
    console.error('[Chat Refine - Google Search Fallback] Error:', error);
    return { success: false };
  }
}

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

RETRIEVAL TOOL USAGE:
- When you have a retrieval or search tool available, USE IT to find brand-specific information
- Search for factual details about the brand/company
- Ground your response in the retrieved information
- Add [cite: N] markers immediately after any statement using retrieved facts
- Citations format: "Statement here [cite: 1] another fact [cite: 2]"
- Prioritize retrieved information over your general knowledge

</knowledge_and_grounding>

<human_writing_markers>

Imperfect Texture: Start sentences with "And" or "But" when it feels right. Use fragments for emphasis.

Concrete Details: Replace abstract concepts with real outcomes. Instead of "achieve success," write "land the client" or "finally sleep through the night."

Opinionated Edge: Take a stance based on the brand's identity found in the data. Say what you actually believe, not what's diplomatically safe.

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
  // Log deprecation warning
  console.warn('[DEPRECATED] /api/ai/chat-refine is deprecated. Please migrate to:');
  console.warn('  - /api/ai/chat/brand-search (for brand-specific content)');
  console.warn('  - /api/ai/chat/web-search (for web-grounded content)');
  console.warn('  - /api/ai/chat/base (for content without external tools)');
  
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
      mentionedPages, // Optional array of page URLs mentioned with @
      selectedTool = null // Selected tool: 'brand-search', 'web-search', 'image-generation', or null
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
    
    // #region agent log
    fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:308',message:'Workspace searchConfig check',data:{hasSearchConfig:!!searchConfig,dataStoreId:searchConfig?.dataStoreId,workspaceId},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'A'})}).catch(()=>{});
    // #endregion
    
    if (searchConfig && searchConfig.dataStoreId) {
      const datastoreId = searchConfig.dataStoreId;
      finalDatastoreId = `projects/${PROJECT_ID}/locations/global/collections/default_collection/dataStores/${datastoreId}`;
    }
    // If no datastore configured, tools will be empty array (chat will work without RAG)
    
    // #region agent log
    fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:319',message:'Final datastore ID resolved',data:{finalDatastoreId,projectId:PROJECT_ID},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'A'})}).catch(()=>{});
    // #endregion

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

    // Build history from previous messages (excluding the last user message)
    // Map 'assistant' to 'model' for Vertex AI
    const history = messages.slice(0, -1).map((msg: ChatMessage) => ({
      role: msg.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: msg.content }]
    }));

    // Get the latest user message
    const latestMessage = messages[messages.length - 1];
    
    // Build context instruction for mentioned pages
    let mentionedPagesContext = '';    
    if (mentionedPages && mentionedPages.length > 0 && finalDatastoreId) {
      const pagesList = mentionedPages.map((url: string) => `- ${url}`).join('\n');
      mentionedPagesContext = `\n\nIMPORTANT - REFERENCED PAGES:\nThe user has specifically mentioned the following pages. Please retrieve and use information from these exact pages as the primary source for your response:\n${pagesList}\n\nUse the content from these pages to inform your response.\n`;
    }
    
    // #region agent log
    fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:348',message:'User message and context',data:{latestMessageContent:latestMessage.content.substring(0,200),hasMentionedPages:mentionedPages?.length>0,mentionedPagesCount:mentionedPages?.length||0,hasCurrentPost:!!currentPost},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'D'})}).catch(()=>{});
    // #endregion

    // Decide whether to provide tools based on user selection and context
    // User can select: 'brand-search', 'web-search', 'image-generation', or null (no tools)
    const userSelectedBrandSearch = selectedTool === 'brand-search';
    const userSelectedWebSearch = selectedTool === 'web-search';
    
    // Auto-enable brand search if user mentioned pages with @
    const shouldUseBrandSearch = userSelectedBrandSearch || (mentionedPages && mentionedPages.length > 0);
    
    // Build tools array based on user selection and availability
    const tools: any[] = [];
    
    // Add Vertex AI Search datastore if user selected brand search and datastore is available
    if (finalDatastoreId && shouldUseBrandSearch) {
      const retrievalTool = {
        retrieval: {
          vertexAiSearch: {
            datastore: finalDatastoreId,
          },
        },
      };
      tools.push(retrievalTool);
      // #region agent log
      fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:368',message:'Brand search tool added',data:{datastoreId:finalDatastoreId,shouldUseBrandSearch,retrievalConfig:JSON.stringify(retrievalTool)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'A'})}).catch(()=>{});
      // #endregion
    }
    
    // Add Google Search if user selected web search
    if (userSelectedWebSearch) {
      tools.push({
        google_search: {}
      } as any);
    }
    
    console.log('[Chat Refine] Tool decision:', {
      selectedTool,
      hasMentionedPages: mentionedPages?.length > 0,
      shouldUseBrandSearch,
      willHaveTools: tools.length > 0,
      toolType: tools.length > 0 ? (tools[0].retrieval ? 'brand-search' : 'web-search') : 'none',
      forcingToolUse: tools.length > 0 // toolConfig mode: ANY
    });

    // Initialize model (tools will be passed in generateContentStream call)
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
    });
    
    // Build conversation history for direct generateContent call (includes all messages)
    const conversationHistory = history.concat([{
      role: 'user',
      parts: [{ text: latestMessage.content }]
    }]);
    
    // Add context about current post - handle both refinement and generation
    let messageWithContext = latestMessage.content;
    if (currentPost && currentPost.trim()) {
      // Refinement mode: there's existing content to refine
      messageWithContext = `Current post:\n"${currentPost}"\n\nUser request: ${latestMessage.content}${mentionedPagesContext}\n\nRefine the post according to the user's request. If you have a retrieval or search tool available, use it to enhance the content with accurate information. Return ONLY the refined post text.`;
    } else {
      // Generation mode: creating new content from scratch
      // Build explicit instruction based on whether tools are available
      if (tools.length > 0 && tools.some(t => t.retrieval)) {
        messageWithContext = `${latestMessage.content}${mentionedPagesContext}

CRITICAL: You have a retrieval tool. Search the brand knowledge base for relevant information. Find facts about:
- Company/brand name and what they do
- Products, services, features
- Target audience
- Achievements, metrics, case studies
- Pricing or capabilities

After retrieving brand information, write the social media post using those specific facts. Add [cite: N] markers for facts you retrieved. Return ONLY the final post text.`;
      } else {
        messageWithContext = `${latestMessage.content}${mentionedPagesContext}\n\nReturn ONLY the post text.`;
      }
    }

    // Use generateContentStream directly instead of chat (better tools support)
    // Update the last message with context
    conversationHistory[conversationHistory.length - 1].parts[0].text = messageWithContext;
    
    // #region agent log
    fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:453',message:'Final message sent to Vertex AI',data:{fullMessage:messageWithContext,toolsCount:tools.length,hasDatastoreTool:tools.some(t=>t.retrieval),currentPost:currentPost||'none'},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'D'})}).catch(()=>{});
    // #endregion

    // Start Google Search Fallback in parallel only if brand search is enabled but web search is not
    // This ensures we don't wait sequentially if the datastore returns insufficient results
    let googleSearchPromise: Promise<{ success: boolean; content?: string; groundingMetadata?: GroundingMetadata[] }> | null = null;
    
    // Only use fallback if:
    // 1. Brand search is enabled (user wants search)
    // 2. Web search is NOT already enabled (to avoid duplicate searches)
    // 3. Datastore is available
    if (finalDatastoreId && shouldUseBrandSearch && !userSelectedWebSearch) {
      console.log('[Chat Refine] Starting speculative Google Search fallback in parallel with Datastore search');
      
      googleSearchPromise = generateWithGoogleSearch(
        vertexAI,
        conversationHistory,
        messageWithContext,
        modelName,
        systemInstruction
      );
    }
    
    // First attempt: Use Vertex AI Search datastore (if configured)
    const generateConfig: any = {
      contents: conversationHistory,
      generationConfig: {
        temperature: 0.4,
        topP: 0.95,
        maxOutputTokens: 2048,
      },
    };
    
    // Add tools if available
    if (tools.length > 0) {
      generateConfig.tools = tools;
    }
    
    // #region agent log
    fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:468',message:'Generate config before API call',data:{hasTools:!!generateConfig.tools,toolsLength:generateConfig.tools?.length||0,toolsDetails:JSON.stringify(generateConfig.tools)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'G'})}).catch(()=>{});
    // #endregion
    
    let result = await generativeModel.generateContentStream(generateConfig);
    
    let totalInputTokens = 0;
    let totalOutputTokens = 0;

    // Create a readable stream
    const encoder = new TextEncoder();
    const accumulatedGroundingMetadata: GroundingMetadata[] = [];
    let accumulatedText = ''; // Track full generated text for citation insertion
    
    const stream = new ReadableStream({
      async start(controller) {
        try {
          // #region agent log
          fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:493',message:'Starting stream processing',data:{hasTools:tools.length>0,hasBrandSearch:tools.some(t=>t.retrieval)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B'})}).catch(()=>{});
          // #endregion
          
          // First pass: collect all chunks and metadata
          let chunkCount = 0;
          for await (const chunk of result.stream) {
            chunkCount++;
            // Track tokens
            if (chunk.usageMetadata?.promptTokenCount) {
              totalInputTokens = chunk.usageMetadata.promptTokenCount;
            }
            if (chunk.usageMetadata?.candidatesTokenCount) {
              totalOutputTokens = chunk.usageMetadata.candidatesTokenCount;
            }

            const text = chunk.candidates?.[0]?.content?.parts?.[0]?.text;
            const groundingMetadata = chunk.candidates?.[0]?.groundingMetadata;
            const candidateContent = chunk.candidates?.[0]?.content;
            
            // #region agent log
            fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:504',message:'Received chunk from Vertex AI',data:{chunkIndex:chunkCount,hasText:!!text,textLength:text?.length||0,hasGroundingMetadata:!!groundingMetadata,groundingChunksCount:groundingMetadata?.groundingChunks?.length||0,groundingSupportsCount:groundingMetadata?.groundingSupports?.length||0,contentPartsCount:candidateContent?.parts?.length||0},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'C'})}).catch(()=>{});
            // #endregion
            
            // Accumulate grounding metadata
            if (groundingMetadata) {
              accumulatedGroundingMetadata.push(groundingMetadata);
              // #region agent log
              if (groundingMetadata.groundingChunks && groundingMetadata.groundingChunks.length > 0) {
                fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:516',message:'Grounding chunks details',data:{chunkIndex:chunkCount,chunks:groundingMetadata.groundingChunks.map(c=>({hasWeb:!!c.web,hasRetrievedContext:!!c.retrievedContext,uri:c.web?.uri||c.retrievedContext?.uri,title:c.web?.title||c.retrievedContext?.title}))},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B'})}).catch(()=>{});
              }
              // #endregion
            }
            
            if (text) {
              accumulatedText += text; // Accumulate for citation insertion
              const data = JSON.stringify({ text });
              controller.enqueue(encoder.encode(`data: ${data}\n\n`));
            }
          }
          
          // #region agent log
          fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:521',message:'Stream processing completed',data:{chunkCount,accumulatedMetadataLength:accumulatedGroundingMetadata.length,accumulatedTextLength:accumulatedText.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B'})}).catch(()=>{});
          // #endregion
          
          // Check if grounding was insufficient and we should try Google Search fallback
          const insufficientGrounding = hasInsufficientGrounding(accumulatedGroundingMetadata);
          // #region agent log
          fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:518',message:'Grounding check after datastore search',data:{insufficientGrounding,accumulatedMetadataLength:accumulatedGroundingMetadata.length,totalChunks:accumulatedGroundingMetadata.reduce((sum,m)=>sum+(m.groundingChunks?.length||0),0),hasDatastore:!!finalDatastoreId,shouldUseBrandSearch,userSelectedWebSearch},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'C'})}).catch(()=>{});
          // #endregion
          if (finalDatastoreId && shouldUseBrandSearch && !userSelectedWebSearch && insufficientGrounding) {
            console.log('[Chat Refine] Insufficient grounding detected, using parallel Google Search result');
            
            // Notify user about fallback
            const fallbackMessage = JSON.stringify({ 
              enhancing: true,
              message: 'Searching web for additional information...'
            });
            controller.enqueue(encoder.encode(`data: ${fallbackMessage}\n\n`));
            
            // Await the parallel promise instead of starting a new call
            let googleSearchResult;
            if (googleSearchPromise) {
                googleSearchResult = await googleSearchPromise;
            } else {
                // Fallback if promise wasn't started (shouldn't happen with current logic but good for safety)
                googleSearchResult = await generateWithGoogleSearch(
                  vertexAI,
                  conversationHistory,
                  messageWithContext,
                  modelName,
                  systemInstruction
                );
            }
            
            if (googleSearchResult.success && googleSearchResult.content) {
              console.log('[Chat Refine] Google Search provided sufficient results');
              
              // Update content with Google Search results
              accumulatedText = googleSearchResult.content;
              // Clear and repopulate grounding metadata
              accumulatedGroundingMetadata.length = 0;
              if (googleSearchResult.groundingMetadata) {
                accumulatedGroundingMetadata.push(...googleSearchResult.groundingMetadata);
              }
              
              // Stream the Google Search response
              const data = JSON.stringify({ text: googleSearchResult.content });
              controller.enqueue(encoder.encode(`data: ${data}\n\n`));
            } else {
              console.log('[Chat Refine] Google Search fallback also returned insufficient results');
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
          const citations: Array<{ index: number; uri: string; displayUrl?: string; title?: string }> = [];
          
          accumulatedGroundingMetadata.forEach((metadata) => {
            if (metadata.groundingChunks) {
              metadata.groundingChunks.forEach((chunk: GroundingChunk) => {
                // Handle both web search (chunk.web) and datastore retrieval (chunk.retrievedContext)
                if (chunk.web) {
                  // Web search result
                  const webUri = chunk.web.uri || '';
                  const webTitle = chunk.web.title || '';
                  let displayUrl = webUri; // Default to same as URI
                  
                  // For Vertex AI redirect URLs, create a clean display URL from the domain
                  // Keep the redirect URL for href (it redirects to the actual page)
                  // Show the clean domain URL for display (better UX)
                  if (webUri.includes('vertexaisearch.cloud.google.com/grounding-api-redirect')) {
                    const domain = chunk.web.domain || webTitle;
                    if (domain) {
                      // Construct display URL from domain (add https:// if not present)
                      displayUrl = domain.startsWith('http') ? domain : `https://${domain}`;
                    }
                  }
                  
                  citations.push({
                    index: citations.length + 1,
                    uri: webUri, // Keep redirect URL for href
                    displayUrl: displayUrl, // Clean domain URL for display
                    title: webTitle
                  });
                } else if (chunk.retrievedContext) {
                  // Vertex AI Search datastore result
                  const uri = chunk.retrievedContext.uri || '';
                  const title = chunk.retrievedContext.title || '';
                  let displayUrl = uri; // Default to same as URI
                  
                  // Clean up Vertex AI redirect URLs to show actual source domain
                  // The redirect URL format: https://vertexaisearch.cloud.google.com/grounding-api-redirect/...
                  // Google doesn't provide the full target URL in the response, only the domain
                  if (uri.includes('vertexaisearch.cloud.google.com/grounding-api-redirect')) {
                    // Use title as the domain and construct a clean display URL
                    // The title typically contains the page title or domain
                    if (title) {
                      // If title looks like a domain, use it for display
                      // Check if title contains a domain pattern
                      const domainMatch = title.match(/([a-z0-9-]+\.[a-z]{2,})/i);
                      if (domainMatch) {
                        displayUrl = `https://${domainMatch[0]}`;
                      }
                    }
                  }

                  // Only add if not a duplicate URI
                  if (uri && !citations.some(c => c.uri === uri)) {
                    citations.push({
                      index: citations.length + 1,
                      uri, // Keep redirect URL for href
                      displayUrl: displayUrl, // Clean domain URL for display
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
