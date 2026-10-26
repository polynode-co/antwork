/**
 * How an @mention in a post's text behaves on each platform, from
 * `platform-rules.json` (`mentions`), which the agent service mirrors.
 *
 * - `handle`: the platform links `@handle` in the text by itself, and
 *   notifies the account (X, Threads, Instagram captions, TikTok video
 *   captions, YouTube descriptions).
 * - `tagged`: the text alone never links; the post must carry the entity
 *   (LinkedIn: a URN + exact name in `userTags`, see linkedin/mentions.ts).
 * - `none`: publishes as plain text. Facebook links a Page only through
 *   Meta's "Page Mentioning" feature, which needs its own permission from Meta's
 *   App Review;
 *   Pinterest has no mentions.
 *
 * Instagram also refuses a caption with more than 20 @mentions.
 */

import rules from './platform-rules.json';
import type { Platform } from './text-validations';

export type MentionLinking = 'handle' | 'tagged' | 'none';

interface MentionRule {
  links: MentionLinking;
  maxPerPost?: number;
}

const MENTION_RULES = rules.mentions as Record<Platform, MentionRule>;

export function mentionLinking(platform: string): MentionLinking {
  return MENTION_RULES[platform as Platform]?.links ?? 'none';
}

/** The `@handle`s in the text, in order, not counting email addresses. */
export function findMentions(text: string | null | undefined): string[] {
  return (text ?? '').match(/(?<![\p{L}\p{N}_.])@[\p{L}\p{N}_][\p{L}\p{N}_.]*/gu) ?? [];
}

export function countMentions(text: string | null | undefined): number {
  return findMentions(text).length;
}

export interface MentionLimitProblem {
  limit: number;
  count: number;
}

/** Null when the platform accepts this many mentions. */
export function mentionLimitProblem(platform: string, text: string | null | undefined): MentionLimitProblem | null {
  const limit = MENTION_RULES[platform as Platform]?.maxPerPost;
  if (!limit) return null;
  const count = countMentions(text);
  return count > limit ? { limit, count } : null;
}

export function mentionLimitMessage(problem: MentionLimitProblem): string {
  return `Instagram allows ${problem.limit} @mentions per caption and this one has ${problem.count}.`;
}
