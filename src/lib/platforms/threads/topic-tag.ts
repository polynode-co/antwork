/**
 * A Threads post's topic: Threads' `topic_tag`, set on the post's container
 * when it is published (`POST /me/threads`), and shown on the post as its
 * topic. One per post; spaces allowed ("Coffee Threads"); 1-50 characters, no
 * periods or ampersands (Threads API, Posts). It is a post setting like the
 * reply control: `platformMetadata[accountId].topicTag`, the `topicTag` field
 * of `postSettings` (`platform-rules.json`), which the composer, MCP's
 * `platform_options` and the API's `options` all set.
 *
 * Threads takes no hashtags in the text the way other networks do: a draft's
 * single hashtag becomes its topic instead (`fold-hashtags.ts`).
 *
 * Client-safe: no platform calls.
 */

export const TOPIC_TAG_KEY = 'topicTag';
export const TOPIC_TAG_MAX = 50;

/** As stored: no leading `#`, whitespace runs as one space, trimmed. */
export function normalizeTopicTag(value: string): string {
  return value.replace(/^\s*#+/, '').replace(/\s+/g, ' ').trim();
}

/** Why Threads would refuse this topic, or null. Checked on the normalized value. */
export function topicTagProblem(value: string): string | null {
  const tag = normalizeTopicTag(value);
  if (!tag) return null;
  const length = Array.from(tag).length;
  if (length > TOPIC_TAG_MAX) return `is ${length} characters; the limit is ${TOPIC_TAG_MAX}.`;
  if (/[.&]/.test(tag)) return 'cannot contain a period (.) or an ampersand (&).';
  return null;
}

/** A value Threads accepts as the topic, normalized, or undefined. */
export function validTopicTag(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const tag = normalizeTopicTag(value);
  return tag && !topicTagProblem(tag) ? tag : undefined;
}

/** This account's topic, or undefined when the post has none. */
export function topicTagFor(platformMetadata: unknown, accountId: string | null | undefined): string | undefined {
  if (!accountId || !platformMetadata || typeof platformMetadata !== 'object') return undefined;
  const entry = (platformMetadata as Record<string, unknown>)[accountId];
  if (!entry || typeof entry !== 'object') return undefined;
  return validTopicTag((entry as Record<string, unknown>)[TOPIC_TAG_KEY]);
}
