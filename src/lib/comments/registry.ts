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
  FACEBOOK_COMMENTS_SCOPES,
  THREADS_COMMENTS_SCOPES,
  instagramCommentsScopesFor,
  metaCommentsRequestedFor,
} from '@/lib/socials/meta-comments-scopes';
import { YOUTUBE_REPLY_SCOPES, youtubeRepliesRequestedFor } from '@/lib/socials/youtube-scopes';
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
 * Rollout: step 1 is Mastodon, Bluesky, LinkedIn pages and YouTube (read).
 * X is step 2, behind a cost guard: X bills each reply read, so its first
 * page is cached (`cacheTtlMs`, `cache.ts`) and capped at 50; Instagram, Facebook
 * and Threads are step 3, behind a switch per comment scope; YouTube
 * replies are step 4 (`youtube.force-ssl`).
 *
 * A scope outside the switch lists is asked only of the accounts
 * `scope-review.ts` lists, so everyone else is told it is not available yet, not
 * (`scope-review.ts`), so everyone else is told "coming soon", not
 * "reconnect": reconnecting would not grant a scope they are never asked for.
 * The one switch for Meta is `META_COMMENTS_LIVE` (`meta-comments-scopes.ts`),
 * for YouTube replies `YOUTUBE_REPLIES_LIVE` (`youtube-scopes.ts`).
 */

const OK: CommentAbility = { ok: true };

const MESSAGES: Record<CommentsUnsupportedReason, string> = {
  coming_soon: 'Comments on this network are coming soon to Antwork.',
  no_comments_api: "This network doesn't share comments with apps.",
  linkedin_personal: "LinkedIn doesn't share comments on personal profiles with apps. Comments work on company pages.",
  discord_webhook: "Antwork posts to Discord through a webhook, which can't read replies.",
  telegram_bot: "Antwork's bot isn't in the channel's discussion group, so it can't read comments.",
  youtube_reply_scope: 'Replying on YouTube needs a permission Antwork does not ask for yet. Comments can be read.',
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
 * Instagram, Facebook and Threads: supported for accounts whose owner is asked
 * for the comment scopes; "coming soon" for everyone else until
 * `META_COMMENTS_LIVE`. Instagram records what was granted at connect
 * (`grantedPermissions`), so an account known to lack the scope answers
 * `reconnect_for_comments` before any call; Facebook and Threads store no
 * grant, and Meta's permission error (#10 / #200) says the same thing.
 */
const META_NAMES = { instagram: 'Instagram', facebook: 'Facebook', threads: 'Threads' } as const;

/**
 * got only "coming soon"; this names the permission and the way
 * that works today.
 */
function metaComingSoon(platform: keyof typeof META_NAMES, account: RegistryAccount | null | undefined): CommentSupport {
  const scopes = [
    ...(platform === 'instagram' ? instagramCommentsScopesFor(account) : platform === 'facebook' ? FACEBOOK_COMMENTS_SCOPES : THREADS_COMMENTS_SCOPES),
  ];
  const name = META_NAMES[platform];
  const ability: CommentAbility = {
    ok: false,
    reason: 'coming_soon',
    message:
      `Commenting and replying on ${name} through Antwork is coming soon: it needs ${scopes.join(', ')}, ` +
      `which Antwork does not ask for yet, so reconnecting the account will not help. Until then the user can comment in the ${name} app.`,
    scopes,
  };
  return { read: ability, reply: ability, topLevelReply: false, adapter: null };
}

function metaSupport(platform: 'instagram' | 'facebook' | 'threads', account: RegistryAccount | null | undefined): CommentSupport {
  if (!metaCommentsRequestedFor(account?.ownerId)) return metaComingSoon(platform, account);
  const adapter = platform === 'instagram' ? instagramComments : platform === 'facebook' ? facebookComments : threadsComments;
  if (platform === 'instagram' && Array.isArray(account?.grantedPermissions)) {
    const granted = new Set((account.grantedPermissions as unknown[]).map(String));
    const lacking = instagramCommentsScopesFor(account).filter((s) => !granted.has(s));
    if (lacking.length) {
      const ability: CommentAbility = { ok: false, reconnect: true, message: RECONNECT_MESSAGE, scopes: lacking };
      return { read: ability, reply: ability, topLevelReply: true, adapter };
    }
  }
  return { read: OK, reply: OK, topLevelReply: true, adapter };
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
      // A channel connected before its owner was asked answers Google's 403
      // insufficientPermissions, which the adapter turns into a reconnect.
      if (!youtubeRepliesRequestedFor(account?.ownerId)) {
        return { read: OK, reply: no('youtube_reply_scope', [...YOUTUBE_REPLY_SCOPES]), topLevelReply: false, adapter: youtubeComments };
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
