/**
 * Platform Optimization Rules
 * Shared tone, hashtag, and tips guidelines per social media platform.
 * Used by both optimize-for-platforms and generate-text routes.
 */

export const PLATFORM_RULES: Record<string, { tone: string; hashtagCount: string; tips: string }> = {
  x: {
    tone: 'Concise, punchy, and attention-grabbing',
    hashtagCount: '1-2 strategic hashtags',
    tips: 'Use short sentences, create urgency, ask questions for engagement. Every character counts.'
  },
  linkedin: {
    tone: 'Professional, insightful, and thought-leading',
    hashtagCount: '3-5 relevant professional hashtags',
    tips: 'Start with a hook, use line breaks for readability, include a clear call to action. Share insights and add value.'
  },
  instagram: {
    tone: 'Visual-first, relatable, and authentic',
    hashtagCount: '10-15 relevant hashtags (can be placed at the end)',
    tips: 'Write captions that complement visuals, use emojis naturally, encourage saves and shares.'
  },
  tiktok: {
    tone: 'Casual, trendy, and energetic',
    hashtagCount: '3-5 trending hashtags',
    tips: 'Use trending phrases, be conversational, hook viewers immediately. Keep it fun and relatable.'
  },
  facebook: {
    tone: 'Engaging, conversational, and community-focused',
    hashtagCount: '1-3 hashtags (optional)',
    tips: 'Tell stories, ask questions, encourage comments and shares. Create content worth discussing.'
  },
  pinterest: {
    tone: 'Descriptive, SEO-optimized, and inspiring',
    hashtagCount: '5-10 searchable hashtags',
    tips: 'Focus on keywords, be specific about what the content offers, include clear calls to action for saves.'
  },
  threads: {
    tone: 'Conversational, authentic, and community-driven',
    hashtagCount: '1-3 hashtags',
    tips: 'Be genuine, join conversations, keep it casual yet meaningful.'
  },
  youtube: {
    tone: 'Descriptive, keyword-rich, and informative',
    hashtagCount: '3-5 hashtags',
    tips: 'Use keywords for SEO, clearly describe what viewers will learn or experience, include timestamps if relevant.'
  }
};
