import rules from './platform-rules.json';

/**
 * The first comment: an optional comment Antwork posts on a post right after
 * it goes live, usually to keep a link or hashtags out of the caption.
 *
 * Stored per account as `platformMetadata[accountId].firstComment`, the
 * `firstComment` setting in `postSettings` (`platform-rules.json`), so the
 * composer, MCP's `platform_options` and the API's `options` set it the same
 * way. The outcome lands on the post as `firstCommentStatus`. The post counts
 * as published whatever the comment does.
 *
 * Client-safe: no platform calls. Posting it is `src/lib/comments/first-comment.ts`.
 *
 * A paid-plan feature, like reading and replying to comments (`plans.json`
 * `comments`): on Free the setting is kept, and the publish skips it with
 * `paid_plan`, so an upgrade later posts it with nothing to re-enter.
 *
 * X is left out on purpose: a self-reply is a billed X post, and one with a
 * link would get around `x_link_requires_paid`.
 */

type SettingField = { key: string; maxLength?: number };
const FIELDS = rules.postSettings.fields as Record<string, SettingField[]>;

export const FIRST_COMMENT_KEY = 'firstComment';

/** The comment limit on this platform, or undefined when it takes no first comment. */
export function firstCommentMax(platform: string | null | undefined): number | undefined {
  const field = FIELDS[(platform || '').toLowerCase()]?.find((f) => f.key === FIRST_COMMENT_KEY);
  return field?.maxLength;
}

export function supportsFirstComment(platform: string | null | undefined): boolean {
  return firstCommentMax(platform) !== undefined;
}

/** Every platform that takes a first comment, in table order. */
export const FIRST_COMMENT_PLATFORMS: string[] = Object.keys(FIELDS).filter((p) => supportsFirstComment(p));

/** This account's first comment, trimmed, or undefined when none was set. */
export function firstCommentFor(platformMetadata: unknown, accountId: string | null | undefined): string | undefined {
  if (!accountId || !platformMetadata || typeof platformMetadata !== 'object') return undefined;
  const entry = (platformMetadata as Record<string, unknown>)[accountId];
  if (!entry || typeof entry !== 'object') return undefined;
  const text = (entry as Record<string, unknown>)[FIRST_COMMENT_KEY];
  return typeof text === 'string' && text.trim() ? text.trim() : undefined;
}

export type FirstCommentFailure =
  /** The network refused the account's permission to comment: a reconnect fixes it. */
  | 'missing_permission'
  /** The network answered with some other refusal. */
  | 'platform_rejected'
  /**
   * The network still answered "no such post" after every wait: LinkedIn
   * does not show a video post to the comments API until it has processed the
   * video. The user pastes the comment by hand.
   */
  | 'not_ready'
  /** Over the platform's comment limit. The composer and the settings check stop this; an old draft may not. */
  | 'too_long'
  /** The publisher returned no id to comment on. */
  | 'no_post_id'
  /** Not an answer from the network: a defect on our side. */
  | 'unexpected';

export type FirstCommentSkip =
  /** A story has no comments. */
  | 'story'
  /** This network, or this account, does not let Antwork comment yet. */
  | 'unsupported'
  /** The workspace owner is on Free: the first comment is part of every paid plan, like comment replies. */
  | 'paid_plan';

/** What happened to the first comment, written on the post by the publish route. */
export type FirstCommentOutcome =
  | { status: 'posted'; commentId?: string }
  | { status: 'skipped'; reason: FirstCommentSkip; message: string }
  | { status: 'failed'; reason: FirstCommentFailure; message: string };

/** Written on a post published on Free with a first comment set (`paid_plan`). */
export const FIRST_COMMENT_PAID_PLAN_MESSAGE =
  "The post went out without its first comment: first comments are part of every paid plan, and this workspace's owner is on Free. Upgrading posts it on the next post that has one.";

/** Said to an AI or an API caller who sets a first comment on Free. The setting is kept. */
export const FIRST_COMMENT_PAID_PLAN_NOTE =
  "firstComment was saved, but it will not be posted while this workspace's owner is on Free: first comments are part of every paid plan, like comment replies. The post itself publishes as usual. Tell the user once, with the upgradeUrl.";
