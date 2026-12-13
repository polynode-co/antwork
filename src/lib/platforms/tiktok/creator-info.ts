import type { SocialAccount } from '@/types/database';

/**
 * TikTok's `creator_info/query`.
 *
 * TikTok requires this before every post, and not as a formality: the
 * `privacy_level` you send must be one of the options it returns, or the post
 * is rejected with `privacy_level_option_mismatch`. There is no safe default —
 * a public account and a private one are offered different sets, and an
 * unaudited app is only allowed `SELF_ONLY`. We were hardcoding
 * `PUBLIC_TO_EVERYONE` and hoping.
 *
 * It also tells us what the creator has switched off (comments, duet, stitch)
 * and how long their videos may be, both of which we were guessing at.
 *
 * Docs: https://developers.tiktok.com/doc/content-posting-api-reference-query-creator-info
 */

/**
 * Per-account TikTok settings carried on a post's `platformMetadata`.
 *
 * Declared once here because the publisher, the compose sidebar and the editor
 * hook each used to spell it out inline, which is how `privacyLevel` ended up
 * optional in the type and defaulted in the publisher.
 */
export interface TikTokPostConfig {
  /** Required at publish. No default — TikTok makes the creator choose. */
  privacyLevel?: string;
  /**
   * Interactions are opt-in. TikTok's content-sharing guidelines: "Users must
   * manually turn on these interaction settings and none should be checked by
   * default." Unset means off, everywhere: composer and publisher.
   */
  allowComments?: boolean;
  allowDuet?: boolean;
  allowStitch?: boolean;
  /** Paid partnership. Cannot be combined with SELF_ONLY. */
  brandedContent?: boolean;
  /** Promoting the creator's own brand. */
  brandOrganic?: boolean;
  /** Adds TikTok's "Creator labeled as AI-generated" tag. */
  aiGenerated?: boolean;
  /**
   * Send the video to the creator's TikTok app instead of posting it (TikTok's
   * "upload to inbox" flow, `video.upload`): they add a sound, the caption and
   * every choice above in the app, and post it there. With it on, none of the
   * choices above is asked or sent (`post-settings.ts`), and the post ends
   * `waiting_in_app`, never `published`.
   */
  sendToApp?: boolean;
}

export interface TikTokCreatorInfo {
  /** Privacy levels this creator may actually use. Never assume the full set. */
  privacyLevelOptions: string[];
  commentDisabled: boolean;
  duetDisabled: boolean;
  stitchDisabled: boolean;
  /** Per-creator cap, in seconds. Varies by account, not just by API tier. */
  maxVideoPostDurationSec: number | null;
  nickname: string | null;
  avatarUrl: string | null;
}

/**
 * What a creator_info failure is, for the advice a send gets: TikTok's
 * request rate (minutes), its daily caps (tomorrow), a creator TikTok holds
 * back, a token that needs a reconnect, or anything else.
 */
export type TikTokCreatorInfoFailure = 'rate_limited' | 'daily_cap' | 'blocked' | 'reconnect' | 'unavailable';

export class TikTokCreatorInfoError extends Error {
  readonly statusCode: number | undefined;
  readonly kind: TikTokCreatorInfoFailure;
  /**
   * TikTok's own error code (`spam_risk_user_banned_from_posting`), or the
   * HTTP status when it gave none. The message is written for the user and
   * does not carry it, so the publish route's parser reads it from here
   * (`parsePlatformError`).
   */
  readonly tiktokCode: string | undefined;

  constructor(message: string, statusCode?: number, kind: TikTokCreatorInfoFailure = 'unavailable', tiktokCode?: string) {
    super(message);
    this.name = 'TikTokCreatorInfoError';
    this.statusCode = statusCode;
    this.kind = kind;
    this.tiktokCode = tiktokCode;
  }
}

const ENDPOINT = 'https://open.tiktokapis.com/v2/post/publish/creator_info/query/';

/**
 * Fetch the creator's current posting options.
 *
 * Throws `TikTokCreatorInfoError` with a message meant for the user. Callers
 * should let it propagate: publishing without this is not a degraded mode, it
 * is a request TikTok will refuse.
 */
export async function fetchTikTokCreatorInfo(
  account: SocialAccount
): Promise<TikTokCreatorInfo> {
  if (!account.accessToken) {
    throw new TikTokCreatorInfoError(
      `No TikTok access token for ${account.accountName}. Reconnect the account.`,
      undefined,
      'reconnect'
    );
  }

  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${account.accessToken}`,
      // TikTok documents this exact content type for creator_info.
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: JSON.stringify({}),
  });

  const raw = await response.text();
  let parsed: {
    data?: Record<string, unknown>;
    error?: { code?: string; message?: string };
  } = {};
  try {
    parsed = raw ? JSON.parse(raw) : {};
  } catch {
    // error-reporting: log-only — the throw below carries the raw body, which
    // is more useful than a parse error about it.
    console.warn('[tiktok] creator_info returned a non-JSON body:', raw.slice(0, 200));
  }

  if (!response.ok || (parsed.error?.code && parsed.error.code !== 'ok')) {
    const code = parsed.error?.code || String(response.status);
    const detail = parsed.error?.message || raw.slice(0, 200);

    // The one TikTok error worth translating: it means the creator has to act,
    // not that anything is broken on our side.
    if (code === 'spam_risk_too_many_posts') {
      throw new TikTokCreatorInfoError(
        'TikTok is rate-limiting this account — it has posted too many times in the last 24 hours. Try again later.',
        response.status,
        'daily_cap',
        code
      );
    }
    if (code === 'spam_risk_user_banned_from_posting') {
      throw new TikTokCreatorInfoError(
        'TikTok is not letting this account post right now. Try again later.',
        response.status,
        'blocked',
        code
      );
    }
    if (code === 'reached_active_user_cap') {
      throw new TikTokCreatorInfoError(
        'TikTok has capped how many creators can post through this app today. Try again tomorrow.',
        response.status,
        'daily_cap'
      );
    }
    if (response.status === 401 || response.status === 403) {
      throw new TikTokCreatorInfoError(
        `TikTok rejected the credentials for ${account.accountName}. Reconnect the account.`,
        response.status,
        'reconnect'
      );
    }

    throw new TikTokCreatorInfoError(
      `TikTok could not return this creator's posting options (${code}): ${detail}`,
      response.status,
      code === 'rate_limit_exceeded' || response.status === 429 ? 'rate_limited' : 'unavailable'
    );
  }

  const data = parsed.data || {};
  const options = Array.isArray(data.privacy_level_options)
    ? (data.privacy_level_options as unknown[]).filter(
        (o): o is string => typeof o === 'string'
      )
    : [];

  if (options.length === 0) {
    throw new TikTokCreatorInfoError(
      `TikTok returned no privacy options for ${account.accountName}, so this post cannot be published. This usually means the account needs to be reconnected.`,
      response.status,
      'reconnect'
    );
  }

  const duration = data.max_video_post_duration_sec;

  return {
    privacyLevelOptions: options,
    commentDisabled: data.comment_disabled === true,
    duetDisabled: data.duet_disabled === true,
    stitchDisabled: data.stitch_disabled === true,
    maxVideoPostDurationSec: typeof duration === 'number' ? duration : null,
    nickname: typeof data.creator_nickname === 'string' ? data.creator_nickname : null,
    avatarUrl: typeof data.creator_avatar_url === 'string' ? data.creator_avatar_url : null,
  };
}

/**
 * Human-readable label for a privacy level.
 *
 * Kept here rather than in the UI because the publisher needs it for error
 * messages too, and because TikTok can return options we have never rendered —
 * `FOLLOWER_OF_CREATOR` only appears for private accounts.
 */
export const TIKTOK_PRIVACY_LABELS: Record<string, string> = {
  PUBLIC_TO_EVERYONE: 'Everyone',
  MUTUAL_FOLLOW_FRIENDS: 'Friends',
  FOLLOWER_OF_CREATOR: 'Followers',
  SELF_ONLY: 'Only me',
};
