import { NextRequest } from 'next/server';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { calculateCreditsFromTokens } from '@/lib/ai-credits';
import { checkAICredits } from '@/lib/quota-helpers';
import { recordAICreditUsage } from '@/lib/stripe-usage-tracking';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  mentionedPages?: string[];
}

export interface GroundingSegment {
  endIndex?: number;
  startIndex?: number;
}

export interface GroundingSupport {
  segment?: GroundingSegment;
  groundingChunkIndices?: number[];
}

export interface GroundingChunk {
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

export interface GroundingMetadata {
  groundingSupports?: GroundingSupport[];
  groundingChunks?: GroundingChunk[];
}

export interface Citation {
  index: number;
  uri: string;
  displayUrl?: string;
  title?: string;
}

import type { Workspace } from '@/types/database';

export interface AuthResult {
  userId: string;
  workspaceId: string;
  workspaceData: Workspace;
  datastoreId?: string;
}

const adminDb = getAdminDb();

/**
 * Verify authentication and fetch workspace data
 */
interface RequestBody {
  workspaceId?: string;
  [key: string]: unknown;
}

export async function verifyAuthAndWorkspace(
  request: NextRequest,
  body: RequestBody
): Promise<{ success: false; response: Response } | { success: true; data: AuthResult }> {
  // Verify authentication
  const authResult = await verifyAuthOrRespond(request);
  if (authResult instanceof Response) {
    return { success: false, response: authResult };
  }
  const userId = authResult.userId;

  const { workspaceId } = body;

  // Validate workspace ID
  if (!workspaceId) {
    return {
      success: false,
      response: new Response(
        JSON.stringify({ error: 'workspaceId is required' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      ),
    };
  }

  // Fetch workspace
  const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
  const workspaceDoc = await workspaceRef.get();

  if (!workspaceDoc.exists) {
    return {
      success: false,
      response: new Response(
        JSON.stringify({ error: 'Workspace not found' }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      ),
    };
  }

  const workspaceData = workspaceDoc.data() as Workspace;

  // Get datastore ID if available
  const PROJECT_ID = process.env.NEXT_PUBLIC_PROJECT_ID || 'antwork-app-dev-01';
  const searchConfig = workspaceData?.searchConfig;
  let datastoreId: string | undefined = undefined;

  if (searchConfig && searchConfig.dataStoreId) {
    datastoreId = `projects/${PROJECT_ID}/locations/global/collections/default_collection/dataStores/${searchConfig.dataStoreId}`;
  }

  return {
    success: true,
    data: {
      userId,
      workspaceId,
      workspaceData,
      datastoreId,
    },
  };
}

/**
 * Check if user has sufficient AI credits
 */
export async function verifyAICredits(
  userId: string,
  estimatedCredits: number
): Promise<Response | null> {
  try {
    await checkAICredits(userId, estimatedCredits);
    return null;
  } catch (error) {
    return new Response(
      JSON.stringify({
        error: error instanceof Error ? error.message : 'Insufficient AI credits',
      }),
      { status: 402, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

interface ConversationMessage {
  role: 'user' | 'model';
  parts: Array<{ text: string }>;
}

/**
 * Build conversation history from messages
 */
export function buildConversationHistory(messages: ChatMessage[]): ConversationMessage[] {
  return messages.map((msg) => ({
    role: msg.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: msg.content }],
  }));
}

/**
 * Build context for mentioned pages
 */
export function buildMentionedPagesContext(mentionedPages?: string[]): string {
  if (!mentionedPages || mentionedPages.length === 0) {
    return '';
  }

  const pagesList = mentionedPages.map((url: string) => `- ${url}`).join('\n');
  return `\n\nIMPORTANT - REFERENCED PAGES:\nThe user has specifically mentioned the following pages. Please retrieve and use information from these exact pages as the primary source for your response:\n${pagesList}\n\nUse the content from these pages to inform your response.\n`;
}

/**
 * Extract citations from grounding metadata
 */
export function extractCitations(groundingMetadata: GroundingMetadata[]): Citation[] {
  const citations: Citation[] = [];

  groundingMetadata.forEach((metadata) => {
    if (metadata.groundingChunks) {
      metadata.groundingChunks.forEach((chunk: GroundingChunk) => {
        // Handle both web search (chunk.web) and datastore retrieval (chunk.retrievedContext)
        if (chunk.web) {
          // Web search result
          const webUri = chunk.web.uri || '';
          const webTitle = chunk.web.title || '';
          let displayUrl = webUri;

          // For Vertex AI redirect URLs, create a clean display URL from the domain
          if (webUri.includes('vertexaisearch.cloud.google.com/grounding-api-redirect')) {
            const domain = chunk.web.domain || webTitle;
            if (domain) {
              displayUrl = domain.startsWith('http') ? domain : `https://${domain}`;
            }
          }

          citations.push({
            index: citations.length + 1,
            uri: webUri,
            displayUrl: displayUrl,
            title: webTitle,
          });
        } else if (chunk.retrievedContext) {
          // Vertex AI Search datastore result
          const uri = chunk.retrievedContext.uri || '';
          const title = chunk.retrievedContext.title || '';
          let displayUrl = uri;

          // Clean up Vertex AI redirect URLs
          if (uri.includes('vertexaisearch.cloud.google.com/grounding-api-redirect')) {
            if (title) {
              const domainMatch = title.match(/([a-z0-9-]+\.[a-z]{2,})/i);
              if (domainMatch) {
                displayUrl = `https://${domainMatch[0]}`;
              }
            }
          }

          // Only add if not a duplicate URI
          if (uri && !citations.some((c) => c.uri === uri)) {
            citations.push({
              index: citations.length + 1,
              uri,
              displayUrl: displayUrl,
              title,
            });
          }
        }
      });
    }
  });

  return citations;
}

/**
 * Insert citation markers into text based on grounding supports
 */
export function insertCitationMarkers(
  text: string,
  groundingMetadata: GroundingMetadata[]
): string {
  const finalMetadata = groundingMetadata.find(
    (m) => m.groundingSupports && m.groundingSupports.length > 0
  );

  if (!finalMetadata || !finalMetadata.groundingSupports) {
    return text;
  }

  // Sort supports by endIndex in descending order (insert from end to start to preserve indices)
  const sortedSupports = [...finalMetadata.groundingSupports].sort(
    (a: GroundingSupport, b: GroundingSupport) =>
      (b.segment?.endIndex || 0) - (a.segment?.endIndex || 0)
  );

  let annotatedText = text;

  for (const support of sortedSupports) {
    if (
      support.segment &&
      support.groundingChunkIndices &&
      support.groundingChunkIndices.length > 0
    ) {
      const chunkIndex = support.groundingChunkIndices[0];

      // Verify we have the actual chunk data for this index
      if (finalMetadata.groundingChunks && finalMetadata.groundingChunks[chunkIndex]) {
        const endIndex = support.segment.endIndex;
        const citationIndex = chunkIndex + 1; // Convert 0-based to 1-based
        const citationMarker = ` [cite: ${citationIndex}]`;

        // Insert citation marker at the end of the grounded segment
        annotatedText =
          annotatedText.slice(0, endIndex) + citationMarker + annotatedText.slice(endIndex);
      }
    }
  }

  return annotatedText;
}

interface StreamChunk {
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
  };
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
    groundingMetadata?: GroundingMetadata;
  }>;
}

interface StreamingResult {
  stream: AsyncIterable<StreamChunk>;
}

/**
 * Create a streaming response handler
 */
export function createStreamHandler(
  result: StreamingResult,
  userId: string,
  onComplete?: (data: {
    totalInputTokens: number;
    totalOutputTokens: number;
    credits: number;
    citations: Citation[];
    fullText: string;
  }) => void,
  continuationStream?: (incompleteText: string) => Promise<StreamingResult>
): ReadableStream {
  const encoder = new TextEncoder();
  const accumulatedGroundingMetadata: GroundingMetadata[] = [];
  let accumulatedText = '';
  let totalInputTokens = 0;
  let totalOutputTokens = 0;

  return new ReadableStream({
    async start(controller) {
      try {
        let chunkCount = 0;
        // #region agent log
        await fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-helpers.ts:stream-start',message:'Stream handler started',data:{userId},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H1'})}).catch(()=>{});
        // #endregion
        // Stream chunks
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

          // Accumulate grounding metadata
          if (groundingMetadata) {
            accumulatedGroundingMetadata.push(groundingMetadata);
          }

          if (text) {
            accumulatedText += text;
            const data = JSON.stringify({ text });
            controller.enqueue(encoder.encode(`data: ${data}\n\n`));
            // #region agent log
            await fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-helpers.ts:chunk-processed',message:'Chunk processed and enqueued',data:{chunkCount,textLength:text.length,accumulatedTextLength:accumulatedText.length,textPreview:text.substring(0,50)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H1'})}).catch(()=>{});
            // #endregion
          } else {
            // #region agent log
            await fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-helpers.ts:chunk-no-text',message:'Chunk received but no text',data:{chunkCount,hasUsageMetadata:!!chunk.usageMetadata,hasGroundingMetadata:!!groundingMetadata},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H1'})}).catch(()=>{});
            // #endregion
          }
        }
        // #region agent log
        await fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-helpers.ts:stream-loop-complete',message:'Stream loop completed',data:{chunkCount,totalChunks:chunkCount,accumulatedTextLength:accumulatedText.length,accumulatedTextPreview:accumulatedText.substring(0,100),totalInputTokens,totalOutputTokens},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H1'})}).catch(()=>{});
        // #endregion

        // Insert citation markers
        let annotatedText = insertCitationMarkers(accumulatedText, accumulatedGroundingMetadata);
        // #region agent log
        await fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-helpers.ts:before-citations',message:'Before inserting citations',data:{accumulatedTextLength:accumulatedText.length,annotatedTextLength:annotatedText.length,hasCitations:annotatedText !== accumulatedText},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H1'})}).catch(()=>{});
        // #endregion

        // Check if text is incomplete (doesn't end with proper punctuation)
        const endsWithPunctuation = annotatedText.match(/[.!?]\s*$/);
        const isIncomplete = !endsWithPunctuation && annotatedText.trim().length > 0;
        // #region agent log
        await fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-helpers.ts:check-incomplete',message:'Checking if text is incomplete',data:{annotatedTextLength:annotatedText.length,endsWithPunctuation:!!endsWithPunctuation,isIncomplete,hasContinuationFunction:!!continuationStream,textEndsWith:annotatedText.substring(Math.max(0,annotatedText.length-20))},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H6'})}).catch(()=>{});
        // #endregion

        // If incomplete and continuation function provided, continue generation
        if (isIncomplete && continuationStream) {
          try {
            // #region agent log
            await fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-helpers.ts:continuation-start',message:'Starting continuation generation',data:{incompleteTextLength:annotatedText.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H6'})}).catch(()=>{});
            // #endregion
            const continuationResult = await continuationStream(annotatedText);
            let continuationText = '';
            
            for await (const chunk of continuationResult.stream) {
              const text = chunk.candidates?.[0]?.content?.parts?.[0]?.text;
              if (text) {
                continuationText += text;
                const data = JSON.stringify({ text });
                controller.enqueue(encoder.encode(`data: ${data}\n\n`));
              }
              
              // Track tokens from continuation
              if (chunk.usageMetadata?.promptTokenCount) {
                totalInputTokens += chunk.usageMetadata.promptTokenCount;
              }
              if (chunk.usageMetadata?.candidatesTokenCount) {
                totalOutputTokens += chunk.usageMetadata.candidatesTokenCount;
              }
            }
            
            if (continuationText) {
              // #region agent log
              const continuationEndsWithPunctuation = continuationText.match(/[.!?]\s*$/);
              await fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-helpers.ts:continuation-text-check',message:'Checking continuation text',data:{continuationTextLength:continuationText.length,continuationEndsWithPunctuation:!!continuationEndsWithPunctuation,continuationEndsWith:continuationText.substring(Math.max(0,continuationText.length-30))},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H6'})}).catch(()=>{});
              // #endregion
              
              // Append continuation, ensuring no duplication
              const lastSentence = annotatedText.trim().split(/[.!?]\s*/).pop() || '';
              const continuationStarts = continuationText.trim().substring(0, Math.min(50, continuationText.length));
              
              // If continuation doesn't start with the last sentence, append it
              if (!continuationStarts.toLowerCase().includes(lastSentence.toLowerCase().substring(0, 20))) {
                annotatedText = annotatedText.trim() + ' ' + continuationText.trim();
              } else {
                // Continuation might have repeated content, just use the original
                annotatedText = annotatedText.trim();
              }
              
              // Ensure it ends with punctuation
              const finalEndsWithPunctuation = annotatedText.match(/[.!?]\s*$/);
              if (!finalEndsWithPunctuation) {
                annotatedText = annotatedText.trim() + '.';
              }
              // #region agent log
              await fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-helpers.ts:continuation-complete',message:'Continuation generation complete',data:{continuationTextLength:continuationText.length,finalTextLength:annotatedText.length,finalEndsWithPunctuation:!!finalEndsWithPunctuation,finalEndsWith:annotatedText.substring(Math.max(0,annotatedText.length-50))},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H6'})}).catch(()=>{});
              // #endregion
            }
          } catch (continuationError) {
            console.error('Error in continuation generation:', continuationError);
            // If continuation fails, at least ensure the text ends properly
            if (!annotatedText.match(/[.!?]\s*$/)) {
              annotatedText = annotatedText.trim() + '.';
            }
            // #region agent log
            await fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-helpers.ts:continuation-error',message:'Continuation generation failed',data:{error:String(continuationError)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H6'})}).catch(()=>{});
            // #endregion
          }
        } else if (isIncomplete) {
          // If incomplete but no continuation function, at least add punctuation
          annotatedText = annotatedText.trim() + '.';
          // #region agent log
          await fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-helpers.ts:incomplete-no-continuation',message:'Text incomplete but no continuation function, adding punctuation',data:{finalTextLength:annotatedText.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H6'})}).catch(()=>{});
          // #endregion
        }

        // Send annotated text if different from original accumulated text
        if (annotatedText !== accumulatedText) {
          const correctionData = JSON.stringify({
            textWithCitations: annotatedText,
            replacePrevious: true,
          });
          controller.enqueue(encoder.encode(`data: ${correctionData}\n\n`));
          // #region agent log
          await fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-helpers.ts:citations-sent',message:'Citations text sent',data:{annotatedTextLength:annotatedText.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H1'})}).catch(()=>{});
          // #endregion
        }

        // Calculate credits
        const credits = calculateCreditsFromTokens(totalInputTokens, totalOutputTokens);

        // Record usage
        await recordAICreditUsage(userId, credits);

        // Extract citations
        const citations = extractCitations(accumulatedGroundingMetadata);

        // Call completion callback if provided
        if (onComplete) {
          onComplete({
            totalInputTokens,
            totalOutputTokens,
            credits,
            citations,
            fullText: annotatedText || accumulatedText,
          });
        }

        // Send final message with token info and citations
        const finalData = JSON.stringify({
          done: true,
          tokens: { input: totalInputTokens, output: totalOutputTokens },
          credits,
          citations: citations.length > 0 ? citations : undefined,
        });

        controller.enqueue(encoder.encode(`data: ${finalData}\n\n`));
        // #region agent log
        await fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-helpers.ts:final-done-sent',message:'Final done message sent',data:{finalTextLength:annotatedText.length||accumulatedText.length,hasCitations:citations.length>0,totalOutputTokens},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H5'})}).catch(()=>{});
        // #endregion
        controller.close();
        // #region agent log
        await fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'ai-chat-helpers.ts:stream-closed',message:'Stream controller closed',data:{finalTextLength:annotatedText.length||accumulatedText.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H1'})}).catch(()=>{});
        // #endregion
      } catch (error) {
        console.error('Error in stream:', error);
        const errorData = JSON.stringify({
          error: error instanceof Error ? error.message : 'Unknown error',
        });
        controller.enqueue(encoder.encode(`data: ${errorData}\n\n`));
        controller.close();
      }
    },
  });
}

