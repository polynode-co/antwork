import { LlmAgent } from '@google/adk';
import type { AfterModelCallback, BaseLlm } from '@google/adk';
import { TOPIC_PROPOSALS } from './types';

/**
 * Topic Formatter Agent.
 * Takes merged research from both agents and formats into structured JSON array.
 *
 * The instruction contains rules/format only.
 * The research data goes in the user message.
 */
export function createTopicFormatterAgent(options: {
  afterModelCallback?: AfterModelCallback;
  model?: BaseLlm;
  numberOfTopics: number;
  existingTopics?: string[];
  validPlatforms?: string[];
}) {
  const { numberOfTopics } = options;
  const existingTopicsBlock = options.existingTopics && options.existingTopics.length > 0
    ? `\n\nEXISTING TOPICS TO AVOID (do NOT repeat these or generate very similar ones):\n${options.existingTopics.map((t, i) => `${i + 1}. ${t}`).join('\n')}`
    : '';
  const platformsBlock = options.validPlatforms && options.validPlatforms.length > 0
    ? `\nVALID PLATFORM NAMES (use ONLY these exact lowercase strings in suggestedPlatforms): ${options.validPlatforms.join(', ')}`
    : '';

  return new LlmAgent({
    name: 'TopicFormatterAgent',
    description: 'Formats researched topic ideas into structured JSON',
    model: options.model,
    instruction: `You are a data formatter. Convert the researched topic ideas from the user message into a JSON array.

RULES:
1. "description" MUST start with an action verb.
2. "description" describes ONE SINGLE POST, not a campaign or strategy.
3. "title" must be 3-8 words, specific to one post.
4. NEVER use placeholder brackets like [Product Name], [Industry], [Company Name]. Use the actual specific terms from the research notes.
5. Topics from VALUE-ONLY sections must NOT contain ANY brand name, product name, or CTA.
6. Only topics from PROMOTIONAL sections may mention the brand.
7. Preserve specific brand names and product names from the research, but keep descriptions concise — do NOT include lengthy explanations or statistics in the description field (save those for dataSource).
${platformsBlock}${existingTopicsBlock}

JSON SCHEMA — each object must have:
- "id": "topic-1", "topic-2", etc.
- "title": 3-8 word title
- "description": 1-2 SHORT sentences starting with action verb (max 30 words total, be concise)
- "contentType": "educational" | "storytelling" | "engagement" | "promotional" | "thought-leadership"
- "suggestedPlatforms": array of lowercase platform names
- "suggestedGoal": e.g. "Brand Awareness", "Engagement", "Lead Generation", "Education"
- "suggestedVoice": e.g. "Professional", "Conversational", "Inspiring", "Educational"
- "tags": 2-4 relevant tags
- "dataSource": supporting data point with source name

Output exactly ${numberOfTopics} topics. ALL text in the same language as the research notes.`,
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
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any,
    generateContentConfig: {
      temperature: 0.3,
      maxOutputTokens: 8192,
    },
    afterModelCallback: options.afterModelCallback,
  });
}
