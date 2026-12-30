import type { SocialAccount } from '@/types/database';
import { linkedinComments } from '@/lib/platforms/linkedin/comments';
import { isStoryPublish } from '@/lib/platforms/common/media-specs';
import {
  firstCommentMax,
  supportsFirstComment,
  type FirstCommentFailure,
  type FirstCommentOutcome,
} from '@/lib/platforms/common/first-comment';
import { reportServerError } from '@/lib/server-error-reporting';
import { commentSupportFor } from './registry';
import { isCommentsPlatformError, type CommentsAdapter } from './types';

/**
 * Posting the first comment (`src/lib/platforms/common/first-comment.ts`)
 * once the post is live, through the same adapters `reply_to_comment` uses.
 *
 * Who can take one is the comments registry's reply rule (a top-level reply
 * to the post), with one widening: LinkedIn personal profiles. LinkedIn does
 * not let a new app read a member's comments, so the registry marks them
 * unsupported for reading and replying, but writing one on the member's own
 * post works with `w_member_social_feed`, which the connect request carries.
 */

const NAMES: Record<string, string> = {
  linkedin: 'LinkedIn',
  facebook: 'Facebook',
  instagram: 'Instagram',
  threads: 'Threads',
  youtube: 'YouTube',
  bluesky: 'Bluesky',
  mastodon: 'Mastodon',
};

function nameOf(platform: string): string {
  return NAMES[platform] ?? platform;
}

export function firstCommentFailureMessage(platform: string, reason: FirstCommentFailure): string {
  const name = nameOf(platform);
  switch (reason) {
    case 'missing_permission':
      return `The post went out, but ${name} refused the first comment: reconnect the account to let Antwork comment.`;
    case 'too_long':
      return `The post went out, but the first comment is over ${name}'s ${firstCommentMax(platform)}-character limit, so it was not posted.`;
    case 'no_post_id':
      return `The post went out, but ${name} returned no post id to comment on.`;
    case 'not_ready':
      return `The post went out, but ${name} was still processing it and did not take the first comment. Paste it as a comment on the post.`;
    case 'unexpected':
      return 'The post went out, but the first comment could not be sent.';
    default:
      return `The post went out, but ${name} refused the first comment.`;
  }
}

type Commenter = { adapter: CommentsAdapter } | { skip: string } | { fail: 'missing_permission' };

/** The adapter that can comment as this account on its own post, or why not. */
export function firstCommentCommenter(platform: string, account: Pick<SocialAccount, 'accountType'> & Partial<SocialAccount>): Commenter {
  if (!supportsFirstComment(platform)) return { skip: `${nameOf(platform)} takes no first comment.` };
  if (platform === 'linkedin') return { adapter: linkedinComments };
  const support = commentSupportFor(platform, account);
  if (support.reply.ok) {
    return support.topLevelReply && support.adapter?.replyToComment
      ? { adapter: support.adapter }
      : { skip: `${nameOf(platform)} does not let Antwork comment on this account's posts yet.` };
  }
  if ('reconnect' in support.reply) return { fail: 'missing_permission' };
  return { skip: support.reply.message };
}

/**
 * Whether the publish would fail this account's first comment with
 * `missing_permission`, known before it goes out: the grant recorded at
 * connect (Instagram's `grantedPermissions`) lacks the comment permission, and
 * a reconnect would grant it (#3371). An account no reconnect can help (Unified
 * Login Instagram, #3283) is never this: the registry answers it as not
 * available, and the publish skips the comment.
 */
export function firstCommentNeedsReconnect(
  platform: string,
  account: Pick<SocialAccount, 'accountType'> & Partial<SocialAccount>,
): boolean {
  return 'fail' in firstCommentCommenter(platform, account);
}

/** Said to an AI or an API caller who sets a first comment on such an account. The setting is kept. */
export function firstCommentReconnectNote(platform: string): string {
  const name = nameOf(platform);
  return (
    `firstComment was saved, but ${name} will refuse it on this account: the account was connected before Antwork asked ${name} ` +
    'for permission to comment. The post itself publishes as usual. Tell the user once, with the reconnectUrl: reconnecting ' +
    'the account lets the first comment post.'
  );
}

/**
 * Said to an AI or an API caller who sets a first comment where Antwork cannot
 * comment for this account and no reconnect changes that: the publish would
 * skip it as `unsupported`. Null when the publish would try it, or when a
 * reconnect fixes it (`firstCommentNeedsReconnect`). The setting is kept.
 */
export function firstCommentUnavailableNote(
  platform: string,
  account: Pick<SocialAccount, 'accountType'> & Partial<SocialAccount>,
): string | null {
  if (!supportsFirstComment(platform) || !('skip' in firstCommentCommenter(platform, account))) return null;
  const name = nameOf(platform);
  return (
    `firstComment was saved, but it will not be posted: commenting on ${name} needs a permission Antwork does not ask for on ` +
    'this account yet, so neither a reconnect nor a plan change makes it post. The post itself publishes as usual. Once it is live, ' +
    `the comment can be added by hand in ${platform === 'youtube' ? 'YouTube Studio' : `the ${name} app`}.`
  );
}

/**
 * Waits, in seconds, before each new try when the network answers "no such
 * post" to a post it has just published. LinkedIn does not show a video post
 * to the comments API until it has processed the video, and answers 404 until
 * then. About four minutes in all, well inside the publish request's timeout.
 */
export const NOT_READY_RETRY_DELAYS_SECONDS: Record<string, readonly number[]> = {
  linkedin: [10, 20, 30, 60, 60, 60],
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Post the first comment. Never throws: the publish already succeeded, and
 * nothing here may undo that.
 */
export async function postFirstComment(input: {
  platform: string;
  account: SocialAccount;
  platformPostId: string | undefined;
  text: string;
  publishType?: unknown;
  /** Tests pass a stub, so the waits for a post still processing take no time. */
  wait?: (ms: number) => Promise<void>;
}): Promise<FirstCommentOutcome> {
  const { platform, account, platformPostId, text, publishType, wait = sleep } = input;
  const fail = (reason: FirstCommentFailure): FirstCommentOutcome => ({
    status: 'failed',
    reason,
    message: firstCommentFailureMessage(platform, reason),
  });

  if (isStoryPublish(platform, publishType)) {
    return { status: 'skipped', reason: 'story', message: 'A story has no comments, so the first comment was not posted.' };
  }
  const commenter = firstCommentCommenter(platform, account);
  if ('skip' in commenter) return { status: 'skipped', reason: 'unsupported', message: commenter.skip };
  if ('fail' in commenter) return fail(commenter.fail);
  if (!platformPostId) return fail('no_post_id');
  const max = firstCommentMax(platform);
  // Code points, as the settings check counts them (`draft-input.ts`).
  if (max !== undefined && Array.from(text).length > max) return fail('too_long');

  const delays = NOT_READY_RETRY_DELAYS_SECONDS[platform] ?? [];
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        const comment = await commenter.adapter.replyToComment!(account, platformPostId, null, text);
        return { status: 'posted', ...(comment.id ? { commentId: comment.id } : {}) };
      } catch (error) {
        // error-reporting: log-only — a 404 on a post still processing is waited out;
        // anything else goes to the outer catch, and a last 404 is recorded as `not_ready`.
        if (!isCommentsPlatformError(error) || error.kind !== 'not_found') throw error;
        if (attempt >= delays.length) {
          console.warn(`[first-comment] ${platform} post ${platformPostId} was still not commentable:`, error);
          return fail(delays.length > 0 ? 'not_ready' : 'platform_rejected');
        }
        await wait(delays[attempt] * 1000);
      }
    }
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    if (isCommentsPlatformError(error) || timedOut) {
      // error-reporting: log-only — a network's refusal is a product outcome; the
      // caller records it on the post and emits `first_comment_failed`.
      console.warn(`[first-comment] ${platform} refused the first comment on ${platformPostId}:`, error);
      const kind = isCommentsPlatformError(error) ? error.kind : 'unavailable';
      return fail(kind === 'auth' || kind === 'permission' ? 'missing_permission' : 'platform_rejected');
    }
    await reportServerError(error, 'publish.first_comment', { platform });
    return fail('unexpected');
  }
}
