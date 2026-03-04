import { NextRequest } from 'next/server';
import { verifyAuthAndWorkspace, verifyAICredits } from '@/lib/ai-chat-helpers';
import { calculateCreditsFromTokens } from '@/lib/ai-credits';
import { recordAICreditUsage } from '@/lib/stripe-usage-tracking';
import { runAgentChat } from '@/lib/ai/agents/workspace-agent/agent';
import { getWorkspace } from '@/services/admin-service';
import { admin, initializeAdmin } from '@/lib/firebase-admin';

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

    // Create SSE stream
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        try {
          const events = runAgentChat({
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
                  // Upload image to Firebase Storage server-side to avoid sending large base64 over SSE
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

                  // Use Firebase Storage download URL (works with security rules, no signing needed)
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

                // Record credit usage after stream closes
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
