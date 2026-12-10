import type { PlatformError, ScheduledPost } from '@/types/database'
import { UNRECOGNISED_ADVICE } from '@/lib/platforms/common/error-parser'
import { postFailureHelpPath } from '@/lib/troubleshooting-links'

/**
 * What the platform said when this post failed, in the words a user can act on.
 *
 * The publish route writes the parsed failure on `platformStatus[platform]`
 * (`actionableAdvice` is the advice, `errorMessage` the platform's own text)
 * and a copy of the message on the post. Advice first, because it says what to
 * change; the generic "contact support" advice is no better than the message.
 */
export function failureAdviceOf(post: Pick<ScheduledPost, 'platform' | 'platformStatus' | 'errorMessage'>): string | null {
  const entry = post.platform ? post.platformStatus?.[post.platform] : undefined
  const detail = entry && typeof entry === 'object' ? entry as { actionableAdvice?: unknown; errorMessage?: unknown } : null
  const advice = typeof detail?.actionableAdvice === 'string' ? detail.actionableAdvice.trim() : ''
  if (advice && advice !== UNRECOGNISED_ADVICE) return advice
  const message = typeof detail?.errorMessage === 'string' ? detail.errorMessage.trim() : ''
  return message || post.errorMessage?.trim() || null
}

/** The troubleshooting section that explains this post's failure (`postFailureHelpPath`). */
export function failureHelpOf(post: Pick<ScheduledPost, 'platform' | 'platformStatus' | 'errorMessage'>): string | null {
  if (!post.platform) return null
  const entry = post.platformStatus?.[post.platform]
  const detail = entry && typeof entry === 'object' ? entry as Partial<PlatformError> : null
  return postFailureHelpPath(post.platform, {
    statusCode: typeof detail?.statusCode === 'number' ? detail.statusCode : undefined,
    errorMessage: typeof detail?.errorMessage === 'string' ? detail.errorMessage : post.errorMessage ?? '',
    actionableAdvice: typeof detail?.actionableAdvice === 'string' ? detail.actionableAdvice : '',
  })
}
