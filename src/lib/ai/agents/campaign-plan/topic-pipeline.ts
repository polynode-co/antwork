import {
  SequentialAgent,
  InMemoryRunner,
  InMemorySessionService,
  Gemini,
} from '@google/adk';
import type { LlmResponse } from '@google/adk';
import { createBrandAmbassadorAgent } from './brand-ambassador-agent';
import { createIndustryExpertAgent } from './industry-expert-agent';
import { createTopicFormatterAgent } from './topic-formatter-agent';
import type { TopicPipelineInput, TopicPipelineResult, TopicProposal } from './types';
import {
  TOPIC_PROPOSALS,
  BRAND_RESEARCH,
  INDUSTRY_RESEARCH,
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

function stripMarkdown(text: string): string {
  return text
    .replace(/\*{1,3}(.*?)\*{1,3}/g, '$1')
    .replace(/_{1,3}(.*?)_{1,3}/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/~~(.*?)~~/g, '$1')
    .trim();
}

function validateAndFixTopic(
  topic: TopicProposal,
  validPlatforms: string[],
  idx: number,
): ValidationResult {
  const issues: string[] = [];
  let autoFixed = false;
  const fixed = { ...topic };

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

  if (!fixed.id) {
    fixed.id = `topic-${idx + 1}`;
    autoFixed = true;
  }

  if (fixed.suggestedPlatforms && fixed.suggestedPlatforms.length > 0) {
    const normalized = fixed.suggestedPlatforms
      .map(p => p.toLowerCase().trim())
      .filter(p => validPlatforms.includes(p));
    if (normalized.length !== fixed.suggestedPlatforms.length) {
      autoFixed = true;
    }
    fixed.suggestedPlatforms = normalized.length > 0 ? normalized : [...validPlatforms];
  } else {
    fixed.suggestedPlatforms = [...validPlatforms];
    autoFixed = true;
  }

  if (!VALID_CONTENT_TYPES.includes(fixed.contentType)) {
    fixed.contentType = 'educational';
    autoFixed = true;
  }

  const descLower = (fixed.description || '').toLowerCase();
  for (const phrase of BANNED_PHRASES) {
    if (descLower.includes(phrase)) {
      issues.push(`Description contains banned phrase: "${phrase}"`);
      break;
    }
  }

  const titleWords = (fixed.title || '').trim().split(/\s+/).filter(Boolean).length;
  if (titleWords > 10) {
    issues.push(`Title too long (${titleWords} words)`);
  }

  if (!Array.isArray(fixed.tags)) {
    fixed.tags = [];
    autoFixed = true;
  }

  return { topic: fixed, issues, autoFixed };
}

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

  const contentTypes = new Set(fixed.map(t => t.contentType));
  if (contentTypes.size < 3 && fixed.length >= 5) {
    console.log(`[Validation] Low content type diversity: only ${contentTypes.size} types used`);
    totalIssues++;
  }

  return { topics: fixed, totalIssues, autoFixCount };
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

// ── Datastore pre-fetch ──

/**
 * Pre-fetches brand knowledge from Vertex AI Search datastore with one cheap
 * grounded generation call. Returns a text summary that gets injected into
 * the Brand Ambassador's session state as WEBSITE_KNOWLEDGE.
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

// ── Goal classification ──

function classifyGoals(brief: string): { promotional: string[]; valueOnly: string[] } {
  const promotional: string[] = [];
  const valueOnly: string[] = [];

  const lines = brief.split('\n').filter(l => l.trim());
  for (const line of lines) {
    if (line.includes('[PROMOTIONAL]')) {
      promotional.push(line);
    } else if (line.includes('[VALUE-ONLY]')) {
      valueOnly.push(line);
    } else {
      // Unclassified lines go to value-only by default
      valueOnly.push(line);
    }
  }

  return { promotional, valueOnly };
}

// ── Main pipeline ──

export async function runTopicPipeline(
  input: TopicPipelineInput,
): Promise<TopicPipelineResult> {
  const { acc: tokenAccumulator, callback: afterModelCb } = createTokenAccumulator();
  const model = getVertexGeminiModel('gemini-2.5-flash');

  const numberOfTopics = input.exactCount ? input.numberOfPosts : Math.ceil(input.numberOfPosts * 1.5);
  const validPlatforms = input.platforms.map(p => p.toLowerCase().trim());
  const languageInstruction = buildLanguageInstruction(input.language);

  // ── Classify goals ──
  const classified = input.classifiedGoals || classifyGoals(input.brief);
  const hasPromo = classified.promotional.length > 0;
  const hasValue = classified.valueOnly.length > 0;
  const totalGoals = classified.promotional.length + classified.valueOnly.length;

  // Distribute topics proportionally
  const promoTopicCount = hasPromo
    ? Math.round(numberOfTopics * (classified.promotional.length / totalGoals))
    : 0;
  const valueTopicCount = numberOfTopics - promoTopicCount;

  console.log(`[Topic Pipeline] Goals: ${classified.promotional.length} promotional, ${classified.valueOnly.length} value-only. Topics: ${promoTopicCount} promo, ${valueTopicCount} value. Total: ${numberOfTopics}`);

  // ── Pre-fetch brand knowledge from datastore (if available, only for Brand Ambassador) ──
  let websiteKnowledge = '';
  if (input.dataStoreId && hasPromo) {
    console.log('[Topic Pipeline] Pre-fetching brand knowledge from datastore...');
    const prefetch = await prefetchBrandKnowledge(
      input.dataStoreId,
      classified.promotional.join('\n'),
      input.brandContext.brandName,
    );
    websiteKnowledge = prefetch.text;
    tokenAccumulator.promptTokens += prefetch.promptTokens;
    tokenAccumulator.outputTokens += prefetch.outputTokens;
    console.log(`[Topic Pipeline] Datastore pre-fetch done. ${prefetch.text.length} chars, ${prefetch.promptTokens}+${prefetch.outputTokens} tokens.`);
  }

  // ── Run Brand Ambassador + Industry Expert in parallel ──
  const pipelines: Promise<{ key: string; research: string }>[] = [];

  if (hasPromo && promoTopicCount > 0) {
    const promoGoals = classified.promotional.join('\n');
    const platformsList = validPlatforms.join(', ');

    console.log(`[Topic Pipeline] Brand Ambassador — brand: "${input.brandContext.brandName}", brandDescription: ${input.brandDescription.length} chars, goals: ${classified.promotional.length}, websiteKnowledge: ${websiteKnowledge.length} chars`);
    console.log(`[Topic Pipeline] Brand Ambassador goals:\n${promoGoals}`);

    const brandAmbassador = createBrandAmbassadorAgent({
      afterModelCallback: afterModelCb,
      model,
      numberOfTopics: promoTopicCount,
    });

    // All data goes in the user message — the model pays most attention here
    const websiteBlock = websiteKnowledge
      ? `\n\nWEBSITE KNOWLEDGE (from the brand's actual website):\n${websiteKnowledge}`
      : '';
    const promoUserMessage = `Generate ${promoTopicCount} PROMOTIONAL post ideas for the following brand.

BRAND INFORMATION:
${input.brandDescription}${websiteBlock}

PROMOTIONAL GOALS (each topic must address one of these):
${promoGoals}

LANGUAGE: ${languageInstruction}
PLATFORMS: ${platformsList}

Propose ${promoTopicCount} topic ideas. Use Google Search to find supporting data. Use the brand's real name "${input.brandContext.brandName}" in every topic.`;

    pipelines.push(
      runAgentPipeline(
        [brandAmbassador],
        'brand_ambassador_pipeline',
        {},
        promoUserMessage,
      ).then(state => ({
        key: 'promotional',
        research: String(state[BRAND_RESEARCH] || ''),
      }))
    );
  }

  if (hasValue && valueTopicCount > 0) {
    const valueGoals = classified.valueOnly.join('\n');
    const platformsList = validPlatforms.join(', ');

    console.log(`[Topic Pipeline] Industry Expert — goals: ${classified.valueOnly.length}, topics: ${valueTopicCount}`);
    console.log(`[Topic Pipeline] Industry Expert goals:\n${valueGoals}`);

    // Industry Expert gets NO brand context — physical separation prevents contamination
    const industryExpert = createIndustryExpertAgent({
      afterModelCallback: afterModelCb,
      model,
      numberOfTopics: valueTopicCount,
    });

    // All data goes in the user message
    const valueUserMessage = `Generate ${valueTopicCount} VALUE-FIRST post ideas for the following goals. You have NO brand affiliation.

GOALS (each topic must directly address one of these specific goals):
${valueGoals}

LANGUAGE: ${languageInstruction}
PLATFORMS: ${platformsList}

Propose ${valueTopicCount} topic ideas that directly address the goals above. Use Google Search to find supporting data. Do NOT generate generic content — every topic must be clearly related to a specific goal listed above.`;

    pipelines.push(
      runAgentPipeline(
        [industryExpert],
        'industry_expert_pipeline',
        {},
        valueUserMessage,
      ).then(state => ({
        key: 'value',
        research: String(state[INDUSTRY_RESEARCH] || ''),
      }))
    );
  }

  // Execute both pipelines in parallel
  const results = await Promise.all(pipelines);

  // Merge research outputs
  const mergedResearch: string[] = [];
  for (const result of results) {
    if (result.research) {
      const label = result.key === 'promotional'
        ? '=== PROMOTIONAL TOPICS (brand mentions OK) ==='
        : '=== VALUE-ONLY TOPICS (NO brand mentions) ===';
      mergedResearch.push(`${label}\n${result.research}`);
    }
  }

  const combinedResearch = mergedResearch.join('\n\n');
  if (!combinedResearch.trim()) {
    throw new Error('Both research agents produced empty output');
  }

  console.log(`[Topic Pipeline] Research complete. Combined: ${combinedResearch.length} chars. Running formatter...`);

  // ── Run Topic Formatter on merged research ──
  const formatterAgent = createTopicFormatterAgent({
    afterModelCallback: afterModelCb,
    model,
    numberOfTopics,
    existingTopics: input.existingTopics,
    validPlatforms,
  });

  // Research data goes in the user message so the model definitely sees it
  const formatterUserMessage = `Convert these ${numberOfTopics} researched topic ideas into a JSON array. Keep descriptions SHORT (1-2 sentences, max 30 words). Preserve brand names and product names but put statistics/facts in the dataSource field. NEVER use placeholder brackets like [Product Name].

LANGUAGE: ${languageInstruction}

RESEARCH NOTES TO FORMAT:
${combinedResearch}`;

  const proposerState = await runAgentPipeline(
    [formatterAgent],
    'topic_formatter_pipeline',
    {},
    formatterUserMessage,
  );

  const topicsRaw = proposerState[TOPIC_PROPOSALS];
  if (!topicsRaw) {
    console.warn('[Topic Pipeline] Formatter produced no output. Research:', combinedResearch.substring(0, 200));
    throw new Error('Topic formatter completed but no proposals found in session state');
  }

  const parsed = parseTopicsOutput(topicsRaw);
  if (parsed.length === 0) {
    throw new Error('Topic formatter completed but could not parse any valid topics');
  }

  // ── Programmatic validation & auto-fix ──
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
