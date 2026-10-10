import type { PlatformError, PlatformSuccess } from '@/types/database';
import { getPlatformDisplayName } from '@/lib/platform-utils';
import { failureKind, usefulAdvice, type FailureKind } from './failure-kind';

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
  | { state: 'failed'; kind: FailureKind; advice: string | null };

interface PostDocLike {
  status?: string;
  platform?: string;
  errorMessage?: string;
  platformStatus?: Record<string, unknown>;
}

export function readPublishOutcome(post: PostDocLike): PublishOutcome {
  const platform = post.platform ?? '';
  const entry = post.platformStatus?.[platform];

  if (post.status === 'published') {
    const url = entry && typeof entry === 'object' ? (entry as PlatformSuccess).publishedUrl ?? null : null;
    return { state: 'live', url };
  }
  if (post.status === 'failed') {
    const error: Pick<PlatformError, 'statusCode' | 'errorMessage' | 'actionableAdvice'> =
      entry && typeof entry === 'object' && (entry as PlatformError).status === 'failed'
        ? (entry as PlatformError)
        : { errorMessage: post.errorMessage ?? '', actionableAdvice: '' };
    return { state: 'failed', kind: failureKind(platform, error), advice: usefulAdvice(error) };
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
