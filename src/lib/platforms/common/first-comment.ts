/**
 * The first comment: an optional comment the publisher posts on a post right
 * after it goes live, usually to hold links or hashtags out of the caption.
 *
 * Stored per account as `platformMetadata[accountId].firstComment`, next to the
 * other per-account settings. The outcome lands on the post as
 * `firstCommentStatus`. The post counts as published whatever happens here: a
 * comment that fails is recorded, never turned into a failed publish.
 *
 * Facebook Pages and LinkedIn (personal and organization) only. Instagram needs
 * `instagram_business_manage_comments`, which the connect does not ask for.
 *
 * The limits live here rather than in `config/platform-rules.json`, because
 * that file is mirrored into agent-service and the agent never sees this field.
 * Neither platform documents a comment limit in its API reference; these are
 * the limits their own comment boxes enforce.
 */
import type { SocialAccount } from '@/types/database';
import { commentOnLinkedIn } from '../linkedin/commenter';
import { commentOnFacebook } from '../facebook/commenter';
import { tagOwnLinks } from '@/lib/social-utm';

export const FIRST_COMMENT_MAX = {
  linkedin: 1250,
  facebook: 8000,
} as const;

export type FirstCommentPlatform = keyof typeof FIRST_COMMENT_MAX;

/**
 * Built, but switched off until the platform grants what commenting needs.
 * Commenting as a Page takes `pages_manage_engagement`, which the Facebook
 * connect flow does not request yet, so every comment would fail as
 * `missing_permission`. Remove an entry once its permission is requested,
 * approved and users have reconnected.
 */
const AWAITING_PERMISSION: readonly string[] = ['facebook'];

export function supportsFirstComment(platform: string): platform is FirstCommentPlatform {
  return Object.prototype.hasOwnProperty.call(FIRST_COMMENT_MAX, platform) && !AWAITING_PERMISSION.includes(platform);
}

/** This account's first comment, trimmed, or undefined when none was set. */
export function firstCommentFor(platformMetadata: unknown, accountId: string | undefined): string | undefined {
  if (!accountId || !platformMetadata || typeof platformMetadata !== 'object') return undefined;
  const entry = (platformMetadata as Record<string, unknown>)[accountId];
  if (!entry || typeof entry !== 'object') return undefined;
  const text = (entry as { firstComment?: unknown }).firstComment;
  return typeof text === 'string' && text.trim() ? text.trim() : undefined;
}

/** True when the comment is longer than the platform takes. */
export function firstCommentTooLong(platform: string, text: string): boolean {
  return supportsFirstComment(platform) && text.trim().length > FIRST_COMMENT_MAX[platform];
}

/**
 * Own-domain links tagged with UTMs, same rule as post text. Fails open: if
 * tagging would push the comment past the limit, it ships as written.
 */
export function tagFirstComment(
  platform: FirstCommentPlatform,
  text: string,
  opts: { website?: string; campaignId?: string },
): string {
  const tagged = tagOwnLinks(text, { platform, ...opts });
  return tagged.length <= FIRST_COMMENT_MAX[platform] ? tagged : text;
}

export type FirstCommentFailure =
  /** The token lacks the comment scope (LinkedIn *_social_feed, Facebook pages_manage_engagement). */
  | 'missing_permission'
  /** The platform answered with some other refusal. */
  | 'platform_rejected'
  /** Longer than the platform takes. The composer blocks this; MCP and old drafts do not. */
  | 'too_long'
  /** The publisher returned no id to comment on. */
  | 'no_post_id'
  /** Not an HTTP answer from the platform: a defect on our side. */
  | 'unexpected';

export type FirstCommentOutcome =
  | { status: 'posted'; commentId?: string }
  | { status: 'skipped'; reason: 'story' }
  | { status: 'failed'; reason: FirstCommentFailure; errorMessage: string };

/** What the post card and post details show the author when the comment failed. */
export function firstCommentFailureMessage(platform: FirstCommentPlatform, reason: FirstCommentFailure): string {
  const name = platform === 'linkedin' ? 'LinkedIn' : 'Facebook';
  switch (reason) {
    case 'missing_permission':
      return platform === 'linkedin'
        ? 'The post went out, but LinkedIn refused the first comment: this account was connected before Antwork could comment. Reconnect it to allow comments.'
        : 'The post went out, but Facebook refused the first comment: Antwork does not have permission to comment as this Page.';
    case 'too_long':
      return `The post went out, but the first comment is over ${name}'s ${FIRST_COMMENT_MAX[platform]}-character limit, so it was not posted.`;
    case 'no_post_id':
      return `The post went out, but ${name} returned no post id to comment on.`;
    default:
      return `The post went out, but ${name} refused the first comment.`;
  }
}

function classify(error: unknown): Exclude<FirstCommentFailure, 'too_long' | 'no_post_id'> {
  const message = error instanceof Error ? error.message : String(error);
  // Both commenters put the HTTP status in parentheses.
  const status = Number(message.match(/comment failed \((\d{3})\)/)?.[1]);
  if (!status) return 'unexpected';
  if (status === 401 || status === 403) return 'missing_permission';
  return 'platform_rejected';
}

/**
 * Post the first comment. Never throws: the publish already succeeded, and
 * nothing that happens here may undo that.
 */
export async function postFirstComment(
  platform: FirstCommentPlatform,
  account: SocialAccount,
  publishedPostId: string | undefined,
  text: string,
): Promise<FirstCommentOutcome> {
  const fail = (reason: FirstCommentFailure): FirstCommentOutcome => ({
    status: 'failed',
    reason,
    errorMessage: firstCommentFailureMessage(platform, reason),
  });

  if (!publishedPostId) return fail('no_post_id');
  if (firstCommentTooLong(platform, text)) return fail('too_long');

  try {
    const result =
      platform === 'linkedin'
        ? await commentOnLinkedIn(account, publishedPostId, text)
        : await commentOnFacebook(account, publishedPostId, text);
    return { status: 'posted', commentId: result.commentId };
  } catch (error) {
    // error-reporting: log-only — the caller records the outcome on the post
    // and emits `first_comment_failed`; a refused comment is a product
    // outcome, not a defect.
    console.warn(`[first-comment] ${platform} comment on ${publishedPostId} failed:`, error);
    return fail(classify(error));
  }
}
