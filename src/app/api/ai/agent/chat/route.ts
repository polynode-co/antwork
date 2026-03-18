import { NextRequest } from 'next/server';
import { verifyAuthAndWorkspace, verifyAICredits } from '@/lib/ai-chat-helpers';
import { calculateCreditsFromTokens } from '@/lib/ai-credits';
import { recordAICreditUsage } from '@/lib/stripe-usage-tracking';
import { getWorkspace } from '@/services/admin-service';

const AGENT_SERVICE_URL = process.env.AGENT_SERVICE_URL || '';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { messages, language, currentEditorContent, activePlatformName, attachments, lastGeneratedImage, planData, sessionId } = body;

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
    const { userId, workspaceId } = authResult.data;

    // Check AI credits (estimate ~2 credits for agent call)
    const creditsError = await verifyAICredits(userId, 2);
    if (creditsError) return creditsError;

    // Fetch workspace to check for active datastore
    const workspace = await getWorkspace(workspaceId);
    const dataStoreId =
      workspace?.searchConfig?.status === 'active'
        ? workspace.searchConfig.dataStoreId
        : undefined;

    if (!AGENT_SERVICE_URL) {
      return new Response(
        JSON.stringify({ error: 'Agent service is not configured' }),
        { status: 503, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return await proxyToAgentService({
      workspaceId,
      userId,
      messages,
      language: language || 'en',
      dataStoreId,
      currentEditorContent,
      activePlatformName,
      attachments,
      lastGeneratedImage,
      planData,
      sessionId,
    });
  } catch (error) {
    console.error('Agent chat route error:', error);
    return new Response(
      JSON.stringify({
        error: error instanceof Error ? error.message : 'Internal server error',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

/**
 * Proxy the request to the Python agent service and pipe SSE back.
 * The Python service outputs the exact same SSE format, but we intercept
 * the `done` event to calculate credits and record usage.
 */
async function proxyToAgentService(payload: {
  workspaceId: string;
  userId: string;
  messages: Array<{ role: string; content: string }>;
  language: string;
  dataStoreId?: string;
  currentEditorContent?: string;
  activePlatformName?: string;
  attachments?: Array<{ base64?: string; url?: string; mimeType: string; name: string }>;
  lastGeneratedImage?: { base64?: string; url?: string; mimeType: string };
  planData?: Array<Record<string, unknown>>;
  sessionId?: string;
}) {
  const { userId, workspaceId } = payload;

  // Fetch an identity token from the metadata server to authenticate
  // as the app SA (which has roles/run.invoker on the agent service)
  let idToken = '';
  try {
    const tokenUrl = `http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=${AGENT_SERVICE_URL}`;
    const tokenRes = await fetch(tokenUrl, {
      headers: { 'Metadata-Flavor': 'Google' },
    });
    if (tokenRes.ok) {
      idToken = await tokenRes.text();
    }
  } catch (e) {
    console.warn('Failed to fetch identity token (expected in local dev):', e);
  }

  const upstream = await fetch(`${AGENT_SERVICE_URL}/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
    },
    body: JSON.stringify(payload),
  });

  if (!upstream.ok) {
    const text = await upstream.text();
    console.error('Agent service error:', upstream.status, text);
    return new Response(
      JSON.stringify({ error: 'Agent service unavailable' }),
      { status: 502, headers: { 'Content-Type': 'application/json' } }
    );
  }

  if (!upstream.body) {
    return new Response(
      JSON.stringify({ error: 'No response body from agent service' }),
      { status: 502, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const reader = upstream.body.getReader();

  const stream = new ReadableStream({
    async start(controller) {
      let buffer = '';

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });

          // Process complete SSE lines
          const lines = buffer.split('\n\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            if (!line.startsWith('data: ')) continue;

            const jsonStr = line.slice(6);
            controller.enqueue(encoder.encode(`data: ${jsonStr}\n\n`));

            // Intercept done event for credit recording
            try {
              const parsed = JSON.parse(jsonStr);
              if (parsed.done) {
                const promptTokens = parsed.tokens?.input || 0;
                const outputTokens = parsed.tokens?.output || 0;
                const credits = calculateCreditsFromTokens(promptTokens, outputTokens);

                // The original done event was already enqueued above —
                // just record credits asynchronously
                recordAICreditUsage(userId, credits, {
                  workspaceId,
                  operation: 'agent-chat',
                  model: 'gemini-2.5-flash',
                  tokenUsage: {
                    promptTokens,
                    outputTokens,
                    totalTokens: promptTokens + outputTokens,
                  },
                }).catch((err) => console.error('Failed to record credits:', err));
              }
            } catch {
              // Not valid JSON, pass through
            }
          }
        }

        // Flush remaining buffer
        if (buffer.startsWith('data: ')) {
          controller.enqueue(encoder.encode(`${buffer}\n\n`));
        }

        controller.close();
      } catch (error) {
        console.error('Proxy stream error:', error);
        const errorData = JSON.stringify({
          error: error instanceof Error ? error.message : 'Stream error',
        });
        controller.enqueue(encoder.encode(`data: ${errorData}\n\n`));
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
  });
}
