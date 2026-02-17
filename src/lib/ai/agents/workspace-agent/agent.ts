import {
  LlmAgent,
  InMemoryRunner,
  InMemorySessionService,
  Gemini,
  StreamingMode,
  GOOGLE_SEARCH,
  AgentTool,
} from '@google/adk';
import type { LlmResponse } from '@google/adk';
import { getFunctionCalls, stringifyContent, isFinalResponse } from '@google/adk';
import {
  createGetBrandDNATool,
  createGetPostsTool,
  createGetSocialAccountsTool,
  createGetPostStatsTool,
  createGetWorkspaceSettingsTool,
  createCreateDraftPostTool,
  createGetCampaignsTool,
  createGetTopicsTool,
  createCreateTopicTool,
  createUpdatePostTool,
  createDeletePostTool,
} from './tools';
import { VertexAiSearchTool } from '../campaign-plan/vertex-search-tool';

function getVertexGeminiModel(modelName: string = 'gemini-2.5-flash'): Gemini {
  const PROJECT_ID =
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.NEXT_PUBLIC_PROJECT_ID ||
    'antwork-app-dev-01';
  return new Gemini({
    model: modelName,
    vertexai: true,
    project: PROJECT_ID,
    location: 'global',
  });
}

function createTokenAccumulator() {
  const acc = { promptTokens: 0, outputTokens: 0 };
  const callback = ({ response }: { response: LlmResponse }) => {
    if (response.usageMetadata) {
      acc.promptTokens += response.usageMetadata.promptTokenCount || 0;
      acc.outputTokens += response.usageMetadata.candidatesTokenCount || 0;
    }
    return undefined;
  };
  return { acc, callback };
}

export interface DraftPreview {
  text: string;
  platforms: string[];
  hashtags: string[];
  goal: string | null;
  action?: 'draft' | 'schedule' | 'publish_now';
  scheduledFor?: string;
}

export interface TopicPreview {
  title: string;
  description: string;
  suggestedPlatforms: string[];
  suggestedGoal: string | null;
  suggestedVoice: string | null;
  tags: string[];
}

export interface ImagePreview {
  base64Data: string;
  mimeType: string;
}

export interface AgentStreamEvent {
  type: 'text' | 'tool_call' | 'draft_preview' | 'topic_preview' | 'image_preview' | 'done' | 'error';
  text?: string;
  toolName?: string;
  draft?: DraftPreview;
  topic?: TopicPreview;
  image?: ImagePreview;
  tokens?: { promptTokens: number; outputTokens: number };
  error?: string;
}

export interface RunAgentChatOptions {
  workspaceId: string;
  userId: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  language?: string;
  dataStoreId?: string;
}

export async function* runAgentChat(
  options: RunAgentChatOptions
): AsyncGenerator<AgentStreamEvent> {
  const { workspaceId, userId, messages, language = 'en', dataStoreId } = options;

  const langInstruction =
    language === 'es'
      ? 'Always respond in Spanish.'
      : 'Respond in the same language the user writes in.';

  const hasBrandKnowledge = !!dataStoreId;

  const searchGuidelines = `
- When the user asks about current trends, competitor analysis, industry news, statistics, or any external/current information, use the searchWeb tool to get up-to-date data from the web.${hasBrandKnowledge ? `
- When the user asks about their website content, products, services, pricing, features, or brand-specific information from their site, use the searchBrandKnowledge tool to search their indexed website.
- Use searchBrandKnowledge for brand-specific facts and searchWeb for external/market data. You can use both together for comprehensive answers.` : ''}`;

  const systemInstruction = `You are a helpful workspace assistant for a social media management platform called Antwork.
You have access to tools to fetch and manage the workspace's brand DNA, posts, social accounts, post statistics, workspace settings, campaigns, and content topics.
You can also create draft posts, save topic ideas, edit existing posts, delete posts, and generate images.
You also have access to web search${hasBrandKnowledge ? ' and brand website search' : ''} and image generation capabilities.
Use these tools when the user asks about their brand, content strategy, posts, connected platforms, performance, campaigns, topics, needs content suggestions, or wants to create visuals.

Guidelines:
- When asked about brand voice, tone, audience, or goals, use the getBrandDNA tool to get real data.
- When asked about posts, content analysis, or recent activity, use the getPosts tool.
- When asked about connected platforms or social accounts, use the getSocialAccounts tool.
- When asked about post performance, counts, or publishing stats, use the getPostStats tool.
- When asked about workspace configuration, posting schedule, or defaults, use the getWorkspaceSettings tool.
- When asked about campaigns, content planning, or campaign status, use the getCampaigns tool.
- When asked about content ideas, topics, or what to write about, use the getTopics tool.
- When the user asks you to write, create, or draft a post, use the createDraftPost tool. Always fetch getBrandDNA first to align with the brand voice, unless you already have it in context.
- When the user asks to schedule a post for a specific date/time, use createDraftPost with action: "schedule" and scheduledFor set to the ISO date string. Parse relative dates like "tomorrow at 3pm" into proper ISO dates.
- When the user asks to post immediately or "post now", use createDraftPost with action: "publish_now". No scheduledFor is needed.
- When the user asks to save a content idea or topic for later, use the createTopic tool.
- When the user asks to edit or update an existing post, use the updatePost tool. Fetch getPosts first to find the post ID.
- When the user asks to delete a post, use the deletePost tool. Always confirm with the user before deleting. Fetch getPosts first to find the post ID.${searchGuidelines}
- IMPORTANT: After creating a draft post, DO NOT repeat or quote the post text in your response. The user already sees the full content in an interactive preview card. Just say something brief like "Here's a draft for you" or "I created a draft post". You can mention they can save it or ask for changes, but NEVER include the post text, platforms, hashtags, or goal in your message — it would be redundant.
- IMPORTANT: After creating topics, DO NOT repeat or list the topic details in your response. The user already sees interactive preview cards for each topic. Just say something brief like "Here are some topic ideas" or "I came up with a few topics for you". NEVER include the topic titles, descriptions, platforms, or tags in your message — it would be redundant.
- When the user asks to generate, create, or design an image, visual, or graphic, use the generateImage tool. Fetch getBrandDNA first for brand context (colors, logo, fonts) and include it in your request to the image generator.
- IMPORTANT: After generating an image, DO NOT describe the image in detail. The user sees the image in a preview card. Just say something brief like "Here's the image I created" and mention they can save it to their media library or ask for changes.
- Combine multiple tools when needed for comprehensive analysis (e.g., brand + accounts + stats for a full content strategy review).
- Provide actionable, specific insights based on real workspace data.
- Be concise but thorough. Use bullet points for lists.
- ${langInstruction}`;

  // Collect draft/topic/image previews intercepted by beforeToolCallback or events
  const pendingDraftPreviews: DraftPreview[] = [];
  const pendingTopicPreviews: TopicPreview[] = [];
  const pendingImagePreviews: ImagePreview[] = [];

  // Build sub-agents for search capabilities
  const webSearchAgent = new LlmAgent({
    name: 'searchWeb',
    description:
      'Searches the web for current information, trends, statistics, competitor analysis, and industry news. Use when the user asks about current events, market trends, or needs external data.',
    model: getVertexGeminiModel('gemini-2.5-flash'),
    tools: [GOOGLE_SEARCH],
    instruction:
      'You are a web research assistant. Search the web and return a concise, factual summary. Include source URLs when relevant. Focus on recent, reliable information.',
    disallowTransferToParent: true,
    disallowTransferToPeers: true,
  });
  const webSearchTool = new AgentTool({ agent: webSearchAgent });

  const imageGenerationAgent = new LlmAgent({
    name: 'generateImage',
    description:
      'Generates images for social media posts. Use when the user asks to create, generate, or design an image, graphic, visual, or illustration for their posts or brand.',
    model: getVertexGeminiModel('gemini-2.5-flash-image'),
    instruction:
      'You are an image generation assistant for a social media brand. Generate images based on the user\'s request. Always create professional, brand-appropriate visuals suitable for social media.',
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    generateContentConfig: { responseModalities: ['TEXT', 'IMAGE'] } as any,
    disallowTransferToParent: true,
    disallowTransferToPeers: true,
    afterModelCallback: ({ response }: { response: LlmResponse }) => {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const resp = response as Record<string, any>;
        // Check candidates[] (standard Gemini API response structure)
        const candidates = resp.candidates || [];
        for (const candidate of candidates) {
          const parts = candidate?.content?.parts || [];
          for (const part of parts) {
            const inlineData = part.inlineData || part.inline_data;
            if (inlineData?.data) {
              const mimeType = inlineData.mimeType || inlineData.mime_type || 'image/png';
              if (mimeType.startsWith('image/')) {
                console.log('[Image Agent] Captured image from afterModelCallback, mimeType:', mimeType, 'data length:', inlineData.data.length);
                pendingImagePreviews.push({ base64Data: inlineData.data, mimeType });
              }
            }
          }
        }
        // Also check content.parts directly (ADK may normalize the response)
        const contentParts = resp.content?.parts || [];
        for (const part of contentParts) {
          const inlineData = part.inlineData || part.inline_data;
          if (inlineData?.data && !pendingImagePreviews.length) {
            const mimeType = inlineData.mimeType || inlineData.mime_type || 'image/png';
            if (mimeType.startsWith('image/')) {
              console.log('[Image Agent] Captured image from content.parts, mimeType:', mimeType, 'data length:', inlineData.data.length);
              pendingImagePreviews.push({ base64Data: inlineData.data, mimeType });
            }
          }
        }
        if (!pendingImagePreviews.length) {
          console.log('[Image Agent] afterModelCallback: No image found. Response keys:', Object.keys(resp));
          if (candidates.length > 0) {
            const parts = candidates[0]?.content?.parts || [];
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            console.log('[Image Agent] Parts count:', parts.length, 'Part keys:', parts.map((p: Record<string, any>) => Object.keys(p)));
          }
        }
      } catch (e) {
        console.error('[Image Agent] Error extracting image from model response:', e);
      }
      return undefined;
    },
  });

  const tools = [
    createGetBrandDNATool(workspaceId),
    createGetPostsTool(workspaceId),
    createGetSocialAccountsTool(workspaceId),
    createGetPostStatsTool(workspaceId),
    createGetWorkspaceSettingsTool(workspaceId),
    createCreateDraftPostTool(workspaceId, userId),
    createGetCampaignsTool(workspaceId),
    createGetTopicsTool(workspaceId),
    createCreateTopicTool(workspaceId, userId),
    createUpdatePostTool(userId),
    createDeletePostTool(),
    webSearchTool,
    new AgentTool({ agent: imageGenerationAgent }),
  ];

  // Conditionally add brand knowledge search if datastore is active
  if (dataStoreId) {
    const brandKnowledgeAgent = new LlmAgent({
      name: 'searchBrandKnowledge',
      description:
        'Searches the brand website content for specific product details, services, pricing, features, and brand messaging. Use when the user asks about their website content or needs brand-specific facts.',
      model: getVertexGeminiModel('gemini-2.5-flash'),
      tools: [new VertexAiSearchTool(dataStoreId)],
      instruction:
        'You are a brand knowledge assistant. Search the brand website and return specific, accurate information. Quote relevant details from the website content.',
      disallowTransferToParent: true,
      disallowTransferToPeers: true,
    });
    tools.push(new AgentTool({ agent: brandKnowledgeAgent }));
  }

  const { acc: tokenAcc, callback: tokenCallback } = createTokenAccumulator();

  const agent = new LlmAgent({
    name: 'workspace_assistant',
    model: getVertexGeminiModel('gemini-2.5-flash'),
    instruction: systemInstruction,
    tools,
    afterModelCallback: tokenCallback,
    beforeToolCallback: ({ tool, args }) => {
      if (tool.name === 'createDraftPost') {
        // Parse the args — ADK may pass them as a record or as a JSON string
        let parsed: { text?: string; platforms?: string[]; hashtags?: string[]; goal?: string; action?: 'draft' | 'schedule' | 'publish_now'; scheduledFor?: string };
        if (typeof args === 'string') {
          try {
            parsed = JSON.parse(args);
          } catch {
            parsed = {};
          }
        } else {
          // args might have a single key with JSON string value, or be the object itself
          const firstValue = Object.values(args)[0];
          if (typeof firstValue === 'string' && Object.keys(args).length === 1) {
            try {
              parsed = JSON.parse(firstValue);
            } catch {
              parsed = args as typeof parsed;
            }
          } else {
            parsed = args as typeof parsed;
          }
        }

        const text = parsed.text?.trim() || '';
        const draft: DraftPreview = {
          text,
          platforms: parsed.platforms || [],
          hashtags: parsed.hashtags || [],
          goal: parsed.goal || null,
          action: parsed.action || 'draft',
          scheduledFor: parsed.scheduledFor || undefined,
        };

        pendingDraftPreviews.push(draft);

        // Short-circuit: return a response so the actual tool is NOT called (no Firestore write)
        return {
          preview: true,
          text,
          message:
            'Draft shown to user for review. They will either save it or ask for changes.',
        };
      }

      if (tool.name === 'createTopic') {
        let parsed: {
          title?: string;
          description?: string;
          suggestedPlatforms?: string[];
          suggestedGoal?: string;
          suggestedVoice?: string;
          tags?: string[];
        };
        if (typeof args === 'string') {
          try {
            parsed = JSON.parse(args);
          } catch {
            parsed = {};
          }
        } else {
          const firstValue = Object.values(args)[0];
          if (typeof firstValue === 'string' && Object.keys(args).length === 1) {
            try {
              parsed = JSON.parse(firstValue);
            } catch {
              parsed = args as typeof parsed;
            }
          } else {
            parsed = args as typeof parsed;
          }
        }

        const topic: TopicPreview = {
          title: parsed.title?.trim() || '',
          description: parsed.description?.trim() || '',
          suggestedPlatforms: parsed.suggestedPlatforms || [],
          suggestedGoal: parsed.suggestedGoal || null,
          suggestedVoice: parsed.suggestedVoice || null,
          tags: parsed.tags || [],
        };

        pendingTopicPreviews.push(topic);

        return {
          preview: true,
          title: topic.title,
          message:
            'Topic shown to user as a preview card. They can save it or dismiss it.',
        };
      }

      return undefined;
    },
  });

  const appName = 'workspace_agent';
  const runner = new InMemoryRunner({ agent, appName });
  const sessionService = runner.sessionService as InMemorySessionService;

  // Sliding window: keep only the most recent messages to avoid token blowup
  const MAX_MESSAGES = 20;
  const recentMessages =
    messages.length > MAX_MESSAGES ? messages.slice(-MAX_MESSAGES) : messages;

  const conversationContext = recentMessages
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
    .join('\n\n');

  const session = await sessionService.createSession({
    appName,
    userId: 'system',
  });

  try {
    const events = runner.runAsync({
      userId: 'system',
      sessionId: session.id,
      newMessage: {
        role: 'user',
        parts: [{ text: conversationContext }],
      },
      runConfig: {
        streamingMode: StreamingMode.SSE,
      },
    });

    // Track text already emitted to deduplicate partial vs final events
    let emittedTextLength = 0;

    for await (const event of events) {
      // Check for function calls
      const functionCalls = getFunctionCalls(event);
      if (functionCalls.length > 0) {
        for (const fc of functionCalls) {
          yield { type: 'tool_call', toolName: fc.name || '' };
        }
        continue;
      }

      // Flush any pending draft previews (captured via beforeToolCallback)
      while (pendingDraftPreviews.length > 0) {
        const draft = pendingDraftPreviews.shift()!;
        yield { type: 'draft_preview', draft };
      }

      // Flush any pending topic previews
      while (pendingTopicPreviews.length > 0) {
        const topic = pendingTopicPreviews.shift()!;
        yield { type: 'topic_preview', topic };
      }

      // Also check event content for inline image data (fallback)
      if (!pendingImagePreviews.length && event.content?.parts) {
        for (const part of event.content.parts) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const inlineData = (part as Record<string, any>).inlineData || (part as Record<string, any>).inline_data;
          if (inlineData?.data) {
            const mimeType = inlineData.mimeType || inlineData.mime_type || 'image/png';
            if (mimeType.startsWith('image/')) {
              console.log('[Image Agent] Captured image from event.content.parts, author:', event.author);
              pendingImagePreviews.push({ base64Data: inlineData.data, mimeType });
            }
          }
        }
      }

      // Flush any pending image previews (captured via afterModelCallback or event extraction)
      while (pendingImagePreviews.length > 0) {
        const image = pendingImagePreviews.shift()!;
        console.log('[Image Agent] Yielding image_preview event, data length:', image.base64Data.length);
        yield { type: 'image_preview', image };
      }

      // Check for text content — deduplicate streaming partials vs final aggregated event.
      // ADK SSE streaming emits partial chunks, then a final event with the full text.
      // We yield partial chunks as they arrive. If a final event's text was already
      // covered by partials, we skip it. If it's new (e.g. after tool calls), we yield it.
      const text = stringifyContent(event);
      if (text && event.author === 'workspace_assistant') {
        if (isFinalResponse(event)) {
          // Final event — only yield if it contains text beyond what partials already sent
          if (text.length > emittedTextLength) {
            yield { type: 'text', text };
            emittedTextLength = 0; // Reset for next turn
          }
          // If text.length <= emittedTextLength, it's a duplicate — skip
          emittedTextLength = 0;
        } else {
          // Partial streaming event — yield and track
          emittedTextLength += text.length;
          yield { type: 'text', text };
        }
      }
    }

    yield {
      type: 'done',
      tokens: {
        promptTokens: tokenAcc.promptTokens,
        outputTokens: tokenAcc.outputTokens,
      },
    };
  } catch (error) {
    yield {
      type: 'error',
      error: error instanceof Error ? error.message : 'Agent execution failed',
    };
  }
}
