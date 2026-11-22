import type { SocialAccount } from '@/types/database'
import { supportsFirstComment } from '@/lib/platforms/common/first-comment'
import { supportsThreadChain } from '@/lib/platforms/common/thread-chain'

/**
 * The selected accounts whose post can carry something after it (#2992): an X
 * thread's replies, or a first comment. An Instagram or Facebook story takes no
 * comments. Order is kept.
 */
export function accountsWithReplies(
  accounts: SocialAccount[],
  publishTypes: Record<string, { publishType?: 'timeline' | 'story' | 'reel' }> = {},
): SocialAccount[] {
  return accounts.filter(account => {
    const platform = account.platform.toLowerCase()
    if (supportsThreadChain(platform)) return true
    if ((platform === 'instagram' || platform === 'facebook') && publishTypes[account.id]?.publishType === 'story') return false
    return supportsFirstComment(platform)
  })
}
