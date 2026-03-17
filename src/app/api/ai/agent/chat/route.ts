import { NextRequest } from 'next/server';
import { verifyAuthAndWorkspace, verifyAICredits } from '@/lib/ai-chat-helpers';
import { calculateCreditsFromTokens } from '@/lib/ai-credits';
import { recordAICreditUsage } from '@/lib/stripe-usage-tracking';
import { getWorkspace } from '@/services/admin-service';

const AGENT_SERVICE_URL = process.env.AGENT_SERVICE_URL || '';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { messages, language, currentEditorContent, activePlatformName, attachments, lastGeneratedImage } = body;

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

    // Proxy to the Python agent service
    if (AGENT_SERVICE_URL) {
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
      });
    }

    // Fallback: run in-process TS agent (to be removed after full migration)
    return await runInProcessAgent({
      workspaceId,
      userId,
      messages,
      language: language || 'en',
      dataStoreId,
      currentEditorContent,
      activePlatformName,
      attachments,
      lastGeneratedImage,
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

/**
 * Fallback: run the TS agent in-process (original behavior).
 * This will be removed once the Python service is fully validated.
 */
async function runInProcessAgent(options: {
  workspaceId: string;
  userId: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  language: string;
  dataStoreId?: string;
  currentEditorContent?: string;
  activePlatformName?: string;
  attachments?: Array<{ base64?: string; url?: string; mimeType: string; name: string }>;
  lastGeneratedImage?: { base64?: string; url?: string; mimeType: string };
}) {
  const { runAgentChat } = await import('@/lib/ai/agents/workspace-agent/agent');
  const { initializeAdmin, admin } = await import('@/lib/firebase-admin');
  const { workspaceId, userId } = options;

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      try {
        const events = runAgentChat(options);

        let totalPromptTokens = 0;
        let totalOutputTokens = 0;

        for await (const event of events) {
          switch (event.type) {
            case 'text': {
              const data = JSON.stringify({ text: event.text });
              controller.enqueue(encoder.encode(`data: ${data}\n\n`));
              break;
            }
            case 'tool_call': {
              const data = JSON.stringify({
                toolCall: true,
                toolName: event.toolName,
              });
              controller.enqueue(encoder.encode(`data: ${data}\n\n`));
              break;
            }
            case 'draft_preview': {
              const data = JSON.stringify({
                draftPreview: true,
                draft: event.draft,
              });
              controller.enqueue(encoder.encode(`data: ${data}\n\n`));
              break;
            }
            case 'plan_preview': {
              const data = JSON.stringify({
                planPreview: true,
                plan: event.plan,
              });
              controller.enqueue(encoder.encode(`data: ${data}\n\n`));
              break;
            }
            case 'image_preview': {
              try {
                const imageData = event.image!;
                const ext = imageData.mimeType.split('/')[1] || 'png';
                const fileName = `ai-generated-${Date.now()}.${ext}`;
                const storagePath = `workspaces/${workspaceId}/media/${fileName}`;

                initializeAdmin();
                const bucket = admin.storage().bucket();
                const file = bucket.file(storagePath);
                const buffer = Buffer.from(imageData.base64Data, 'base64');

                await file.save(buffer, {
                  metadata: { contentType: imageData.mimeType },
                });

                const encodedPath = encodeURIComponent(storagePath);
                const publicUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodedPath}?alt=media`;

                const data = JSON.stringify({
                  imagePreview: true,
                  image: {
                    url: publicUrl,
                    mimeType: imageData.mimeType,
                  },
                });
                controller.enqueue(encoder.encode(`data: ${data}\n\n`));
              } catch (uploadError) {
                console.error('[SSE] Failed to upload image:', uploadError);
                const errorData = JSON.stringify({
                  error: 'Failed to process generated image. Please try again.',
                });
                controller.enqueue(encoder.encode(`data: ${errorData}\n\n`));
              }
              break;
            }
            case 'done': {
              totalPromptTokens = event.tokens?.promptTokens || 0;
              totalOutputTokens = event.tokens?.outputTokens || 0;
              const credits = calculateCreditsFromTokens(
                totalPromptTokens,
                totalOutputTokens
              );

              const finalData = JSON.stringify({
                done: true,
                tokens: {
                  input: totalPromptTokens,
                  output: totalOutputTokens,
                },
                credits,
              });
              controller.enqueue(encoder.encode(`data: ${finalData}\n\n`));
              controller.close();

              await recordAICreditUsage(userId, credits, {
                workspaceId,
                operation: 'agent-chat',
                model: 'gemini-2.5-flash',
                tokenUsage: {
                  promptTokens: totalPromptTokens,
                  outputTokens: totalOutputTokens,
                  totalTokens: totalPromptTokens + totalOutputTokens,
                },
              });
              break;
            }
            case 'error': {
              const errorData = JSON.stringify({ error: event.error });
              controller.enqueue(
                encoder.encode(`data: ${errorData}\n\n`)
              );
              controller.close();
              break;
            }
          }
        }
      } catch (error) {
        console.error('Agent chat error:', error);
        const errorData = JSON.stringify({
          error:
            error instanceof Error
              ? error.message
              : 'Unknown error occurred',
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
