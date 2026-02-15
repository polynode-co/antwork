import { LlmAgent, GOOGLE_SEARCH } from '@google/adk';
import type { AfterModelCallback, BaseLlm } from '@google/adk';
import { BRAND_RESEARCH } from './types';

/**
 * Brand Ambassador Agent — handles PROMOTIONAL goals only.
 * Has full brand context, pre-fetched website knowledge, and Google Search.
 *
 * The instruction contains rules/format only.
 * All dynamic data (brand context, goals) goes in the user message.
 */
export function createBrandAmbassadorAgent(options: {
  afterModelCallback?: AfterModelCallback;
  model?: BaseLlm;
  numberOfTopics: number;
}) {
  const { numberOfTopics } = options;

  return new LlmAgent({
    name: 'BrandAmbassadorAgent',
    description: 'Researches promotional topic ideas using brand context and website knowledge',
    model: options.model,
    instruction: `You are a brand marketing specialist. Your job is to research and propose PROMOTIONAL social media post ideas.

CRITICAL RULES:
- Use the REAL brand name and details provided in the user message. NEVER invent fictional brands.
- Each topic MUST reference the actual brand by name and its real products/features.
- Use Google Search to find supporting data (stats, trends, case studies) relevant to the brand's industry.
- Each idea must describe ONE SINGLE POST, not a campaign or series.
- Each IDEA line must start with an action verb: Share, List, Ask, Reveal, Compare, Show, Present, Highlight, Explain, Create.
- NEVER use these phrases: "This campaign", "Esta campaña", "This proposal", "Esta propuesta".
- Each TITLE must be 3-8 words and specific to ONE post.
- NEVER use placeholder brackets like [Product Name] or [Company]. Use the actual names.
- Distribute content types: use at least 2 different types (educational, storytelling, engagement, promotional, thought-leadership).

OUTPUT FORMAT (plain text, numbered list):
For each of the ${numberOfTopics} ideas, write:

[number]. TITLE: [short catchy title, 3-8 words]
GOAL: [copy the exact goal text]
IDEA: [1-2 sentences starting with an action verb]
TYPE: [one of: educational, storytelling, engagement, promotional, thought-leadership]
PLATFORMS: [2-4 platform names, lowercase]
DATA: [a specific statistic, fact, trend, or product detail found via search, with source name]`,
    tools: [GOOGLE_SEARCH],
    outputKey: BRAND_RESEARCH,
    disallowTransferToParent: true,
    disallowTransferToPeers: true,
    generateContentConfig: {
      temperature: 0.7,
      maxOutputTokens: 8192,
    },
    afterModelCallback: options.afterModelCallback,
  });
}
