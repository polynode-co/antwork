// State keys for inter-agent communication
export const BRAND_CONTEXT = 'brand_context';
export const PLAN_LANGUAGE = 'plan_language';
export const TOPIC_PROPOSALS = 'topic_proposals';
export const USER_BRIEF = 'user_brief';
export const CAMPAIGN_PLATFORMS = 'campaign_platforms';
export const WEBSITE_KNOWLEDGE = 'website_knowledge';
export const BRAND_RESEARCH = 'brand_research';
export const INDUSTRY_RESEARCH = 'industry_research';
export const BRIEF_RESEARCH = 'brief_research';

export interface BrandContext {
  brandName: string;
  keyMessages: string;
  knowledgeBase?: {
    products?: Array<{
      name: string;
      description: string;
      keyFeatures?: string[];
      pricing?: string;
    }>;
    metrics?: Array<{ description: string }>;
  } | null;
}

export interface TopicProposal {
  id: string;
  title: string;
  description: string;
  contentType: string;
  suggestedPlatforms: string[];
  suggestedGoal: string;
  suggestedVoice: string;
  tags: string[];
  dataSource: string;
}

export interface TopicPipelineInput {
  brandContext: BrandContext;
  /** Rich text description of the brand (name, website, tone, audience, themes, products, etc.) */
  brandDescription: string;
  brief: string;
  platforms: string[];
  numberOfPosts: number;
  startDate: string;
  endDate: string;
  language: string;
  existingTopics?: string[];
  dataStoreId?: string;
  classifiedGoals?: { promotional: string[]; valueOnly: string[] };
  /** When true, generate exactly numberOfPosts topics (no 1.5x inflation) */
  exactCount?: boolean;
}

export interface TopicPipelineResult {
  topics: TopicProposal[];
  totalTokens: { promptTokens: number; outputTokens: number };
}
