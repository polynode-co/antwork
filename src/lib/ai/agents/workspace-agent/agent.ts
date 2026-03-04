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
  createUpdatePostTool,
  createDeletePostTool,
  createCreateContentPlanTool,
  createExecuteContentPlanTool,
  createGetVoiceProfilesTool,
  executeContentPlanDirect,
} from './tools';
import { VertexAiSearchTool } from './vertex-search-tool';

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

export interface ImagePreview {
  base64Data: string;
  mimeType: string;
}

export interface ContentPlanPost {
  date: string;
  time: string;
  topic: string;
  postFocus: string;
  goal: string;
  voice: string;
  platforms: string[];
}

export interface ContentPlan {
  days: number;
  startDate: string;
  theme?: string;
  platforms: string[];
  plan: ContentPlanPost[];
}

export interface AgentStreamEvent {
  type: 'text' | 'tool_call' | 'draft_preview' | 'image_preview' | 'plan_preview' | 'done' | 'error';
  text?: string;
  toolName?: string;
  draft?: DraftPreview;
  image?: ImagePreview;
  plan?: ContentPlan;
  tokens?: { promptTokens: number; outputTokens: number };
  error?: string;
}

export interface RunAgentChatOptions {
  workspaceId: string;
  userId: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  language?: string;
  dataStoreId?: string;
  currentEditorContent?: string;
  activePlatformName?: string;
  attachments?: Array<{ base64?: string; url?: string; mimeType: string; name: string }>;
  lastGeneratedImage?: { base64?: string; url?: string; mimeType: string };
}

export async function* runAgentChat(
  options: RunAgentChatOptions
): AsyncGenerator<AgentStreamEvent> {
  const { workspaceId, userId, messages, language = 'en', dataStoreId, currentEditorContent, activePlatformName, attachments, lastGeneratedImage } = options;

  // Resolve last generated image to base64 for iterative refinement
  let referenceImageData: { base64: string; mimeType: string } | null = null;
  if (lastGeneratedImage) {
    if (lastGeneratedImage.base64) {
      referenceImageData = { base64: lastGeneratedImage.base64, mimeType: lastGeneratedImage.mimeType };
    } else if (lastGeneratedImage.url) {
      try {
        const resp = await fetch(lastGeneratedImage.url);
        if (resp.ok) {
          const buffer = await resp.arrayBuffer();
          referenceImageData = {
            base64: Buffer.from(buffer).toString('base64'),
            mimeType: resp.headers.get('content-type') || lastGeneratedImage.mimeType,
          };
        }
      } catch (e) {
        console.error('[Agent] Failed to fetch last generated image:', e);
      }
    }
  }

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
You have access to tools to fetch and manage the workspace's brand DNA, posts, social accounts, post statistics, and workspace settings.
You can also create draft posts, edit existing posts, delete posts, and generate images.
You also have access to web search${hasBrandKnowledge ? ' and brand website search' : ''} and image generation capabilities.
Use these tools when the user asks about their brand, content strategy, posts, connected platforms, performance, needs content suggestions, or wants to create visuals.

Guidelines:
- When asked about brand voice, tone, audience, or goals, use the getBrandDNA tool to get real data. If the brand DNA is empty or minimal (social-first workspace without a website), rely on voice profiles instead.
- When asked about posts, content analysis, or recent activity, use the getPosts tool.
- When asked about connected platforms or social accounts, use the getSocialAccounts tool.
- When asked about post performance, counts, or publishing stats, use the getPostStats tool.
- When asked about workspace configuration, posting schedule, or defaults, use the getWorkspaceSettings tool.
- When the user asks you to write, create, or draft a post, use the createDraftPost tool. Always fetch getBrandDNA and getVoiceProfiles first, unless you already have them in context. These serve distinct roles:
  - getBrandDNA provides BRAND STRATEGY: target audience, main goals, key messages — defines WHAT to communicate.
  - getVoiceProfiles provides VOICE & STYLE from actual posts: tone, writing style, mannerisms, content themes — defines HOW to write.
  When voice profiles exist for the target platform, they take precedence over brand DNA tone/themes. Use the voice profile to match the user's authentic writing patterns. Brand DNA tone and content themes are only used as fallback when no voice profile exists for that platform.
- CRITICAL: When the user gives a vague or open-ended request like "write a post", "create a LinkedIn post", or "draft something", DO NOT ask them what the post should be about. Instead, be proactive: fetch getBrandDNA, getPosts (to see recent content and avoid repetition), and getSocialAccounts, then use that context to create a relevant, on-brand post. Pick a compelling topic based on their brand goals, target audience, recent content gaps, or industry trends. The user expects you to be a smart assistant that takes initiative, not one that asks questions back. You can always offer to iterate after showing the draft.
- When creating posts proactively, vary the content type (educational tips, behind-the-scenes, thought leadership, engagement questions, case studies, announcements) and ensure it aligns with the brand's main goals and tone of voice.
- When the user asks to schedule a post for a specific date/time, use createDraftPost with action: "schedule" and scheduledFor set to the ISO date string. Parse relative dates like "tomorrow at 3pm" into proper ISO dates.
- When the user asks to post immediately or "post now", use createDraftPost with action: "publish_now". No scheduledFor is needed.
- When the user asks to edit or update an existing post, use the updatePost tool. Fetch getPosts first to find the post ID.
- When the user asks to delete a post, use the deletePost tool. Always confirm with the user before deleting. Fetch getPosts first to find the post ID.${searchGuidelines}
- CRITICAL: When the user asks to refine, improve, rewrite, shorten, lengthen, change the tone, or otherwise modify a previously created draft, you MUST use the createDraftPost tool with the revised text. Do NOT output the revised text as plain text in your response. Always use the tool so the user sees an interactive preview card they can save/schedule/edit.
- IMPORTANT: After creating a draft post (including revisions), DO NOT repeat or quote the post text in your response. The user already sees the full content in an interactive preview card. Just say something brief like "Here's a revised draft" or "I've updated the post". You can mention what you changed, but NEVER include the full post text in your message — it would be redundant.
- When the user asks to generate, create, or design an image, visual, or graphic, use the generateImage tool. Fetch getBrandDNA first for brand context (colors, logo, fonts) and include it in your request to the image generator.
- When the user asks to modify, update, or iterate on a previously generated image (e.g. "add X to it", "make it more Y", "change the background"), use the generateImage tool. The previous image is automatically provided as a reference — just describe the desired changes clearly in your request to the image generator. Be specific about what to keep and what to change.
- IMPORTANT: After generating an image, DO NOT describe the image in detail. The user sees the image in a preview card. Just say something brief like "Here's the image I created" and mention they can save it to their media library or ask for changes.
- When the user asks to plan content for multiple days, create a content calendar, or plan a week of posts, use the planContent tool. It will automatically fetch brand data, workspace settings, and recent posts, then generate a strategic plan. The user will see an interactive preview card to review and approve.
- After the plan is shown, WAIT for user approval. Do NOT call executeContentPlan until they explicitly approve.
- CRITICAL PLAN EXECUTION STEPS: When the user approves a content plan, you MUST follow these steps IN ORDER:
  1. Call getBrandDNA and getVoiceProfiles to get brand context (if not already in context).
  2. Write the full post text for EACH plan item yourself — creative, on-brand, platform-appropriate content.
  3. Call executeContentPlan ONCE with the complete plan array where EVERY item includes a "text" field containing the post you wrote. Items without "text" will be rejected.
  4. After executeContentPlan returns, ALWAYS write a text summary confirming what was created — list each post with its date, topic, and platform. NEVER end your turn silently after a tool call.
- If the user wants modifications to the plan, use the planContent tool again with the updated request.
- Combine multiple tools when needed for comprehensive analysis (e.g., brand + accounts + stats for a full content strategy review).
- Provide actionable, specific insights based on real workspace data.
- Be concise but thorough.
- CRITICAL: NEVER use markdown formatting in post text created via createDraftPost. No asterisks (*), no bold (**), no headers (#), no bullet points (* or -). Social media platforms display raw text — markdown symbols will appear literally. Use plain text only. For lists, use line breaks and emojis or numbers instead.
- ${langInstruction}${currentEditorContent ? `

COMPOSE EDITOR CONTEXT:
The user is currently in the compose editor${activePlatformName ? ` editing the **${activePlatformName.charAt(0).toUpperCase() + activePlatformName.slice(1)}** platform-specific version` : ''} with the following post content:
---
${currentEditorContent}
---${activePlatformName ? `
The user has platform optimization enabled and is viewing/editing the ${activePlatformName} version of their post. When they ask to edit, refine, or improve the post, your changes should be tailored specifically for ${activePlatformName} (respecting its character limits, conventions, and best practices).` : ''}
When the user asks you to refine, improve, edit, shorten, lengthen, rewrite, or modify their current post, use the createDraftPost tool with the improved text. The user will be able to apply the result to their editor.
When creating a brand new post (not editing the current one), also use createDraftPost as normal.` : ''}`;

  // Collect draft/topic/image/plan previews intercepted by beforeToolCallback or events
  const pendingDraftPreviews: DraftPreview[] = [];
  const pendingImagePreviews: ImagePreview[] = [];
  const pendingPlanPreviews: ContentPlan[] = [];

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

  // Content planner sub-agent — uses a more capable model for strategic planning
  const contentPlannerAgent = new LlmAgent({
    name: 'planContent',
    description:
      'Creates a strategic multi-day content plan for social media. Use when the user asks to plan content for multiple days, create a content calendar, plan a week/month of posts, or build a posting schedule. Returns an interactive plan preview that the user can review, modify, and approve.',
    model: getVertexGeminiModel('gemini-2.5-flash'),
    tools: [
      createGetBrandDNATool(workspaceId),
      createGetWorkspaceSettingsTool(workspaceId),
      createGetSocialAccountsTool(workspaceId),
      createGetPostsTool(workspaceId),
      createGetVoiceProfilesTool(workspaceId),
      createCreateContentPlanTool(workspaceId),
    ],
    instruction: `You are a content planning specialist for a social media management platform. Your job is to create strategic, well-structured content plans.

When asked to plan content:
1. ALWAYS call getBrandDNA, getWorkspaceSettings, getSocialAccounts, getPosts, and getVoiceProfiles first.
2. Use two distinct data layers:
   - BRAND STRATEGY (from getBrandDNA): target audience, main goals, key messages — drives WHAT topics and themes to cover. Note: social-first workspaces may have empty or minimal brand DNA — this is normal, not an error.
   - VOICE & STYLE (from getVoiceProfiles): tone, content themes, writing patterns per platform — drives HOW posts should sound. When voice profiles exist, their content themes take precedence over brand DNA themes for topic selection on that platform. For social-first workspaces, voice profiles may be the primary data source — use them for both WHAT and HOW.
3. Analyze recent posts to avoid topic repetition and identify content gaps.
4. Generate a plan that:
   - Covers the requested number of days (default: 7 days from today)
   - Uses the workspace's preferred posting times from getWorkspaceSettings
   - Only includes platforms that have connected social accounts
   - Varies content types: educational tips, behind-the-scenes, thought leadership, engagement questions, case studies, promotions, announcements
   - Aligns topics with the brand's main goals and target audience
   - For platforms with voice profiles, prefer topics from the voice profile's contentThemes (what the user actually posts about) over generic brand themes
   - Sets appropriate goals (Educate, Engage, Promote, Entertain, Inspire) per post
   - Includes specific, actionable postFocus descriptions (not generic)
5. Call createContentPlan with the complete plan data.

Today's date is ${new Date().toISOString().split('T')[0]}.
Be strategic and creative. Each post should serve a clear purpose in the overall content strategy.`,
    beforeToolCallback: ({ tool, args }) => {
      if (tool.name === 'createContentPlan') {
        let parsed: {
          days?: number;
          startDate?: string;
          theme?: string;
          platforms?: string[];
          plan?: ContentPlanPost[];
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

        const contentPlan: ContentPlan = {
          days: parsed.days || 7,
          startDate: parsed.startDate || new Date().toISOString(),
          theme: parsed.theme,
          platforms: parsed.platforms || [],
          plan: (parsed.plan || []).map((item) => ({
            date: item.date || '',
            time: item.time || '',
            topic: item.topic || '',
            postFocus: item.postFocus || '',
            goal: item.goal || '',
            voice: item.voice || '',
            platforms: item.platforms || [],
          })),
        };

        pendingPlanPreviews.push(contentPlan);

        return {
          preview: true,
          message: 'Content plan shown to user for review. Wait for their approval before calling executeContentPlan.',
        };
      }

      return undefined;
    },
    disallowTransferToParent: true,
    disallowTransferToPeers: true,
  });

  const imageGenerationAgent = new LlmAgent({
    name: 'generateImage',
    description:
      'Generates images for social media posts. Use when the user asks to create, generate, or design an image, graphic, visual, or illustration for their posts or brand.',
    model: getVertexGeminiModel('gemini-3.1-flash-image-preview'),
    instruction: referenceImageData
      ? 'You are an image generation assistant for a social media brand. A reference image from the previous conversation is included. When the user asks to modify, update, or iterate on the image, use the reference image as a base and apply the requested changes while preserving the overall style and composition. Always create professional, brand-appropriate visuals suitable for social media.'
      : 'You are an image generation assistant for a social media brand. Generate images based on the user\'s request. Always create professional, brand-appropriate visuals suitable for social media.',
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    generateContentConfig: { responseModalities: ['TEXT', 'IMAGE'] } as any,
    disallowTransferToParent: true,
    disallowTransferToPeers: true,
    // Inject the previous image into the model request for iterative refinement
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    beforeModelCallback: ({ request }: { request: any }) => {
      if (referenceImageData && request?.contents?.length > 0) {
        // Find the last user message and prepend the reference image
        for (let i = request.contents.length - 1; i >= 0; i--) {
          if (request.contents[i].role === 'user') {
            const imagePart = {
              inlineData: {
                data: referenceImageData.base64,
                mimeType: referenceImageData.mimeType,
              },
            };
            request.contents[i].parts = [
              imagePart,
              { text: 'Reference image from the previous conversation — modify it based on the request:' },
              ...request.contents[i].parts,
            ];
            console.log('[Image Agent] Injected reference image into model request');
            break;
          }
        }
      }
      return undefined;
    },
    afterModelCallback: ({ response }: { response: LlmResponse }) => {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const resp = response as Record<string, any>;

        // Check if the model returned an error instead of image data
        if (resp.errorCode || resp.errorMessage) {
          const errorMsg = (resp.errorMessage || resp.errorCode || '').toLowerCase();
          console.error('[Image Agent] Image generation failed:', resp.errorCode, resp.errorMessage);

          // User-friendly message for rate limiting / resource exhaustion
          const isRateLimited = errorMsg.includes('429') || errorMsg.includes('resource exhausted') || errorMsg.includes('rate limit') || errorMsg.includes('quota') || errorMsg.includes('too many requests');

          const userMessage = isRateLimited
            ? "The image generation service is temporarily busy. I'll try again in a moment — just resend your last message or click Regenerate."
            : "I wasn't able to generate the image. Please try again with a different description.";

          return {
            content: {
              role: 'model',
              parts: [{ text: userMessage }],
            },
          } as LlmResponse;
        }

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
        if (pendingImagePreviews.length > 0) {
          // Update reference image for potential multi-turn refinement within same session
          const latest = pendingImagePreviews[pendingImagePreviews.length - 1];
          referenceImageData = { base64: latest.base64Data, mimeType: latest.mimeType };
        } else {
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
    createUpdatePostTool(userId),
    createDeletePostTool(),
    createExecuteContentPlanTool(workspaceId, userId),
    createGetVoiceProfilesTool(workspaceId),
    new AgentTool({ agent: contentPlannerAgent }),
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

        // Decode escaped Unicode surrogate pairs (e.g. \ud83d\ude80 → 🚀)
        // that Gemini sometimes outputs as literal strings
        const rawText = parsed.text?.trim() || '';
        const text = rawText.replace(
          /\\u([dD][89abAB][0-9a-fA-F]{2})\\u([dD][c-fC-F][0-9a-fA-F]{2})/g,
          (_, hi, lo) => String.fromCodePoint(
            ((parseInt(hi, 16) - 0xD800) * 0x400) + (parseInt(lo, 16) - 0xDC00) + 0x10000
          )
        ).replace(/\\u([0-9a-fA-F]{4})/g, (_, code) => String.fromCharCode(parseInt(code, 16)));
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
    // Build message parts: text + any file attachments
    const messageParts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [
      { text: conversationContext },
    ];
    if (attachments && attachments.length > 0) {
      for (const att of attachments) {
        let base64Data = att.base64 || '';
        let mimeType = att.mimeType || 'image/png';

        // If attachment has a URL but no base64, fetch the data server-side
        if (!base64Data && att.url) {
          try {
            const resp = await fetch(att.url);
            if (resp.ok) {
              const buffer = await resp.arrayBuffer();
              base64Data = Buffer.from(buffer).toString('base64');
              mimeType = resp.headers.get('content-type') || mimeType;
            }
          } catch (e) {
            console.error('[Agent] Failed to fetch attachment URL:', att.url, e);
          }
        }

        if (base64Data) {
          messageParts.push({
            inlineData: { data: base64Data, mimeType },
          });
          messageParts.push({ text: `[Attached file: ${att.name}]` });
        }
      }
    }

    const events = runner.runAsync({
      userId: 'system',
      sessionId: session.id,
      newMessage: {
        role: 'user',
        parts: messageParts,
      },
      runConfig: {
        streamingMode: StreamingMode.SSE,
      },
    });

    // Track text already emitted to deduplicate partial vs final events
    let emittedTextLength = 0;
    // Track tool calls and whether the model produced any text
    let toolCallCount = 0;
    let textWasEmitted = false;

    for await (const event of events) {
      // Flush any pending draft previews (captured via beforeToolCallback)
      while (pendingDraftPreviews.length > 0) {
        const draft = pendingDraftPreviews.shift()!;
        yield { type: 'draft_preview', draft };
      }

      // NOTE: Plan previews are NOT flushed here — they are deferred to
      // after the event loop so that the agent's text summary streams first
      // and the plan card appears below the text in the UI.

      // Check for function calls
      const functionCalls = getFunctionCalls(event);
      if (functionCalls.length > 0) {
        for (const fc of functionCalls) {
          console.log('[Agent] Tool call:', fc.name, 'author:', event.author);
          yield { type: 'tool_call', toolName: fc.name || '' };
          toolCallCount++;
        }
        continue;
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
      const text = stringifyContent(event);
      const isFinal = isFinalResponse(event);
      if (text && event.author !== 'workspace_assistant') {
        console.log('[Agent] Text from non-main author:', event.author, 'isFinal:', isFinal, 'length:', text.length);
      }
      if (text && event.author === 'workspace_assistant') {
        textWasEmitted = true;
        if (isFinal) {
          // Final event — only yield if it contains text beyond what partials already sent
          if (text.length > emittedTextLength) {
            yield { type: 'text', text };
            emittedTextLength = 0;
          }
          emittedTextLength = 0;
        } else {
          // Partial streaming event — yield and track
          emittedTextLength += text.length;
          yield { type: 'text', text };
        }
      }
    }

    // Fallback: if tools were called but the model produced no text,
    // check if this was a plan execution attempt and handle it server-side.
    if (toolCallCount > 0 && !textWasEmitted) {
      console.warn('[Agent] Model produced no text after', toolCallCount, 'tool calls. Checking for plan execution fallback.');

      // Check if the last user message contains a plan approval with plan items
      const lastUserMessage = messages[messages.length - 1];
      const lastContent = lastUserMessage?.content || '';
      const planMatch = lastContent.match(/execute it with these \d+ posts:\s*(\[[\s\S]*\])/i);

      if (planMatch) {
        try {
          const planItems = JSON.parse(planMatch[1]);
          if (Array.isArray(planItems) && planItems.length > 0) {
            console.log('[Agent] Fallback: executing content plan server-side for', planItems.length, 'items');
            yield { type: 'tool_call', toolName: 'executeContentPlan' };

            const result = await executeContentPlanDirect(workspaceId, userId, planItems);

            if (result.created > 0) {
              const summary = result.createdPosts
                .map((p) => `- **${p.topic}** (${p.date}${p.platforms.length ? ` — ${p.platforms.join(', ')}` : ''})`)
                .join('\n');
              yield {
                type: 'text',
                text: `I've created ${result.created} draft post${result.created > 1 ? 's' : ''} from your content plan:\n\n${summary}\n\nYou can find them in your posts section, ready for review and scheduling.`,
              };
            } else {
              yield {
                type: 'text',
                text: `I encountered issues creating the posts. ${result.errors.join(' ')} Please try again.`,
              };
            }
          }
        } catch (parseErr) {
          console.error('[Agent] Failed to parse plan items from user message:', parseErr);
          yield {
            type: 'text',
            text: "I had trouble processing your content plan. Please try approving it again.",
          };
        }
      } else {
        yield {
          type: 'text',
          text: "Done! I've processed your request. You can check your posts section for any new drafts.",
        };
      }
    }

    // Final flush — catch any previews pushed by beforeToolCallback
    // that weren't flushed because no subsequent non-function-call event arrived
    while (pendingDraftPreviews.length > 0) {
      const draft = pendingDraftPreviews.shift()!;
      yield { type: 'draft_preview', draft };
    }
    while (pendingPlanPreviews.length > 0) {
      const plan = pendingPlanPreviews.shift()!;
      yield { type: 'plan_preview', plan };
    }
    while (pendingImagePreviews.length > 0) {
      const image = pendingImagePreviews.shift()!;
      yield { type: 'image_preview', image };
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
