import { inScopeReview } from './scope-review';

/**
 * The scopes Google's consent screen asks for on a YouTube connect.
 *
 * `youtube.upload` and `youtube.readonly` are sensitive scopes.
 * `yt-analytics.readonly` (watch time, shares and subscribers gained per
 * video, https://developers.google.com/youtube/analytics/reference/reports/query)
 * is non-sensitive in the consent screen's Data Access list, so it needs no
 * verification and is asked of everyone.
 *
 * Channels connected before 2026-10-20 do not hold it until their next
 * reconnect (the connect route forces `prompt=consent`). Until then the
 * Analytics read answers 403, which the fetcher reads as "no scope" and keeps
 * the Data API numbers. Granular consent lets a user untick it too, with the
 * same result.
 */
export const YOUTUBE_SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/yt-analytics.readonly',
] as const;

/**
 * Replying to comments (`comments.insert`, `commentThreads.insert`) needs
 * `youtube.force-ssl`. It is a SENSITIVE scope: before anyone outside the
 * OAuth consent screen's test users can be asked for it, Google has to verify
 * it for the app (Google Auth Platform, Data Access: a justification and a
 * demo video of replying from the comments panel). An unverified sensitive
 * scope shows everyone else the "Google hasn't verified this app" wall, so
 * while `YOUTUBE_REPLIES_LIVE` is false it is asked only of the accounts in
 * `scope-review.ts`.
 *
 * THE SWITCH: `YOUTUBE_REPLIES_LIVE`.
 * Every connect then asks for it and the comments registry offers replies on
 * YouTube to everyone; a channel connected before that answers
 * `reconnect_for_comments` with this scope (Google's 403
 * `insufficientPermissions`) until it reconnects.
 */
export const YOUTUBE_REPLIES_LIVE = false;

export const YOUTUBE_REPLY_SCOPES = ['https://www.googleapis.com/auth/youtube.force-ssl'] as const;

/** Whether this user is asked for `youtube.force-ssl`, and so can reply on YouTube. */
export function youtubeRepliesRequestedFor(userId: string | null | undefined): boolean {
  return YOUTUBE_REPLIES_LIVE || inScopeReview(userId);
}

/**
 * The same gate under the scope's name: `youtube.force-ssl` also covers the
 * changes to a published video (title and description, caption tracks,
 * playlists; `youtube/manage.ts`, #2766). One switch, `YOUTUBE_REPLIES_LIVE`,
 * turns all of it on.
 */
export const youtubeForceSslRequestedFor = youtubeRepliesRequestedFor;

/** The space-separated `scope` Google's authorize URL takes. */
export function youtubeConnectScope(userId?: string | null): string {
  return [...YOUTUBE_SCOPES, ...(youtubeRepliesRequestedFor(userId) ? YOUTUBE_REPLY_SCOPES : [])].join(' ');
}
