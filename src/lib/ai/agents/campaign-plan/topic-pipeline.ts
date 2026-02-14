import {
  SequentialAgent,
  InMemoryRunner,
  InMemorySessionService,
  Gemini,
} from '@google/adk';
import type { LlmResponse } from '@google/adk';
import { createBriefResearcherAgent, createTopicFormatterAgent, BRIEF_RESEARCH } from './topic-proposer-agent';
import type { TopicPipelineInput, TopicPipelineResult, TopicProposal } from './types';
import {
  BRAND_CONTEXT,
  USER_BRIEF,
  TOPIC_PROPOSALS,
  PLAN_LANGUAGE,
  CAMPAIGN_PLATFORMS,
  WEBSITE_KNOWLEDGE,
} from './types';
import { getVertexAI } from '@/lib/ai/shared-helpers';

// ── Banned phrases that indicate campaign-style descriptions ──
const BANNED_PHRASES = [
  'this campaign', 'esta campaña', 'this proposal', 'esta propuesta',
  'el objetivo', 'se centrará', 'posicionaremos', 'enfoque en',
  'campaña que', 'se enfocará en', 'campaña educativa', 'campaña directa',
];

const VALID_CONTENT_TYPES = ['educational', 'storytelling', 'engagement', 'promotional', 'thought-leadership'];

// ── Helpers ──

function getVertexGeminiModel(modelName: string = 'gemini-2.5-flash'): Gemini {
  const PROJECT_ID = process.env.GOOGLE_CLOUD_PROJECT
    || process.env.NEXT_PUBLIC_PROJECT_ID
    || 'antwork-app-dev-01';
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

function buildLanguageInstruction(language: string): string {
  if (language !== 'en') {
    const langMap: Record<string, string> = {
      es: 'SPANISH (Espanol)',
      fr: 'FRENCH (Francais)',
      de: 'GERMAN (Deutsch)',
      pt: 'PORTUGUESE (Portugues)',
      it: 'ITALIAN (Italiano)',
    };
    const langName = langMap[language] || language.toUpperCase();
    return `ALL content MUST be in ${langName}. This includes topic titles, descriptions, tags, goals, and voices.`;
  }
  return 'Generate all content in English.';
}

// ── Programmatic validation & auto-fix ──

interface ValidationResult {
  topic: TopicProposal;
  issues: string[];
  autoFixed: boolean;
}

/**
 * Strip markdown formatting characters from text fields.
 * Removes: *bold*, **bold**, _italic_, `code`, #headings, [links](url)
 */
function stripMarkdown(text: string): string {
  return text
    .replace(/\*{1,3}(.*?)\*{1,3}/g, '$1')   // *bold*, **bold**, ***bold***
    .replace(/_{1,3}(.*?)_{1,3}/g, '$1')       // _italic_, __bold__
    .replace(/`([^`]+)`/g, '$1')               // `code`
    .replace(/^#{1,6}\s+/gm, '')               // # headings
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')   // [link](url)
    .replace(/~~(.*?)~~/g, '$1')               // ~~strikethrough~~
    .trim();
}

/**
 * Validates and auto-fixes a single topic.
 * Returns the (possibly fixed) topic and any remaining issues.
 */
function validateAndFixTopic(
  topic: TopicProposal,
  validPlatforms: string[],
  idx: number,
): ValidationResult {
  const issues: string[] = [];
  let autoFixed = false;
  const fixed = { ...topic };

  // Strip markdown from all text fields
  const originalTitle = fixed.title;
  const originalDesc = fixed.description;
  fixed.title = stripMarkdown(fixed.title || '');
  fixed.description = stripMarkdown(fixed.description || '');
  fixed.suggestedGoal = stripMarkdown(fixed.suggestedGoal || '');
  fixed.suggestedVoice = stripMarkdown(fixed.suggestedVoice || '');
  fixed.dataSource = stripMarkdown(fixed.dataSource || '');
  fixed.tags = (fixed.tags || []).map(t => stripMarkdown(t));
  if (fixed.title !== originalTitle || fixed.description !== originalDesc) {
    autoFixed = true;
  }

  // Fix ID
  if (!fixed.id) {
    fixed.id = `topic-${idx + 1}`;
    autoFixed = true;
  }

  // Fix platforms: lowercase + filter to valid only
  if (fixed.suggestedPlatforms && fixed.suggestedPlatforms.length > 0) {
    const normalized = fixed.suggestedPlatforms
      .map(p => p.toLowerCase().trim())
      .filter(p => validPlatforms.includes(p));
    if (normalized.length !== fixed.suggestedPlatforms.length) {
      autoFixed = true;
    }
    // If all platforms were invalid, assign all campaign platforms
    fixed.suggestedPlatforms = normalized.length > 0 ? normalized : [...validPlatforms];
  } else {
    // No platforms at all — assign all campaign platforms
    fixed.suggestedPlatforms = [...validPlatforms];
    autoFixed = true;
  }

  // Fix contentType
  if (!VALID_CONTENT_TYPES.includes(fixed.contentType)) {
    fixed.contentType = 'educational';
    autoFixed = true;
  }

  // Check banned phrases in description (log but don't block)
  const descLower = (fixed.description || '').toLowerCase();
  for (const phrase of BANNED_PHRASES) {
    if (descLower.includes(phrase)) {
      issues.push(`Description contains banned phrase: "${phrase}"`);
      break;
    }
  }

  // Check title length (word count)
  const titleWords = (fixed.title || '').trim().split(/\s+/).filter(Boolean).length;
  if (titleWords > 10) {
    issues.push(`Title too long (${titleWords} words)`);
  }

  // Ensure tags is an array
  if (!Array.isArray(fixed.tags)) {
    fixed.tags = [];
    autoFixed = true;
  }

  return { topic: fixed, issues, autoFixed };
}

/**
 * Validates all topics and returns auto-fixed array + summary stats.
 */
function validateTopics(
  topics: TopicProposal[],
  validPlatforms: string[],
): { topics: TopicProposal[]; totalIssues: number; autoFixCount: number } {
  let totalIssues = 0;
  let autoFixCount = 0;

  const fixed = topics.map((topic, idx) => {
    const result = validateAndFixTopic(topic, validPlatforms, idx);
    totalIssues += result.issues.length;
    if (result.autoFixed) autoFixCount++;
    if (result.issues.length > 0) {
      console.log(`[Validation] Topic "${topic.title}": ${result.issues.join('; ')}`);
    }
    return result.topic;
  });

  // Check content type diversity
  const contentTypes = new Set(fixed.map(t => t.contentType));
  if (contentTypes.size < 3 && fixed.length >= 5) {
    console.log(`[Validation] Low content type diversity: only ${contentTypes.size} types used`);
    totalIssues++;
  }

  return { topics: fixed, totalIssues, autoFixCount };
}

// ── Datastore pre-fetch ──

/**
 * Pre-fetches brand knowledge from Vertex AI Search datastore with one cheap
 * grounded generation call. Returns a text summary that gets injected into
 * the researcher's session state, so the researcher can use Google Search
 * for industry data while still having brand-specific website content.
 */
async function prefetchBrandKnowledge(
  dataStoreId: string,
  brief: string,
  brandName: string,
): Promise<{ text: string; promptTokens: number; outputTokens: number }> {
  const projectId = process.env.GOOGLE_CLOUD_PROJECT
    || process.env.NEXT_PUBLIC_PROJECT_ID
    || 'antwork-app-dev-01';
  const location = process.env.VERTEX_AI_SEARCH_LOCATION || 'global';
  const dataStorePath = `projects/${projectId}/locations/${location}/collections/default_collection/dataStores/${dataStoreId}`;

  const vertexAI = getVertexAI();
  const model = vertexAI.getGenerativeModel({
    model: 'gemini-2.5-flash',
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: 2048,
    },
  });

  const prompt = `You are extracting relevant brand information for a social media campaign.

BRAND: ${brandName}
CAMPAIGN BRIEF: ${brief}

Based on the brief above, extract from the brand's website content:
- Key products, services, or features mentioned
- Specific details (pricing, specs, unique selling points)
- Brand messaging and tone used on the website
- Any relevant facts, stats, or claims

Output a concise summary (bullet points). Only include information directly relevant to the campaign brief. If the website content doesn't contain relevant information, say "No relevant brand-specific data found."`;

  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await model.generateContent({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      tools: [
        {
          retrieval: {
            vertexAiSearch: {
              datastore: dataStorePath,
            },
          },
        },
      ],
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const response = result.response;
    const text = response.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const usage = response.usageMetadata;

    return {
      text,
      promptTokens: usage?.promptTokenCount || 0,
      outputTokens: usage?.candidatesTokenCount || 0,
    };
  } catch (error) {
    console.warn('[Topic Pipeline] Datastore pre-fetch failed, continuing without it:', error);
    return { text: '', promptTokens: 0, outputTokens: 0 };
  }
}

// ── Topic parsing ──

function normalizeTopicItem(item: Record<string, unknown>, idx: number): TopicProposal {
  return {
    id: (item.id as string) || `topic-${idx + 1}`,
    title: (item.title as string) || '',
    description: (item.description as string) || '',
    contentType: (item.contentType as string) || (item.content_type as string) || 'educational',
    suggestedPlatforms: (Array.isArray(item.suggestedPlatforms)
      ? item.suggestedPlatforms as string[]
      : Array.isArray(item.suggested_platforms)
        ? item.suggested_platforms as string[]
        : []
    ).map((p: string) => p.toLowerCase().trim()),
    suggestedGoal: (item.suggestedGoal as string) || (item.suggested_goal as string) || '',
    suggestedVoice: (item.suggestedVoice as string) || (item.suggested_voice as string) || '',
    tags: Array.isArray(item.tags) ? item.tags as string[] : [],
    dataSource: (item.dataSource as string) || (item.data_source as string) || '',
  };
}

function parseTopicsOutput(rawOutput: unknown): TopicProposal[] {
  if (Array.isArray(rawOutput)) {
    return rawOutput.map((item, idx) => normalizeTopicItem(item as Record<string, unknown>, idx));
  }

  if (rawOutput && typeof rawOutput === 'object' && !Array.isArray(rawOutput)) {
    const obj = rawOutput as Record<string, unknown>;
    for (const key of ['topics', 'topic_proposals', 'proposals', 'results', 'data']) {
      if (Array.isArray(obj[key])) {
        return (obj[key] as Record<string, unknown>[]).map((item, idx) => normalizeTopicItem(item, idx));
      }
    }
  }

  const text = typeof rawOutput === 'string' ? rawOutput : JSON.stringify(rawOutput);

  try {
    const direct = JSON.parse(text);
    if (Array.isArray(direct)) {
      return direct.map((item: Record<string, unknown>, idx: number) => normalizeTopicItem(item, idx));
    }
    if (direct && typeof direct === 'object') {
      for (const key of ['topics', 'topic_proposals', 'proposals', 'results', 'data']) {
        if (Array.isArray(direct[key])) {
          return direct[key].map((item: Record<string, unknown>, idx: number) => normalizeTopicItem(item, idx));
        }
      }
    }
  } catch {
    // Not valid JSON directly
  }

  try {
    const jsonMatch = text.match(/```(?:json)?\s*(\[[\s\S]*\])\s*```/) || text.match(/(\[[\s\S]*?\]\s*$)/m) || text.match(/(\[[\s\S]*\])/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[1]);
      if (Array.isArray(parsed)) {
        return parsed.map((item: Record<string, unknown>, idx: number) => normalizeTopicItem(item, idx));
      }
    }
  } catch (e) {
    console.warn('[parseTopicsOutput] JSON extraction error:', e);
  }

  console.warn('[parseTopicsOutput] Could not parse topics. First 300 chars:', text.substring(0, 300));
  return [];
}

// ── Pipeline runner ──

async function runAgentPipeline(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  agents: any[],
  appName: string,
  sessionState: Record<string, unknown>,
  userMessage: string,
): Promise<Record<string, unknown>> {
  const pipeline = new SequentialAgent({
    name: appName,
    subAgents: agents,
  });

  const runner = new InMemoryRunner({ agent: pipeline, appName });
  const sessionService = runner.sessionService as InMemorySessionService;

  const session = await sessionService.createSession({
    appName,
    userId: 'system',
    state: sessionState,
  });

  const events = runner.runAsync({
    userId: 'system',
    sessionId: session.id,
    newMessage: { role: 'user', parts: [{ text: userMessage }] },
  });

  let eventCount = 0;
  for await (const event of events) {
    eventCount++;
    if (event.author) {
      const textPreview = event.content?.parts?.[0] && 'text' in event.content.parts[0]
        ? (event.content.parts[0].text || '').substring(0, 150)
        : '(no text)';
      console.log(`[${appName}] Event #${eventCount} from ${event.author}: ${textPreview}...`);
    }
  }
  console.log(`[${appName}] Completed. Events: ${eventCount}`);

  const finalSession = await sessionService.getSession({
    appName,
    userId: 'system',
    sessionId: session.id,
  });

  return (finalSession?.state || {}) as Record<string, unknown>;
}

// ── Main pipeline ──

export async function runTopicPipeline(
  input: TopicPipelineInput,
): Promise<TopicPipelineResult> {
  const { acc: tokenAccumulator, callback: afterModelCb } = createTokenAccumulator();
  const model = getVertexGeminiModel('gemini-2.5-flash');

  const numberOfTopics = Math.ceil(input.numberOfPosts * 1.5);
  const validPlatforms = input.platforms.map(p => p.toLowerCase().trim());

  const baseState: Record<string, unknown> = {
    [BRAND_CONTEXT]: JSON.stringify(input.brandContext, null, 2),
    [USER_BRIEF]: input.brief,
    [PLAN_LANGUAGE]: buildLanguageInstruction(input.language),
    [CAMPAIGN_PLATFORMS]: validPlatforms.join(', '),
  };

  // ── Pre-fetch brand knowledge from datastore (if available) ──
  let websiteKnowledge = '';
  if (input.dataStoreId) {
    console.log('[Topic Pipeline] Pre-fetching brand knowledge from datastore...');
    const prefetch = await prefetchBrandKnowledge(
      input.dataStoreId,
      input.brief,
      input.brandContext.brandName,
    );
    websiteKnowledge = prefetch.text;
    tokenAccumulator.promptTokens += prefetch.promptTokens;
    tokenAccumulator.outputTokens += prefetch.outputTokens;
    console.log(`[Topic Pipeline] Datastore pre-fetch done. ${prefetch.text.length} chars, ${prefetch.promptTokens}+${prefetch.outputTokens} tokens.`);
  }

  if (websiteKnowledge) {
    baseState[WEBSITE_KNOWLEDGE] = websiteKnowledge;
  }

  // ── Single pass: Research (Google Search) → Format ──
  console.log(`[Topic Pipeline] Generating ${numberOfTopics} topics (Research + Format)...${websiteKnowledge ? ' [with datastore context]' : ''}`);

  const researcherAgent = createBriefResearcherAgent({
    afterModelCallback: afterModelCb,
    model,
    numberOfTopics,
    hasWebsiteKnowledge: !!websiteKnowledge,
  });

  const formatterAgent = createTopicFormatterAgent({
    afterModelCallback: afterModelCb,
    model,
    numberOfTopics,
    existingTopics: input.existingTopics,
    validPlatforms,
  });

  const proposerState = await runAgentPipeline(
    [researcherAgent, formatterAgent],
    'topic_pipeline',
    baseState,
    `Generate ${numberOfTopics} diverse post ideas for this campaign brief: ${input.brief}`,
  );

  const topicsRaw = proposerState[TOPIC_PROPOSALS];
  if (!topicsRaw) {
    const research = proposerState[BRIEF_RESEARCH];
    if (research) {
      console.warn('[Topic Pipeline] Formatter produced no output. Research exists:', String(research).substring(0, 200));
    }
    throw new Error('Topic proposer completed but no proposals found in session state');
  }

  const parsed = parseTopicsOutput(topicsRaw);
  if (parsed.length === 0) {
    throw new Error('Topic proposer completed but could not parse any valid topics');
  }

  // ── Programmatic validation & auto-fix (zero tokens, instant) ──
  const { topics, totalIssues, autoFixCount } = validateTopics(parsed, validPlatforms);

  console.log(`[Topic Pipeline] ${topics.length} topics generated. Validation: ${totalIssues} issues found, ${autoFixCount} auto-fixed.`);
  console.log(`[Topic Pipeline] Tokens — Prompt: ${tokenAccumulator.promptTokens}, Output: ${tokenAccumulator.outputTokens}`);

  return {
    topics,
    totalTokens: {
      promptTokens: tokenAccumulator.promptTokens,
      outputTokens: tokenAccumulator.outputTokens,
    },
  };
}
