import type { SocialAccount } from '@/types/database';
import { blueskyComments } from '@/lib/platforms/bluesky/comments';
import { linkedinComments } from '@/lib/platforms/linkedin/comments';
import { mastodonComments } from '@/lib/platforms/mastodon/comments';
import { youtubeComments } from '@/lib/platforms/youtube/comments';
import { X_COMMENTS_CACHE_TTL_MS, xComments } from '@/lib/platforms/x/comments';
import type { CommentAbility, CommentSupport, CommentsUnsupportedReason } from './types';

/**
 * What each network lets Antwork do with comments on a published post, and
 * the adapter that does it.
 *
 * Decided 2026-10-28 (Iker): read and reply only, live from the network.
 * First comments (a comment posted automatically at publish) stay out.
 * Research behind each row: `capabilities.ts` (`comments_read`).
 *
 * Rollout: step 1 is Mastodon, Bluesky, LinkedIn pages and YouTube (read).
 * X is step 2, behind a cost guard: X bills each reply read, so its first
 * page is cached (`cacheTtlMs`, `cache.ts`) and capped at 50; Instagram, Facebook
 * and Threads are step 3, behind a switch per comment scope; YouTube
 * replies are step 4 (`youtube.force-ssl`). Until then those say "coming soon",
 * not "reconnect": reconnecting would not grant a scope nobody asks for yet.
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

/** The YouTube scope a reply needs (`comments.insert`). */
export const YOUTUBE_REPLY_SCOPES = ['https://www.googleapis.com/auth/youtube.force-ssl'];

export function commentSupportFor(
  platform: string,
  account?: Pick<SocialAccount, 'accountType'> | null,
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
      return { read: OK, reply: no('youtube_reply_scope', YOUTUBE_REPLY_SCOPES), topLevelReply: false, adapter: youtubeComments };
    case 'x':
      return { read: OK, reply: OK, topLevelReply: true, adapter: xComments, cacheTtlMs: X_COMMENTS_CACHE_TTL_MS };
    case 'instagram':
    case 'facebook':
    case 'threads':
      return unsupported('coming_soon');
    case 'discord':
      return unsupported('discord_webhook');
    case 'telegram':
      return unsupported('telegram_bot');
    case 'tiktok':
    case 'pinterest':
    default:
      return unsupported('no_comments_api');
  }
}
