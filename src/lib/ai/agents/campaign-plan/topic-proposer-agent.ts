import { LlmAgent, GOOGLE_SEARCH } from '@google/adk';
import type { AfterModelCallback, BaseLlm } from '@google/adk';
import {
  USER_BRIEF,
  BRAND_CONTEXT,
  TOPIC_PROPOSALS,
  PLAN_LANGUAGE,
  CAMPAIGN_PLATFORMS,
  WEBSITE_KNOWLEDGE,
} from './types';

/**
 * State key for the research output produced by the brief researcher.
 */
export const BRIEF_RESEARCH = 'brief_research';

/**
 * Agent 1: Brief-driven researcher.
 * Reads the campaign brief + brand context, uses Google Search to find
 * supporting data for each topic idea. Outputs research notes as text.
 * If a Vertex AI Search datastore tool is provided, also uses it for
 * grounding with the workspace's indexed website content.
 */
export function createBriefResearcherAgent(options?: {
  afterModelCallback?: AfterModelCallback;
  model?: BaseLlm;
  numberOfTopics?: number;
  hasWebsiteKnowledge?: boolean;
}) {
  const numberOfTopics = options?.numberOfTopics || 10;

  const websiteKnowledgeBlock = options?.hasWebsiteKnowledge
    ? `\n\nBRAND WEBSITE KNOWLEDGE (extracted from the brand's own website — use these specific details for product/service-related topics):\n{${WEBSITE_KNOWLEDGE}}`
    : '';

  return new LlmAgent({
    name: 'BriefResearcherAgent',
    description: 'Researches supporting data for campaign topic ideas based on the brief',
    model: options?.model,
    instruction: `You are a social media content strategist. Read the campaign brief carefully and generate post ideas that match exactly what the user is asking for.

CAMPAIGN BRIEF:
{${USER_BRIEF}}

BRAND CONTEXT (use as background knowledge about the brand and its industry):
{${BRAND_CONTEXT}}${websiteKnowledgeBlock}

LANGUAGE:
{${PLAN_LANGUAGE}}

PLATFORMS:
{${CAMPAIGN_PLATFORMS}}

CONTENT APPROACH:
Read the brief and decide the right content mix. If the brief asks for promotional content, make it promotional. If it asks for educational content, make it educational. If the brief is general or doesn't specify a tone, default to a natural content strategy:
- Most posts should provide genuine value to the target audience (industry tips, trends, insights, questions, how-tos) WITHOUT mentioning the brand — this builds audience trust and reach.
- Some posts can naturally involve the brand (stories, case studies, behind-the-scenes).
- Only a few posts should directly promote or sell.
The brief always takes priority over this default. Adapt to what the user wants.

YOUR TASK:
1. Read the brief carefully. Understand the intent, tone, and what the user wants.
2. Brainstorm ${numberOfTopics} distinct post ideas that serve the brief.
3. Use Google Search to find one supporting statistic, trend, case study, or fact for each idea.${options?.hasWebsiteKnowledge ? '\n4. For brand-specific topics, incorporate the website knowledge above instead of searching.\n5. Output your findings as a numbered list.' : '\n4. Output your findings as a numbered list.'}

QUALITY RULES:
- Each idea must describe ONE SINGLE POST, not a campaign or series.
- Each IDEA line must start with an action verb: Share, List, Ask, Reveal, Compare, Show, Present, Highlight, Explain, Create (or their equivalent in the target language).
- NEVER use these phrases: "This campaign", "Esta campaña", "This proposal", "Esta propuesta", "El objetivo", "Se centrará", "Posicionaremos", "Enfoque en", "Campaña que", "Se enfocará en".
- Each TITLE must be 3-8 words and specific to ONE post.
- Distribute content types evenly — use at least 3 different types.
- PLATFORMS must ONLY use names from the available list above (lowercase, exactly as listed).

OUTPUT FORMAT (plain text, numbered list):
For each of the ${numberOfTopics} ideas, write:

[number]. TITLE: [short catchy title, 3-8 words]
IDEA: [1-2 sentences starting with an action verb]
TYPE: [one of: educational, storytelling, engagement, promotional, thought-leadership]
PLATFORMS: [2-4 platform names from the available list, lowercase]
DATA: [a specific statistic, fact, trend, or product detail found via search, with source name]

ALL text must be in the language specified above.
Every idea must directly serve the campaign brief.`,
    tools: [GOOGLE_SEARCH],
    outputKey: BRIEF_RESEARCH,
    disallowTransferToParent: true,
    disallowTransferToPeers: true,
    generateContentConfig: {
      temperature: 0.7,
      maxOutputTokens: 8192,
    },
    afterModelCallback: options?.afterModelCallback,
  });
}

/**
 * Agent 2: Topic formatter.
 * Takes the research notes and formats them into a structured JSON array.
 * Has outputSchema for guaranteed JSON output. No tools.
 */
export function createTopicFormatterAgent(options?: {
  afterModelCallback?: AfterModelCallback;
  model?: BaseLlm;
  numberOfTopics?: number;
  existingTopics?: string[];
  validPlatforms?: string[];
}) {
  const numberOfTopics = options?.numberOfTopics || 10;
  const existingTopicsBlock = options?.existingTopics && options.existingTopics.length > 0
    ? `\n\nEXISTING TOPICS TO AVOID (do NOT repeat these or generate very similar ones):\n${options.existingTopics.map((t, i) => `${i + 1}. ${t}`).join('\n')}`
    : '';
  const platformsBlock = options?.validPlatforms && options.validPlatforms.length > 0
    ? `\n\nVALID PLATFORM NAMES (use ONLY these exact lowercase strings in suggestedPlatforms):\n${options.validPlatforms.join(', ')}`
    : '';

  return new LlmAgent({
    name: 'TopicFormatterAgent',
    description: 'Formats researched topic ideas into structured JSON',
    model: options?.model,
    instruction: `You are a data formatter. Convert the researched topic ideas into a JSON array.

RESEARCH NOTES:
{${BRIEF_RESEARCH}}

LANGUAGE:
{${PLAN_LANGUAGE}}
${existingTopicsBlock}
${platformsBlock}

STRICT RULES FOR EACH TOPIC:
1. "description" MUST start with an action verb (Share/Compartir, List/Listar, Ask/Preguntar, Reveal/Revelar, Compare/Comparar, Show/Mostrar, Present/Presentar, Highlight/Destacar, Explain/Explicar, Create/Crear).
2. "description" describes ONE SINGLE POST, not a campaign or strategy.
3. BANNED phrases in description (any language): "This campaign", "Esta campaña", "This proposal", "Esta propuesta", "El objetivo", "Se centrará", "Posicionaremos", "Enfoque en", "Campaña que", "Se enfocará en", "Campaña educativa", "Campaña directa".
4. "title" must be 3-8 words, specific to one post.
5. "suggestedPlatforms" must ONLY contain lowercase platform names from the valid list.
Convert each researched topic idea into a JSON object with these exact fields:
- "id": "topic-1", "topic-2", etc.
- "title": the topic title (3-8 words)
- "description": 1-2 sentences starting with an action verb
- "contentType": one of "educational", "storytelling", "engagement", "promotional", "thought-leadership"
- "suggestedPlatforms": array of lowercase platform names
- "suggestedGoal": primary goal (e.g., "Brand Awareness", "Engagement", "Lead Generation", "Education", "Community Building")
- "suggestedVoice": tone (e.g., "Professional", "Conversational", "Inspiring", "Educational", "Playful")
- "tags": 2-4 relevant tags
- "dataSource": the supporting data point with source name

Output exactly ${numberOfTopics} topics. ALL text in the specified language.`,
    outputKey: TOPIC_PROPOSALS,
    disallowTransferToParent: true,
    disallowTransferToPeers: true,
    outputSchema: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          id: { type: 'STRING' },
          title: { type: 'STRING' },
          description: { type: 'STRING' },
          contentType: {
            type: 'STRING',
            enum: ['educational', 'storytelling', 'engagement', 'promotional', 'thought-leadership'],
          },
          suggestedPlatforms: { type: 'ARRAY', items: { type: 'STRING' } },
          suggestedGoal: { type: 'STRING' },
          suggestedVoice: { type: 'STRING' },
          tags: { type: 'ARRAY', items: { type: 'STRING' } },
          dataSource: { type: 'STRING' },
        },
        required: ['id', 'title', 'description', 'contentType', 'suggestedPlatforms', 'suggestedGoal', 'suggestedVoice', 'tags', 'dataSource'],
      },
    },
    generateContentConfig: {
      temperature: 0.3,
      maxOutputTokens: 8192,
    },
    afterModelCallback: options?.afterModelCallback,
  });
}
