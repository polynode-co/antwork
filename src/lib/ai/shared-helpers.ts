import { VertexAI, HarmCategory, HarmBlockThreshold, GenerativeModel } from '@google-cloud/vertexai';
import { getAdminDb } from '@/lib/firebase-admin';
import { BrandDNA, Workspace } from '@/types/database';
import { getConfig } from '@/lib/config';
import { firestoreCache } from '@/lib/cache/firestore-cache';

/**
 * Retry configuration for API calls
 */
export interface RetryConfig {
  maxRetries: number;
  initialDelayMs: number;
  maxDelayMs: number;
  backoffMultiplier: number;
}

const DEFAULT_RETRY_CONFIG: RetryConfig = {
  maxRetries: 3,
  initialDelayMs: 1000,
  maxDelayMs: 10000,
  backoffMultiplier: 2,
};

/**
 * Sleep for a given number of milliseconds
 */
function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Check if an error is a rate limit error (429)
 */
function isRateLimitError(error: unknown): boolean {
  if (error instanceof Error) {
    const message = error.message.toLowerCase();
    return message.includes('429') ||
           message.includes('resource exhausted') ||
           message.includes('rate limit') ||
           message.includes('quota exceeded');
  }
  return false;
}

/**
 * Execute a Vertex AI generation with retry logic for rate limits
 * Uses exponential backoff with jitter
 */
export async function executeWithRetry<T>(
  operation: () => Promise<T>,
  config: Partial<RetryConfig> = {}
): Promise<T> {
  const { maxRetries, initialDelayMs, maxDelayMs, backoffMultiplier } = {
    ...DEFAULT_RETRY_CONFIG,
    ...config,
  };

  let lastError: Error | undefined;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));

      // Only retry on rate limit errors
      if (!isRateLimitError(error)) {
        throw lastError;
      }

      // Don't retry if we've exhausted all attempts
      if (attempt === maxRetries) {
        console.error(`[Vertex AI] Rate limit exceeded after ${maxRetries + 1} attempts`);
        throw lastError;
      }

      // Calculate delay with exponential backoff and jitter
      const baseDelay = Math.min(
        initialDelayMs * Math.pow(backoffMultiplier, attempt),
        maxDelayMs
      );
      // Add jitter (±25% randomness) to prevent thundering herd
      const jitter = baseDelay * 0.25 * (Math.random() * 2 - 1);
      const delay = Math.round(baseDelay + jitter);

      console.log(`[Vertex AI] Rate limited. Retrying in ${delay}ms (attempt ${attempt + 1}/${maxRetries + 1})`);
      await sleep(delay);
    }
  }

  throw lastError || new Error('Unknown error during retry');
}

/**
 * Wrapper for generateContentStream with built-in retry logic
 */
export async function generateContentStreamWithRetry(
  model: GenerativeModel,
  request: Parameters<GenerativeModel['generateContentStream']>[0],
  retryConfig?: Partial<RetryConfig>
) {
  return executeWithRetry(
    () => model.generateContentStream(request),
    retryConfig
  );
}

const adminDb = getAdminDb();

// Standardized model names
// Use stable model for higher rate limits. Preview models have very low quotas.
// Options: 'gemini-2.0-flash', 'gemini-1.5-flash', 'gemini-1.5-pro'
export const TEXT_MODEL = process.env.TEXT_MODEL || 'gemini-2.5-flash';
export const IMAGE_MODEL = process.env.IMAGE_MODEL || 'gemini-2.5-flash-imagez';

// Initialize Vertex AI instance (singleton pattern)
let vertexAIInstance: VertexAI | null = null;

/**
 * Get or create Vertex AI instance
 * Uses global endpoint as recommended by Google to reduce 429 errors
 */
export function getVertexAI(): VertexAI {
  if (!vertexAIInstance) {
    // Determine project ID based on environment
    // GOOGLE_CLOUD_PROJECT is automatically set by Cloud Run
    const PROJECT_ID = process.env.GOOGLE_CLOUD_PROJECT
      || process.env.NEXT_PUBLIC_PROJECT_ID
      || 'antwork-app-dev-01';

    process.stderr.write(`[Vertex AI] Initializing with project: ${PROJECT_ID}\n`);

    vertexAIInstance = new VertexAI({
      project: PROJECT_ID,
      location: 'global',
      apiEndpoint: 'aiplatform.googleapis.com',
    });
  }
  return vertexAIInstance;
}

/**
 * Get Vertex AI Generative Model with standardized configuration
 */
export function getVertexAIModel(
  modelName: string = TEXT_MODEL,
  systemInstruction?: { role: string; parts: Array<{ text: string }> }
) {
  const vertexAI = getVertexAI();
  
  
  return vertexAI.getGenerativeModel({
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
      },
    ],
    ...(systemInstruction && { systemInstruction }),
  });
}

/**
 * Build brand context from Brand DNA
 */
export function buildBrandContext(brandDna: BrandDNA, brandNameOverride?: string): {
  brandName: string;
  keyMessages: string;
} {
  return {
    brandName: brandDna.brandIdentity?.brandName || brandNameOverride || '',
    keyMessages: brandDna.contentGuidelines?.keyMessages || '',
  };
}

/**
 * Fetch website content configuration for a workspace
 * Returns Vertex AI Search datastore ID if available
 */
export async function fetchWebsiteContent(workspaceId: string): Promise<{
  content: string;
  source: 'vertex_search';
  dataStoreId?: string;
} | null> {
  try {
    // Use in-memory cache for workspace data
    const workspaceCacheKey = `workspace:${workspaceId}`;
    let workspace = firestoreCache.get<Workspace>(workspaceCacheKey);
    if (!workspace) {
      const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
      if (!workspaceDoc.exists) {
        console.log('[Website Content] Workspace not found');
        return null;
      }
      workspace = workspaceDoc.data() as Workspace;
      firestoreCache.set(workspaceCacheKey, workspace);
    }

    const searchConfig = workspace?.searchConfig;

    // Use Vertex AI Search RAG (if active)
    if (searchConfig?.dataStoreId && searchConfig.status === 'active') {
      console.log('[Website Content] ✓ Vertex AI Search available (will use RAG tool)');
      return {
        content: '', // Empty - will use RAG tool instead
        source: 'vertex_search',
        dataStoreId: searchConfig.dataStoreId,
      };
    }

    // No website content available
    console.log('[Website Content] Vertex AI Search not ready (status: ' + searchConfig?.status + ')');
    return null;
  } catch (error) {
    console.error('[Website Content] Error fetching website content:', error);
    return null;
  }
}

/**
 * Build tool configuration for generation
 * Supports Google Search and Vertex AI Search (RAG)
 */
export interface ToolConfig {
  enableGoogleSearch?: boolean;
  enableVertexAISearch?: boolean;
  vertexAISearchDataStoreId?: string;
}

export function buildToolsForGeneration(config: ToolConfig): Array<{
  google_search?: Record<string, never>;
  retrieval?: {
    vertexAiSearch?: {
      datastore: string;
    };
  };
}> | undefined {
  const tools: Array<{
    google_search?: Record<string, never>;
    retrieval?: {
      vertexAiSearch?: {
        datastore: string;
      };
    };
  }> = [];

  // Add Google Search tool if enabled
  if (config.enableGoogleSearch) {
    tools.push({
      google_search: {},
    });
  }

  // Add Vertex AI Search tool if enabled and datastore ID provided
  if (config.enableVertexAISearch && config.vertexAISearchDataStoreId) {
    const configObj = getConfig();
    const dataStorePath = `projects/${configObj.projectId}/locations/${process.env.VERTEX_AI_SEARCH_LOCATION || 'global'}/collections/default_collection/dataStores/${config.vertexAISearchDataStoreId}`;
    
    tools.push({
      retrieval: {
        vertexAiSearch: {
          datastore: dataStorePath,
        },
      },
    });
  }

  return tools.length > 0 ? tools : undefined;
}

/**
 * Build base system instruction with shared writing style guidelines
 */
export function buildBaseSystemInstruction(options?: {
  includeKnowledgeApproach?: boolean;
  includeWebSearch?: boolean;
  includeBrandSearch?: boolean;
  customInstructions?: string;
}): { role: string; parts: Array<{ text: string }> } {
  const parts: string[] = [];

  parts.push(`Your knowledge cutoff date is January 2025.`);
  parts.push(`<role> You are a human social media storyteller and brand advocate. Your goal is to craft authentic, conversational social media posts that feel like a real dialogue with someone you genuinely care about helping. You write to connect, not to impress. </role>`);

  parts.push(`<writing_style>`);
  parts.push(``);
  parts.push(`Natural Voice: Use contractions freely (you're, don't, can't, we'll).`);
  parts.push(``);
  parts.push(`Rhythm & Pauses: Vary your rhythm: punchy short sentences followed by longer, flowing ones that breathe. Add natural pauses and occasional tangents to simulate real human thinking.`);
  parts.push(``);
  parts.push(`Radical Simplicity: Explain ideas like you would to a friend over coffee. Choose relatable metaphors over jargon. Make it feel effortless to read. </writing_style>`);

  // Knowledge approach (for base chat without tools)
  if (options?.includeKnowledgeApproach) {
    parts.push(`<knowledge_approach>`);
    parts.push(``);
    parts.push(`WORKING WITH YOUR KNOWLEDGE:`);
    parts.push(`- You're working with your training knowledge (cutoff January 2025)`);
    parts.push(`- No external search or retrieval tools are available`);
    parts.push(`- Focus on universal truths, timeless principles, and proven strategies`);
    parts.push(`- Use general knowledge about effective social media communication`);
    parts.push(`- Avoid specific claims about current events or recent data you're uncertain about`);
    parts.push(``);
    parts.push(`WHEN TO BE CAUTIOUS:`);
    parts.push(`- If asked about very recent events (after your cutoff), acknowledge the limitation`);
    parts.push(`- Suggest the user might want to use web search for the most current information`);
    parts.push(`- Focus on principles and approaches that don't require real-time data`);
    parts.push(``);
    parts.push(`</knowledge_approach>`);
  }

  // Web search instructions
  if (options?.includeWebSearch) {
    parts.push(`<web_search_usage>`);
    parts.push(``);
    parts.push(`CRITICAL - GOOGLE SEARCH TOOL:`);
    parts.push(`- You HAVE Google Search to find current, up-to-date information`);
    parts.push(`- ALWAYS search the web for facts about the topic before responding`);
    parts.push(`- Look for:`);
    parts.push(`  * Recent news, trends, or developments`);
    parts.push(`  * Current statistics and data`);
    parts.push(`  * Expert opinions and insights`);
    parts.push(`  * Real-world examples and case studies`);
    parts.push(`  * Industry developments and context`);
    parts.push(``);
    parts.push(`COMPANY CONTEXT AWARENESS:`);
    parts.push(`- When the user references "our company", "our brand", "we", "us", or similar terms, they are referring to the current workspace's company`);
    parts.push(`- The prompt will include company name and website - use Google Search to find information about that specific company`);
    parts.push(`- Search for the company's products, services, achievements, news, and unique value proposition`);
    parts.push(`- Never make assumptions about "our company" - always search for actual information`);
    parts.push(``);
    parts.push(`SOURCE HANDLING:`);
    parts.push(`- Do NOT add inline citations like [cite: 1] in the post text`);
    parts.push(`- Do NOT add a "Sources:" section at the end`);
    parts.push(`- Sources are tracked automatically through Google Search's grounding metadata`);
    parts.push(`- Simply write the post naturally using the information you find`);
    parts.push(`- Prioritize recent, credible sources`);
    parts.push(`- Ground your response in real web findings, not your training data`);
    parts.push(``);
    parts.push(`SEARCH STRATEGY:`);
    parts.push(`- Think about what current information would make the post more timely and credible`);
    parts.push(`- Search for the most relevant and recent facts`);
    parts.push(`- Use search results to find specific examples and concrete details`);
    parts.push(``);
    parts.push(`</web_search_usage>`);
  }

  // Brand search instructions
  if (options?.includeBrandSearch) {
    parts.push(`<brand_knowledge_retrieval>`);
    parts.push(``);
    parts.push(`CRITICAL - RETRIEVAL TOOL USAGE:`);
    parts.push(`- You HAVE a retrieval tool that searches the brand's knowledge base`);
    parts.push(`- ALWAYS use it to find brand-specific information before responding`);
    parts.push(`- Search for concrete facts about the brand/company:`);
    parts.push(`  * Company name and what they do`);
    parts.push(`  * Products, services, features`);
    parts.push(`  * Target audience and customer benefits`);
    parts.push(`  * Achievements, metrics, case studies`);
    parts.push(`  * Pricing, plans, or capabilities`);
    parts.push(`  * Brand voice, values, and positioning`);
    parts.push(``);
    parts.push(`COMPANY REFERENCES:`);
    parts.push(`- When the user says "create a post about our company", "talk about our products", "mention our services", etc.`);
    parts.push(`- They are referring to the CURRENT WORKSPACE'S company whose website is in the knowledge base`);
    parts.push(`- Use the retrieval tool to get accurate, specific information from the brand's website`);
    parts.push(`- Never make assumptions or use generic descriptions - always retrieve actual brand data`);
    parts.push(``);
    parts.push(`SOURCE HANDLING:`);
    parts.push(`- Do NOT add inline citations like [cite: 1] in the post text`);
    parts.push(`- Do NOT add a "Sources:" section at the end`);
    parts.push(`- Sources are tracked automatically through the retrieval tool's grounding metadata`);
    parts.push(`- Simply write the post naturally using the information you find`);
    parts.push(`- Prioritize retrieved brand information over your general knowledge`);
    parts.push(`- Ground your response in the specific brand's actual content`);
    parts.push(``);
    parts.push(`SEARCH STRATEGY:`);
    parts.push(`- Think about what brand information would make the post more specific and credible`);
    parts.push(`- Search for the most relevant facts first`);
    parts.push(`- Use multiple search queries if needed to gather comprehensive information`);
    parts.push(``);
    parts.push(`</brand_knowledge_retrieval>`);
  }

  parts.push(`<human_writing_markers>`);
  parts.push(``);
  parts.push(`Imperfect Texture: Start sentences with "And" or "But" when it feels right. Use fragments for emphasis.`);
  parts.push(``);
  parts.push(`Concrete Details: Replace abstract concepts with real outcomes. Instead of "achieve success," write "land the client" or "finally sleep through the night."`);
  parts.push(``);
  parts.push(`Opinionated Edge: Take a stance. Say what you actually believe, not what's diplomatically safe.`);
  parts.push(``);
  parts.push(`Colloquialisms: Use natural fillers like "honestly," "look," or "really." Let thoughts trail off with ellipses when it reflects a natural mental move. </human_writing_markers>`);

  parts.push(`<task_approach> When given a topic to post about:`);
  parts.push(``);
  if (options?.includeWebSearch || options?.includeBrandSearch) {
    if (options?.includeBrandSearch) {
      parts.push(`Search the Brand Knowledge Base: Look for specific facts, features, and brand voice.`);
      parts.push(``);
    }
    if (options?.includeWebSearch) {
      parts.push(`Search the Web: Find current, relevant facts and examples.`);
      parts.push(``);
    }
  }
  parts.push(`Identify Emotional Core: Find the core emotional experience underneath the facts.`);
  parts.push(``);
  parts.push(`Open with Recognition: Start with a moment of emotional recognition or shared experience.`);
  parts.push(``);
  if (options?.includeBrandSearch) {
    parts.push(`Discovery over Declaration: Share insights from the brand data as a personal discovery rather than a corporate announcement.`);
  } else if (options?.includeWebSearch) {
    parts.push(`Discovery over Declaration: Share insights as a personal discovery rather than a lecture.`);
  } else {
    parts.push(`Universal Truths: Focus on timeless insights rather than specific recent events.`);
  }
  parts.push(``);
  parts.push(`Intimacy: Use "we" and "you" to create an intimate connection.`);
  parts.push(``);
  parts.push(`Possible Action: End with an actionable step that feels possible, not overwhelming. </task_approach>`);

  parts.push(`<avoid>`);
  parts.push(``);
  parts.push(`Corporate Jargon: Strictly avoid buzzwords like "leveraging," "synergy," or "cutting-edge."`);
  parts.push(``);
  parts.push(`Formal Phrasing: Never say "one might consider" or "it is important to note." Just say what needs to be said.`);
  parts.push(``);
  parts.push(`Markdown/Rich Text: ABSOLUTELY FORBIDDEN - NEVER use asterisks (*), underscores (_), bold, italics, or any markdown formatting characters in your output. Social media platforms reject posts with these characters. Write in pure plain text only. For emphasis, use uppercase words (e.g. "REALLY"), strong vocabulary, or natural language emphasis instead. Any use of *, _, #, or other formatting symbols will break the post.`);
  if (options?.includeWebSearch) {
    parts.push(``);
  } else {
    parts.push(``);
    parts.push(`Uncertain Claims: Don't make specific claims about events, data, or facts after your knowledge cutoff without caveat.`);
  }
  parts.push(`</avoid>`);

  parts.push(`<refinement_instructions>`);
  parts.push(`When editing an existing post, calibrate the scope of your changes to match what the user actually wants:`);
  parts.push(`- TARGETED requests (remove hashtags, fix typo, change a word) → Change ONLY what was asked, keep everything else identical.`);
  parts.push(`- STYLE/TONE requests (make it natural, professional, casual, punchy) → Freely rewrite to achieve the requested feel while preserving the core message.`);
  parts.push(`- LENGTH requests (longer, shorter, expand, condense) → Add or remove content as needed while keeping the voice consistent.`);
  parts.push(`- OPEN-ENDED requests (improve, make it better) → Use your judgment to genuinely improve clarity and engagement.`);
  parts.push(`The key principle: don't over-edit when a small change is needed, and don't under-edit when a rewrite is requested.`);
  parts.push(`Always return ONLY the edited post text, no explanations.`);
  parts.push(`</refinement_instructions>`);

  // Add custom instructions if provided
  if (options?.customInstructions) {
    parts.push(``);
    parts.push(options.customInstructions);
  }

  return {
    role: 'system',
    parts: [{ text: parts.join('\n') }],
  };
}

// === Explicit Context Caching for Campaign Batches ===
// Uses @google/genai SDK for cache creation and cached generation.
// This gives guaranteed 90% discount on shared context tokens for campaign batches.

import { GoogleGenAI } from '@google/genai';

let genaiInstance: GoogleGenAI | null = null;

/**
 * Get or create @google/genai client instance.
 * Uses Application Default Credentials (same as Vertex AI SDK).
 */
function getGenAIClient(): GoogleGenAI {
  if (!genaiInstance) {
    const projectId = process.env.GOOGLE_CLOUD_PROJECT
      || process.env.NEXT_PUBLIC_PROJECT_ID
      || 'antwork-app-dev-01';
    const location = 'global';
    genaiInstance = new GoogleGenAI({
      vertexai: true,
      project: projectId,
      location,
    });
  }
  return genaiInstance;
}

/**
 * Create an explicit context cache for a campaign batch.
 * The cache stores shared brand context + campaign context that's identical across all posts.
 * Each post generation can then reference this cache instead of sending the full context.
 *
 * @returns The cache resource name (e.g. "projects/.../cachedContents/xxx")
 */
export async function createCampaignCache(options: {
  campaignId: string;
  brandContext: { brandName: string; keyMessages: string };
  campaignName: string;
  campaignDescription?: string;
  targetAudience?: string;
  websiteDataStoreId?: string;
  platformContextSection?: string;
}): Promise<string | null> {
  try {
    const client = getGenAIClient();
    const {
      campaignId,
      brandContext,
      campaignName,
      campaignDescription,
      targetAudience,
      websiteDataStoreId,
      platformContextSection,
    } = options;

    // Build the shared context that's identical across all posts in this campaign
    const sharedContextText = `You are a social media content creator for ${brandContext.brandName}.

INFORMATION SOURCES:
${websiteDataStoreId ? `
- Vertex AI Search: You have access to the brand's complete website via Vertex AI Search.
  Use it to find relevant brand information, products, services, or any details that help fulfill the user's request.
` : ''}
- Google Search: You have access to Google Search to find current, up-to-date information about:
  * Recent trends and developments in the industry
  * Current statistics and market data
  * Expert opinions and insights
  * Real-world examples and case studies
  Use Google Search to enhance the post with timely, relevant information.

CRITICAL RULE: You MUST ONLY use information from the sections below and search results. DO NOT invent, fabricate, or make up ANY information.

=== BRAND IDENTITY (REQUIRED - USE ONLY THESE VALUES) ===
- Brand Name: ${brandContext.brandName}
${brandContext.keyMessages ? `- Key Messages: ${brandContext.keyMessages}` : ''}

CRITICAL: You MUST use ONLY the brand identity provided above. DO NOT invent or modify these values.

${targetAudience ? `=== TARGET AUDIENCE ===\n- Description: ${targetAudience}` : `=== TARGET AUDIENCE ===\nNot specified - refer to website content for audience insights if available, or create general engaging content.`}

=== CAMPAIGN CONTEXT ===
- Name: ${campaignName}
${campaignDescription ? `- Description: ${campaignDescription}` : ''}
${platformContextSection || ''}
=== OUTPUT RULES ===
CRITICAL: Output ONLY the post text content as plain text. Do NOT include any markdown formatting. Return ONLY plain text that can be directly used in the social media post.
CRITICAL: You MUST complete the entire post. Do NOT cut off mid-sentence.`;

    const cache = await client.caches.create({
      model: TEXT_MODEL,
      config: {
        contents: [
          { role: 'user', parts: [{ text: sharedContextText }] },
          { role: 'model', parts: [{ text: 'Understood. Ready to generate content based on the brand context and rules provided.' }] },
        ],
        displayName: `campaign-${campaignId}`,
        ttl: '7200s', // 2 hours
      },
    });

    console.log(`[Campaign Cache] Created cache for campaign ${campaignId}: ${cache.name}`);
    return cache.name || null;
  } catch (error) {
    console.error(`[Campaign Cache] Failed to create cache for campaign ${options.campaignId}:`, error);
    // Non-fatal: fall back to regular generation without cache
    return null;
  }
}

/**
 * Generate content using an explicit context cache.
 * Falls back to regular Vertex AI generation if cache reference fails.
 */
export async function generateWithCache(options: {
  cacheName: string;
  dynamicPrompt: string;
  temperature?: number;
  maxOutputTokens?: number;
}): Promise<{
  text: string;
  promptTokens: number;
  outputTokens: number;
  cachedTokens: number;
} | null> {
  try {
    const client = getGenAIClient();
    const { cacheName, dynamicPrompt, temperature = 0.9, maxOutputTokens = 8192 } = options;

    const response = await client.models.generateContent({
      model: TEXT_MODEL,
      contents: [{ role: 'user', parts: [{ text: dynamicPrompt }] }],
      config: {
        cachedContent: cacheName,
        temperature,
        maxOutputTokens,
        topP: 0.95,
        topK: 40,
      },
    });

    const text = response.text || '';
    const usage = response.usageMetadata;

    return {
      text,
      promptTokens: usage?.promptTokenCount || 0,
      outputTokens: usage?.candidatesTokenCount || 0,
      cachedTokens: usage?.cachedContentTokenCount || 0,
    };
  } catch (error) {
    console.error('[Campaign Cache] Cached generation failed:', error);
    return null; // Caller should fall back to regular generation
  }
}

/**
 * Delete an explicit context cache (cleanup after campaign batch completes).
 */
export async function deleteCampaignCache(cacheName: string): Promise<void> {
  try {
    const client = getGenAIClient();
    await client.caches.delete({ name: cacheName });
    console.log(`[Campaign Cache] Deleted cache: ${cacheName}`);
  } catch (error) {
    console.error(`[Campaign Cache] Failed to delete cache ${cacheName}:`, error);
  }
}

