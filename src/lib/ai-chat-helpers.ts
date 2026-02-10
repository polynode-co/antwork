import { NextRequest } from 'next/server';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { calculateCreditsFromTokens } from '@/lib/ai-credits';
import { checkAICredits } from '@/lib/quota-helpers';
import { recordAICreditUsage, AICreditUsageMetadata } from '@/lib/stripe-usage-tracking';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  mentionedPages?: string[];
  status?: 'accepted' | 'discarded' | null;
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

  if (searchConfig?.dataStoreId && searchConfig.status === 'active') {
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


interface StreamChunk {
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
  };
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
    finishReason?: string;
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
    fullText: string;
  }) => void,
  metadata?: AICreditUsageMetadata
): ReadableStream {
  const encoder = new TextEncoder();
  let accumulatedText = '';
  let totalInputTokens = 0;
  let totalOutputTokens = 0;

  return new ReadableStream({
    async start(controller) {
      try {
        // Stream chunks
        for await (const chunk of result.stream) {
          // Track tokens
          if (chunk.usageMetadata?.promptTokenCount) {
            totalInputTokens = chunk.usageMetadata.promptTokenCount;
          }
          if (chunk.usageMetadata?.candidatesTokenCount) {
            totalOutputTokens = chunk.usageMetadata.candidatesTokenCount;
          }

          // Extract text from all parts to handle thinking responses
          const parts = chunk.candidates?.[0]?.content?.parts;
          if (parts) {
            for (const part of parts) {
              // Skip thinking parts - only accumulate actual response text
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              if ((part as any).thought) continue;
              const text = part.text;
              if (text) {
                accumulatedText += text;
                const data = JSON.stringify({ text });
                controller.enqueue(encoder.encode(`data: ${data}\n\n`));
              }
            }
          }
        }

        // Strip markdown emphasis characters that the model may have included despite instructions
        // Remove *bold*, _italic_, **bold**, __underline__ markers while keeping the text inside
        let finalText = accumulatedText
          .replace(/\*{1,2}([^*]+)\*{1,2}/g, '$1')
          .replace(/_{1,2}([^_]+)_{1,2}/g, '$1');

        // Check if text is incomplete (doesn't end with proper punctuation)
        const endsWithPunctuation = finalText.match(/[.!?]\s*$/);
        if (!endsWithPunctuation && finalText.trim().length > 0) {
          finalText = finalText.trim() + '.';
        }

        // Send corrected text if it differs from what was streamed
        if (finalText !== accumulatedText) {
          const correctionData = JSON.stringify({
            correctedText: finalText,
            replacePrevious: true,
          });
          controller.enqueue(encoder.encode(`data: ${correctionData}\n\n`));
        }

        // Calculate credits
        const credits = calculateCreditsFromTokens(totalInputTokens, totalOutputTokens);

        // Call completion callback if provided
        if (onComplete) {
          onComplete({
            totalInputTokens,
            totalOutputTokens,
            credits,
            fullText: finalText,
          });
        }

        // Send final message with token info and final text
        const finalData = JSON.stringify({
          done: true,
          tokens: { input: totalInputTokens, output: totalOutputTokens },
          credits,
          finalText,
        });

        controller.enqueue(encoder.encode(`data: ${finalData}\n\n`));
        controller.close();

        // Record credits ONLY after successfully sending all stream data and closing the stream
        await recordAICreditUsage(userId, credits, {
          ...metadata,
          tokenUsage: {
            promptTokens: totalInputTokens,
            outputTokens: totalOutputTokens,
            totalTokens: totalInputTokens + totalOutputTokens,
          },
        });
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

