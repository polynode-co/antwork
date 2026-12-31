import type { PlatformError } from '@/types/database';
import { UNRECOGNISED_ADVICE, isTikTokUnauditedClient, isTikTokUrlUnverified, isTikTokPostingBlocked, isTikTokPendingShareLimit, isInstagramCheckpoint, isInstagramAccountRestricted, isInstagramContainerNotReady, isInstagramMediaDownloadFailure, INSTAGRAM_MEDIA_DOWNLOAD_ADVICE, isThreadsContainerNotReady, isXSpendCap, isXContentRefusal, isXAccountRestricted, isPinterestLinkBlocked, isPinterestAppAccessRefused, isYouTubeProjectUploadQuota, isYouTubeUploadLimit, isFacebookActionLimit, isFacebookCheckpoint, isFacebookIdentityCheck, isFacebookPageTokenMismatch, FACEBOOK_CHECKPOINT_ADVICE, FACEBOOK_IDENTITY_CHECK_ADVICE, FACEBOOK_PAGE_TOKEN_REPEATED_ADVICE } from '@/lib/platforms/common/error-parser';

/**
 * What a failed post needs from the person looking at it.
 *
 * The stored failure is `statusCode` + `errorMessage` + `actionableAdvice`, and
 * the details modal used to print the first two verbatim ("X API error (402).
 * Please try again or contact support if the issue persists.") with the advice
 * underneath repeating it. This picks the one thing to do, which decides the
 * banner's headline and its primary button.
 *
 *  - `reconnect` the account's authorisation is the problem
 *  - `fix`       the platform rejected the content itself
 *  - `wait`      a rate or quota limit; sending again now fails the same way
 *  - `ours`      our side of the integration, not the user's post (X 402 is our
 *                app's API usage cap)
 *  - `access`    the platform refuses Antwork's app access to this account
 *                (Pinterest 403 `code 6410`, "must be approved for pinner data
 *                access"). Ours too, but not a limit: nothing resets, and
 *                neither a retry, a reschedule nor a reconnect gets another
 *                answer. A banner that read it as `ours` told the owner they had
 *                hit a posting limit that resets daily (#3707).
 *  - `retry`     transient or unknown; try again
 */
export type FailureKind = 'reconnect' | 'fix' | 'wait' | 'ours' | 'access' | 'retry';

export function failureKind(platform: string, error: Pick<PlatformError, 'statusCode' | 'errorMessage' | 'actionableAdvice'>): FailureKind {
  const code = error.statusCode;
  const message = (error.errorMessage || '').toLowerCase();
  const advice = (error.actionableAdvice || '').toLowerCase();

  if ((platform === 'x' || platform === 'twitter') && code === 402) return 'ours';
  // Our X app's monthly spend cap (`isXSpendCap`), a 403 that must beat the reconnect line.
  if ((platform === 'x' || platform === 'twitter') && isXSpendCap(error.errorMessage || '')) return 'ours';
  // X refusing the content as a 403 (`isXContentRefusal`): edit the post, never reconnect.
  if ((platform === 'x' || platform === 'twitter') && isXContentRefusal(error.errorMessage || '')) return 'fix';
  // Pinterest blocking the Pin's link as spam (`isPinterestLinkBlocked`): a 429 that is about the link, not a rate.
  if (platform === 'pinterest' && isPinterestLinkBlocked(error.errorMessage || '')) return 'fix';
  // X restricting the account itself (`isXAccountRestricted`): cleared in X, then sent again; never a reconnect.
  if ((platform === 'x' || platform === 'twitter') && isXAccountRestricted(error.errorMessage || '')) return 'retry';
  // TikTok's app-level restriction (`isTikTokUnauditedClient`), not the user's
  // connection. It is a 403, so it must beat the reconnect line below.
  if (platform === 'tiktok' && isTikTokUnauditedClient(error.errorMessage || '')) return 'ours';
  // TikTok not accepting the domain our photo links are on (`isTikTokUrlUnverified`), a 403 too.
  if (platform === 'tiktok' && isTikTokUrlUnverified(error.errorMessage || '')) return 'ours';
  // TikTok holding the account back from posting (`isTikTokPostingBlocked`):
  // nothing in the post or the connection to fix, and sending again now gets the same answer.
  if (platform === 'tiktok' && isTikTokPostingBlocked(error.errorMessage || '')) return 'wait';
  // TikTok's cap on videos waiting in the creator's app (`isTikTokPendingShareLimit`):
  // cleared in the TikTok app, then sent again. Nothing in the post to edit, and
  // not `wait`, which hides Retry: once cleared, a retry goes through.
  if (platform === 'tiktok' && isTikTokPendingShareLimit(error.errorMessage || '')) return 'retry';
  // Pinterest refusing our app's access (`isPinterestAppAccessRefused`): a 401/403
  // a reconnect cannot fix, and not a limit, so before the quota and auth lines.
  if (platform === 'pinterest' && isPinterestAppAccessRefused(error.errorMessage || '')) return 'access';
  // Our YouTube project's uploads per day: shared by every user and retried for
  // them after the reset, so neither the channel's limit nor "wait and resend".
  if (platform === 'youtube' && isYouTubeProjectUploadQuota(error.errorMessage || '')) return 'ours';
  // The channel's own daily upload limit (`isYouTubeUploadLimit`): a 400 that
  // the generic rule below reads as "change the post", while the only fix is
  // time. Matched on the error, not on the advice's wording (#3385).
  if (platform === 'youtube' && isYouTubeUploadLimit(error.errorMessage || '')) return 'wait';
  // Facebook limiting how often the account posts (`isFacebookActionLimit`, #3557):
  // a 400 whose wrapper says "media", while the only fix is time.
  if (platform === 'facebook' && isFacebookActionLimit(error.errorMessage || '')) return 'wait';

  // A 400 the user clears in Instagram or Threads, not in the post: neither fix nor reconnect.
  if ((platform === 'instagram' || platform === 'threads') && isInstagramCheckpoint(error.errorMessage || '')) return 'retry';
  // The same on the Facebook login behind a Page (`isFacebookCheckpoint`, #3619), cleared on facebook.com.
  // Also by its advice: a localised message is stored without the subcode that identified it.
  if (platform === 'facebook' && (error.actionableAdvice === FACEBOOK_CHECKPOINT_ADVICE || isFacebookCheckpoint(error.errorMessage || ''))) return 'retry';
  // Facebook asking the Page's admin to confirm their identity (`isFacebookIdentityCheck`), cleared in the
  // Facebook app. Its advice says "reconnecting will not help", so it must beat the reconnect line below.
  if (platform === 'facebook' && (error.actionableAdvice === FACEBOOK_IDENTITY_CHECK_ADVICE || isFacebookIdentityCheck(error.errorMessage || ''))) return 'retry';
  // An Instagram container still processing (`isInstagramContainerNotReady`): a 400 about timing, not the post.
  if (platform === 'instagram' && isInstagramContainerNotReady(error.errorMessage || '')) return 'retry';
  // Instagram failing to download the file (`isInstagramMediaDownloadFailure`): a 400 about the download, not the
  // post. Also by its advice: the stored message is clipped and can lose the code.
  if (platform === 'instagram' && (error.actionableAdvice === INSTAGRAM_MEDIA_DOWNLOAD_ADVICE || isInstagramMediaDownloadFailure(error.errorMessage || ''))) return 'retry';
  // Threads losing the container it was asked to publish (`isThreadsContainerNotReady`):
  // a 400 whose localised message says "media", while the post needs no change, only another send.
  if (platform === 'threads' && isThreadsContainerNotReady(error.errorMessage || '')) return 'retry';
  // Instagram restricting the account (`isInstagramAccountRestricted`): a 400 cleared in Instagram, not in the post.
  if (platform === 'instagram' && isInstagramAccountRestricted(error.errorMessage || '')) return 'retry';
  // Facebook refusing the Page token for one upload (`isFacebookPageTokenMismatch`, #3652):
  // the next attempt published, so its advice says publish again and reconnect
  // only if it repeats. That advice names "reconnect", so it must beat the line below.
  // A repeat (#3659) is stored with its own advice, and is a reconnect.
  if (platform === 'facebook' && isFacebookPageTokenMismatch(error.errorMessage || '')) {
    return error.actionableAdvice === FACEBOOK_PAGE_TOKEN_REPEATED_ADVICE ? 'reconnect' : 'retry';
  }

  // The parser's advice already resolved the ambiguous cases (a Google quota
  // arrives as 403 and must not read as an expired token), so it is read first.
  if (advice.includes('quota') || advice.includes('limiting') || advice.includes('limit on how many')) return 'wait';
  if (code === 429 || message.includes('rate limit')) return 'wait';

  if (advice.includes('reconnect') || code === 401 || code === 403 || code === 410) return 'reconnect';

  if (code === 400 || code === 413 || code === 422) return 'fix';
  if (advice.includes('duplicate') || advice.includes('length requirements') || advice.includes('media files')) return 'fix';
  // A preflight rejection stores its own message as the advice: it is our
  // validation telling the user what to change.
  if (code === undefined && error.actionableAdvice && error.actionableAdvice === error.errorMessage) return 'fix';

  return 'retry';
}

/** The parser's advice, when it recognised the error. Its fallback says nothing a banner should repeat. */
export function usefulAdvice(error: Pick<PlatformError, 'actionableAdvice'>): string | null {
  const advice = error.actionableAdvice?.trim();
  return advice && advice !== UNRECOGNISED_ADVICE ? advice : null;
}
