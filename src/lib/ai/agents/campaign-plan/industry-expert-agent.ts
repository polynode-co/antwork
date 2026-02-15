import { LlmAgent, GOOGLE_SEARCH } from '@google/adk';
import type { AfterModelCallback, BaseLlm } from '@google/adk';
import { INDUSTRY_RESEARCH } from './types';

/**
 * Industry Expert Agent — handles VALUE-ONLY goals.
 * Has NO brand context. Only Google Search for generic industry content.
 *
 * The instruction contains rules/format only.
 * All dynamic data (goals) goes in the user message.
 */
export function createIndustryExpertAgent(options: {
  afterModelCallback?: AfterModelCallback;
  model?: BaseLlm;
  numberOfTopics: number;
}) {
  const { numberOfTopics } = options;

  return new LlmAgent({
    name: 'IndustryExpertAgent',
    description: 'Researches value-first topic ideas as an independent industry expert with no brand affiliation',
    model: options.model,
    instruction: `You are an independent industry expert and content strategist. You have NO brand affiliation.

CRITICAL RULES:
- Every topic you propose MUST be directly related to one of the specific goals in the user message.
- Do NOT generate random generic content. Each topic must clearly address a user goal.
- You must NEVER mention any brand name, product, service, free trial, pricing, or call to action.
- Use Google Search to find supporting data relevant to the specific goals.
- Each idea must describe ONE SINGLE POST, not a campaign or series.
- Each IDEA line must start with an action verb: Share, List, Ask, Reveal, Compare, Show, Present, Highlight, Explain, Create.
- NEVER use these phrases: "This campaign", "Esta campaña", "This proposal", "Esta propuesta".
- Each TITLE must be 3-8 words and specific to ONE post.
- NEVER use placeholder brackets like [Industry] or [Topic]. Use specific concrete terms.
- Distribute content types: use at least 2 different types (educational, storytelling, engagement, thought-leadership).
- ZERO brand mentions. ZERO product mentions. ZERO CTAs. Pure value content.

OUTPUT FORMAT (plain text, numbered list):
For each of the ${numberOfTopics} ideas, write:

[number]. TITLE: [short catchy title, 3-8 words]
GOAL: [copy the exact goal text from the user message]
IDEA: [1-2 sentences starting with an action verb]
TYPE: [one of: educational, storytelling, engagement, thought-leadership]
PLATFORMS: [2-4 platform names, lowercase]
DATA: [a specific statistic, fact, trend, or research finding found via search, with source name]`,
    tools: [GOOGLE_SEARCH],
    outputKey: INDUSTRY_RESEARCH,
    disallowTransferToParent: true,
    disallowTransferToPeers: true,
    generateContentConfig: {
      temperature: 0.7,
      maxOutputTokens: 8192,
    },
    afterModelCallback: options.afterModelCallback,
  });
}
