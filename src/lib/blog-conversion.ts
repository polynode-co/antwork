/**
 * The product step every blog post leads to: which platform and topic a post
 * is about, and from that which `/automate` pages its "Do this with your AI"
 * box, its product links and its scheduling demo point at.
 *
 * Front matter `platform` (a platform id such as `instagram`) and `topic`
 * (one of `POST_TOPICS`) say it outright; without them both are read off the
 * post's tags, so a post written before these fields existed still gets the
 * right pages.
 */

import { AUTOMATION_MATRIX, automationSlug, automationTopicForTags, getPlatformFacts, hasAutomationLeafPage, type AutomationLocale } from '@/lib/automation-pages';
import { MCP_CLIENTS, type McpClientId } from '@/lib/mcp-install';
import { hasSocialsPage, socialsPath } from '@/components/socials/socials-content';
import type { Platform } from '@/lib/platforms/common/text-validations';
import type { BlogPost } from '@/lib/blog-shared';

/**
 * What a post is about, for the product step:
 * - `timing`: when to post (best-time studies).
 * - `scheduling`: how to schedule or plan posts.
 * - `growth`: views, followers, reach.
 * - `automation`: AI agents, MCP, posting from an AI.
 * - `strategy`: everything else (brand, analytics, tools); no scheduling demo.
 */
export type PostTopic = 'timing' | 'scheduling' | 'growth' | 'automation' | 'strategy';
export const POST_TOPICS: readonly PostTopic[] = ['timing', 'scheduling', 'growth', 'automation', 'strategy'];

/**
 * Posts whose page must not change before a date, because they are being
 * measured as they are. The layout leaves out its conversion components on
 * these until the day named; from that day they get them like every other post.
 */
export const CONVERSION_HOLDS: ReadonlyArray<{ until: string; locale: string; slug: string }> = [
  { until: '2026-12-22', locale: 'en', slug: 'best-time-to-post-on-instagram' },
  { until: '2026-12-22', locale: 'en', slug: 'best-time-to-post-on-youtube' },
  { until: '2026-12-22', locale: 'en', slug: 'instagram-reels-vs-posts' },
  { until: '2026-12-22', locale: 'es', slug: 'mejor-hora-para-publicar-en-instagram' },
  { until: '2026-12-22', locale: 'es', slug: 'mejor-dia-y-hora-para-subir-videos-a-youtube' },
  { until: '2026-12-22', locale: 'es', slug: 'reels-vs-publicaciones-de-instagram' },
];

export function isConversionHeld(slug: string, locale: string, now: Date = new Date()): boolean {
  return CONVERSION_HOLDS.some((h) => h.slug === slug && h.locale === locale && now < new Date(`${h.until}T00:00:00Z`));
}

/** Platforms a post can be about: the ones the `/automate` clients can post to. */
const POST_PLATFORMS = new Set<string>(AUTOMATION_MATRIX.map((p) => p.platform));

/** A tag's first word, as a platform id ("YouTube Shorts" → youtube, "Twitter" → x). */
function platformOfTag(tag: string): Platform | null {
  const word = tag.trim().toLowerCase().split(/\s+/)[0] ?? '';
  const id = word === 'twitter' ? 'x' : word;
  return POST_PLATFORMS.has(id) ? (id as Platform) : null;
}

/** The platform a post is about: front matter `platform`, else its first platform tag, else null. */
export function postPlatform(post: Pick<BlogPost, 'platform' | 'tags'>): Platform | null {
  if (post.platform && POST_PLATFORMS.has(post.platform)) return post.platform as Platform;
  for (const tag of post.tags) {
    const p = platformOfTag(tag);
    if (p) return p;
  }
  return null;
}

const TOPIC_TAGS: ReadonlyArray<[PostTopic, RegExp]> = [
  ['timing', /best time|mejor (d[ií]a|hora)|smart scheduling/i],
  ['scheduling', /schedul|programar|calendar|calendario/i],
  ['growth', /growth|views|followers|crecimiento|visualizaciones|seguidores/i],
  ['automation', /\bai agents?\b|agentes|\bmcp\b|model context protocol|automat|chatgpt|claude/i],
];

/** What a post is about: front matter `topic`, else the first matching tag, else `strategy`. */
export function postTopic(post: Pick<BlogPost, 'topic' | 'tags'>): PostTopic {
  if (post.topic && (POST_TOPICS as readonly string[]).includes(post.topic)) return post.topic as PostTopic;
  for (const [topic, re] of TOPIC_TAGS) if (post.tags.some((t) => re.test(t))) return topic;
  return 'strategy';
}

/** Whether the layout adds the scheduling demo: the post is about posting, timing or a platform. */
export function wantsSchedulingDemo(platform: Platform | null, topic: PostTopic): boolean {
  return platform !== null || topic !== 'strategy';
}

export interface ConversionLink {
  /** The client's display name ("Claude", "ChatGPT"). */
  client: string;
  href: string;
  /** Whether `href` is the client's page for the post's platform, not its hub. */
  leaf: boolean;
}

/**
 * The two AI clients a post points at, the one its tags name first (a post
 * tagged "Claude Code" leads with Claude Code), then Claude and ChatGPT. Each
 * goes to its page for the post's platform where one exists, else its hub.
 */
export function aiClientLinks(post: Pick<BlogPost, 'tags'>, platform: Platform | null): ConversionLink[] {
  const tagged = automationTopicForTags(post.tags);
  const taggedId = tagged ? MCP_CLIENTS.find((c) => c.name === tagged.name)?.id : undefined;
  const order: McpClientId[] = [];
  for (const id of [taggedId, 'claude-desktop', 'chatgpt'] as (McpClientId | undefined)[]) {
    if (id && !order.includes(id)) order.push(id);
  }
  return order.slice(0, 2).map((id) => {
    const leaf = platform !== null && hasAutomationLeafPage(id, platform);
    return {
      client: MCP_CLIENTS.find((c) => c.id === id)!.name,
      href: leaf ? `/automate/${automationSlug(id)}/${platform}` : `/automate/${automationSlug(id)}`,
      leaf,
    };
  });
}

/** Everything the post page needs for its conversion components. */
export interface PostConversion {
  held: boolean;
  platform: Platform | null;
  /** The platform's display name ("Instagram", "X (Twitter)"), when the post has one. */
  platformName?: string;
  topic: PostTopic;
  clients: ConversionLink[];
  /** The platform's `/socials` page, when it has one. */
  socialsHref?: string;
  /** Whether the layout adds the "Do this with your AI" box (the post has no `<AutomateBox>` of its own). */
  aiBox: boolean;
  /** Whether the layout adds the short scheduling demo (the post has none of its own). */
  demo: boolean;
}

export function postConversion(post: BlogPost, locale: string, now: Date = new Date()): PostConversion {
  const platform = postPlatform(post);
  const topic = postTopic(post);
  return {
    held: isConversionHeld(post.slug, locale, now),
    platform,
    platformName: platform ? getPlatformFacts(platform, (locale === 'es' ? 'es' : 'en') as AutomationLocale).displayName : undefined,
    topic,
    clients: aiClientLinks(post, platform),
    socialsHref: platform && hasSocialsPage(platform) ? socialsPath(platform) : undefined,
    aiBox: !post.content.includes('<AutomateBox'),
    demo: wantsSchedulingDemo(platform, topic) && !post.content.includes('<SchedulingDemo'),
  };
}
