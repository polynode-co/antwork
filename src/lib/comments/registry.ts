import type { SocialAccount } from '@/types/database';
import { blueskyComments } from '@/lib/platforms/bluesky/comments';
import { linkedinComments } from '@/lib/platforms/linkedin/comments';
import { mastodonComments } from '@/lib/platforms/mastodon/comments';
import { youtubeComments } from '@/lib/platforms/youtube/comments';
import { X_COMMENTS_CACHE_TTL_MS, xComments } from '@/lib/platforms/x/comments';
import { instagramComments } from '@/lib/platforms/instagram/comments';
import { facebookComments } from '@/lib/platforms/facebook/comments';
import { threadsComments } from '@/lib/platforms/threads/comments';
import {
  FACEBOOK_COMMENTS_READ_SCOPES,
  FACEBOOK_COMMENTS_REPLY_SCOPES,
  THREADS_COMMENTS_READ_SCOPES,
  THREADS_COMMENTS_REPLY_SCOPES,
  instagramCommentsScopesFor,
  metaCommentScopesRequestedFor,
} from '@/lib/socials/meta-comments-scopes';
import { YOUTUBE_REPLY_SCOPES, youtubeRepliesRequestedFor } from '@/lib/socials/youtube-scopes';
import { isStoryPublish } from '@/lib/platforms/common/media-specs';
import type { CommentAbility, CommentSupport, CommentsUnsupportedReason } from './types';

/**
 * What each network lets Antwork do with comments on a published post, and
 * the adapter that does it.
 *
 * Decided 2026-10-28 (Iker): read and reply only, live from the network.
 * First comments (posted automatically at publish) came back on 2026-11-09
 * through these same adapters: `comments/first-comment.ts`.
 * Research behind each row: `capabilities.ts` (`comments_read`).
 *
 * Rollout: step 1 is Mastodon, Bluesky and LinkedIn pages.
 * X is step 2, behind a cost guard: X bills each reply read, so its first
 * page is cached (`cacheTtlMs`, `cache.ts`) and capped at 50; Instagram, Facebook
 * and Threads are step 3, behind a switch per comment scope; YouTube
 * reads and replies are step 4 (`youtube.force-ssl`, which both need).
 *
 * A scope outside the switch lists is asked only of the accounts
 * `scope-review.ts` lists, so everyone else is told it is not available yet, not
 * "reconnect": reconnecting would not grant a scope they are never asked for.
 * Instagram Login comments and Facebook and Threads comment reads are asked of
 * everyone; Facebook and Threads replies answer `meta_reply_permission`, and
 * everything on Unified Login Instagram `meta_comments_permission` (#3283). The switch for Meta is `META_COMMENTS_APPROVED`
 * (`meta-comments-scopes.ts`), for YouTube comments `YOUTUBE_REPLIES_LIVE`
 * (`youtube-scopes.ts`).
 */

const OK: CommentAbility = { ok: true };

const MESSAGES: Record<CommentsUnsupportedReason, string> = {
  coming_soon: 'Comments on this network are coming soon to Antwork.',
  no_comments_api: "This network doesn't share comments with apps, so no post on it has comments Antwork can read or answer.",
  linkedin_personal: "LinkedIn doesn't share comments on personal profiles with apps. Comments work on company pages.",
  discord_webhook: "Antwork posts to Discord through a webhook, which can't read replies.",
  telegram_bot: "Antwork's bot isn't in the channel's discussion group, so it can't read comments.",
  youtube_comments_scope:
    "Reading and replying to YouTube comments needs Google's youtube.force-ssl permission, which Antwork does not ask for yet, " +
    'so it is not available yet and reconnecting the channel will not help. Until then the user can read and answer comments in YouTube Studio.',
  meta_reply_permission:
    "Replying to comments on this network through Antwork is not available yet: Antwork does not ask for the permission it needs yet, so reconnecting will not help. Antwork can read the comments.",
  meta_comments_permission:
    "Reading and replying to comments on this network through Antwork is not available yet: Antwork does not ask for the permission it needs yet, so reconnecting will not help.",
  story:
    'This post went out as a story, and stories have no comments: replies to a story arrive as direct messages. There is nothing to read or reply to here.',
};

function no(reason: CommentsUnsupportedReason, scopes?: string[]): CommentAbility {
  return { ok: false, reason, message: MESSAGES[reason], ...(scopes ? { scopes } : {}) };
}

function unsupported(reason: CommentsUnsupportedReason): CommentSupport {
  const ability = no(reason);
  return { read: ability, reply: ability, topLevelReply: false, adapter: null };
}

const RECONNECT_MESSAGE = 'Reconnect this account to let Antwork read and reply to its comments: it was connected before Antwork asked for that permission.';

type RegistryAccount = Pick<SocialAccount, 'accountType'> &
  Partial<Pick<SocialAccount, 'ownerId' | 'loginType'>> & { grantedPermissions?: unknown };

/**
 * Instagram, Facebook and Threads, by permission: an action is open when the
 * account's owner is asked for the scope it needs (in `META_COMMENTS_APPROVED`,
 * or an account `scope-review.ts` lists); otherwise it is refused as not
 * available yet.
 *
 * Instagram reads and replies with one scope, which depends on how the account
 * was connected: Instagram Login's is asked of everyone, Unified Login's is not, so a
 * Unified Login account refuses both (`meta_comments_permission`) outside the
 * listed accounts. Facebook and Threads read with one and reply with another,
 * and only the read scope is asked of everyone, so outside the listed accounts
 * they read but refuse a reply (`meta_reply_permission`).
 *
 * Instagram records what was granted at connect (`grantedPermissions`), so an
 * account known to lack the scope answers `reconnect_for_comments` before any
 * call; Facebook and Threads store no grant, and Meta's permission error
 * (#10 / #200) says the same thing once the adapter calls.
 */
const META_NAMES = { instagram: 'Instagram', facebook: 'Facebook', threads: 'Threads' } as const;

/**
 * Replying is not available yet, saying why: the permission is not asked of
 * this account, so it does not hold it and reconnecting would not grant
 * it. An AI asked to comment a link under the user's own Threads post
 * got only "coming soon"; this names the permission and the way
 * that works today.
 */
function metaReplyNotAvailable(platform: keyof typeof META_NAMES, scopes: readonly string[]): CommentAbility {
  const name = META_NAMES[platform];
  return {
    ok: false,
    reason: 'meta_reply_permission',
    message:
      `Replying to ${name} comments through Antwork is not available yet: Antwork does not ask for ${scopes.join(', ')} yet, ` +
      `so reconnecting the account will not help. Antwork can read the comments; the user can reply in the ${name} app.`,
    scopes: [...scopes],
  };
}

/**
 * Instagram on Unified Login: its comment permission, `instagram_manage_comments`,
 * is not asked of these accounts (#3283). Reading and replying are both refused as not available yet,
 * never "reconnect": the reconnect goes back through Unified Login, which
 * cannot grant it either.
 */
function metaCommentsNotAvailable(scopes: readonly string[]): CommentAbility {
  return {
    ok: false,
    reason: 'meta_comments_permission',
    message:
      `Reading and replying to Instagram comments through Antwork is not available yet for this account: it is connected through ` +
      `Meta's Unified Login, and Antwork does not ask for its permission (${scopes.join(', ')}) there yet, so reconnecting the account will not help. ` +
      'The user can read and reply in the Instagram app.',
    scopes: [...scopes],
  };
}

function metaSupport(platform: 'instagram' | 'facebook' | 'threads', account: RegistryAccount | null | undefined): CommentSupport {
  const owner = account?.ownerId;
  const adapter = platform === 'instagram' ? instagramComments : platform === 'facebook' ? facebookComments : threadsComments;
  const readScopes =
    platform === 'instagram' ? instagramCommentsScopesFor(account) : platform === 'facebook' ? FACEBOOK_COMMENTS_READ_SCOPES : THREADS_COMMENTS_READ_SCOPES;
  const replyScopes =
    platform === 'instagram' ? instagramCommentsScopesFor(account) : platform === 'facebook' ? FACEBOOK_COMMENTS_REPLY_SCOPES : THREADS_COMMENTS_REPLY_SCOPES;
  // A read scope not asked of this owner (Unified Login Instagram's, #3283): no
  // call Meta would answer #10, and no reconnect prompt that cannot help.
  if (!metaCommentScopesRequestedFor(readScopes, owner)) {
    if (platform !== 'instagram') return unsupported('coming_soon');
    const ability = metaCommentsNotAvailable(readScopes);
    return { read: ability, reply: ability, topLevelReply: false, adapter: null };
  }

  const replyOpen = metaCommentScopesRequestedFor(replyScopes, owner);
  if (platform === 'instagram' && Array.isArray(account?.grantedPermissions)) {
    const granted = new Set((account.grantedPermissions as unknown[]).map(String));
    const lacking = readScopes.filter((s) => !granted.has(s));
    if (lacking.length) {
      const ability: CommentAbility = { ok: false, reconnect: true, message: RECONNECT_MESSAGE, scopes: lacking };
      return { read: ability, reply: ability, topLevelReply: true, adapter };
    }
  }
  if (!replyOpen) return { read: OK, reply: metaReplyNotAvailable(platform, replyScopes), topLevelReply: false, adapter };
  return { read: OK, reply: OK, topLevelReply: true, adapter };
}

/**
 * What a published post allows, by network and by how it went out: an
 * Instagram or Facebook story has no comments, so nothing is read, replied to
 * or hidden there, and no call is made (Meta answers a story's id 400, #3387).
 */
export function commentSupportForPost(
  platform: string,
  account: RegistryAccount | null | undefined,
  publishType: unknown,
): CommentSupport {
  return isStoryPublish(platform, publishType) ? unsupported('story') : commentSupportFor(platform, account);
}

export function commentSupportFor(
  platform: string,
  account?: RegistryAccount | null,
): CommentSupport {
  switch (platform) {
    case 'mastodon':
      return { read: OK, reply: OK, topLevelReply: true, adapter: mastodonComments };
    case 'bluesky':
      return { read: OK, reply: OK, topLevelReply: true, adapter: blueskyComments };
    case 'linkedin':
      if (account?.accountType !== 'organization') return unsupported('linkedin_personal');
      return { read: OK, reply: OK, topLevelReply: true, adapter: linkedinComments };
    case 'youtube':
      // Reads and replies both need `youtube.force-ssl`: with an OAuth token,
      // `commentThreads.list` accepts only that scope, so a channel holding
      // `youtube.readonly` alone gets a 403 (#2770). It is asked only of the
      // accounts `scope-review.ts` lists while `YOUTUBE_REPLIES_LIVE` is off
      // (youtube-scopes.ts), so everyone else is told it is unavailable, not
      // to reconnect. A listed account's channel connected before it was
      // asked answers Google's 403 insufficientPermissions as a reconnect.
      if (!youtubeRepliesRequestedFor(account?.ownerId)) {
        const ability = no('youtube_comments_scope', [...YOUTUBE_REPLY_SCOPES]);
        return { read: ability, reply: ability, topLevelReply: false, adapter: null };
      }
      return { read: OK, reply: OK, topLevelReply: true, adapter: youtubeComments };
    case 'x':
      return { read: OK, reply: OK, topLevelReply: true, adapter: xComments, cacheTtlMs: X_COMMENTS_CACHE_TTL_MS };
    case 'instagram':
    case 'facebook':
    case 'threads':
      return metaSupport(platform, account);
    case 'discord':
      return unsupported('discord_webhook');
    case 'telegram':
      return unsupported('telegram_bot');
    // Reading replies in a Slack thread was left out of v1.
    case 'slack':
    case 'tiktok':
    case 'pinterest':
    // Business Profile updates take no comments; reviews are a different API.
    case 'google_business':
    default:
      return unsupported('no_comments_api');
  }
}
