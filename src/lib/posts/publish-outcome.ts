import type { PlatformError, PlatformSuccess } from '@/types/database';
import { getPlatformDisplayName } from '@/lib/platform-utils';
import { failureKind, usefulAdvice, type FailureKind } from './failure-kind';
import { youtubeUploadLimitHold } from './youtube-upload-limit';
import { waitingFor, type OurSideFailureKind } from './our-side-failure';

/**
 * What a queued post's document says about its publish, for the toast that
 * follows it.
 *
 * "Post now" does not publish inside the request: the post is queued and a
 * Cloud Task sends it a few seconds later. The composer used to toast "Post
 * published successfully!" at the queueing step, before anything had reached
 * the platform, and a post that then failed said nothing until someone opened
 * Posts. The worker writes `status` and `platformStatus[platform]` on the
 * document, so that is what the toast waits for.
 */
export type PublishOutcome =
  | { state: 'pending' }
  | { state: 'live'; url: string | null }
  /**
   * Stored failed, but held: it goes out on its own after `until`
   * (`waitingFor`), after YouTube's daily upload reset or, for `kind`
   * `linkedin_share_limit`, as LinkedIn's one send a day after its share limit.
   */
  | { state: 'waiting'; until: Date; kind: OurSideFailureKind }
  | {
      state: 'failed';
      kind: FailureKind;
      advice: string | null;
      /**
       * A `wait` the server holds retries for (`youtubeUploadLimitHold`): the
       * earliest time to schedule it for, the same one `/api/posts/retry`
       * would refuse with. Null when there is no hold, or it has passed.
       */
      earliestAt: Date | null;
    };

interface PostDocLike {
  status?: string;
  platform?: string;
  errorMessage?: string;
  platformStatus?: Record<string, unknown>;
  updatedAt?: unknown;
  ourSideFailure?: unknown;
}

export function readPublishOutcome(post: PostDocLike, now: Date = new Date()): PublishOutcome {
  const platform = post.platform ?? '';
  const entry = post.platformStatus?.[platform];

  if (post.status === 'published') {
    const url = entry && typeof entry === 'object' ? (entry as PlatformSuccess).publishedUrl ?? null : null;
    return { state: 'live', url };
  }
  if (post.status === 'failed') {
    const waiting = waitingFor(post, now.getTime());
    if (waiting) return { state: 'waiting', until: waiting.until, kind: waiting.kind };
    const error: Pick<PlatformError, 'statusCode' | 'errorMessage' | 'actionableAdvice'> =
      entry && typeof entry === 'object' && (entry as PlatformError).status === 'failed'
        ? (entry as PlatformError)
        : { errorMessage: post.errorMessage ?? '', actionableAdvice: '' };
    const kind = failureKind(platform, error);
    const hold = kind === 'wait' ? youtubeUploadLimitHold(post as Record<string, unknown>, now) : null;
    return { state: 'failed', kind, advice: usefulAdvice(error), earliestAt: hold?.earliestAt ?? null };
  }
  return { state: 'pending' };
}

/**
 * The platform's name as a sentence subject. `getPlatformDisplayName` says
 * "X (Twitter)" and "YouTube Shorts", which read badly in "Live on ...".
 */
export function shortPlatformName(platform: string): string {
  if (platform === 'x') return 'X';
  if (platform === 'youtube') return 'YouTube';
  return getPlatformDisplayName(platform);
}
