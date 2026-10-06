import type { SocialAccount } from '@/types/database'

/**
 * The handle to show for an account, or null when it has none worth showing.
 *
 * YouTube accounts connected before the channel's `@handle` was stored carry
 * the channel ID in `accountHandle` (`UC` + 22 characters), which is an id, not
 * something a person recognises as theirs.
 */
export function displayHandle(
  account: Pick<SocialAccount, 'platform' | 'accountHandle' | 'accountId'>
): string | null {
  const handle = account.accountHandle?.trim()
  if (!handle) return null
  if (
    account.platform === 'youtube' &&
    (handle === account.accountId || /^UC[\w-]{22}$/.test(handle))
  ) {
    return null
  }
  return handle
}
