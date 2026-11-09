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
  // A Business Profile location has no handle. Accounts connected before
  // 2026-10-31 stored the address there; it is never shown with "@".
  if (account.platform === 'google_business') return null
  if (
    account.platform === 'youtube' &&
    (handle === account.accountId || /^UC[\w-]{22}$/.test(handle))
  ) {
    return null
  }
  return handle
}

/**
 * The second line under an account's name: `@handle`, or for a Google
 * Business Profile location its address, which is not a handle and carries
 * no "@". Null when there is nothing to add to the name.
 */
export function accountSubtitle(
  account: Pick<SocialAccount, 'platform' | 'accountHandle' | 'accountId' | 'accountName' | 'googleBusinessAddress'>
): string | null {
  if (account.platform === 'google_business') return account.googleBusinessAddress?.trim() || null
  const handle = displayHandle(account)?.replace(/^@/, '')
  if (!handle || handle.toLowerCase() === (account.accountName || '').toLowerCase()) return null
  return `@${handle}`
}


/**
 * One line naming an account: `@handle`, or its name when it has no handle
 * worth showing (a Business Profile location, an old YouTube channel id).
 * Null when it has neither.
 */
export function accountLabel(
  account: Pick<SocialAccount, 'platform' | 'accountHandle' | 'accountId' | 'accountName'>
): string | null {
  const handle = displayHandle(account)?.replace(/^@/, '')
  if (handle) return `@${handle}`
  return account.accountName?.trim() || null
}

/**
 * A YouTube channel's public URL: `youtube.com/@handle`, or by channel id for
 * an account stored before its handle was. Null for any other platform.
 *
 * Shown beside the account so the user can tell which channel it is: a Google
 * login with a brand account holds several, and an upload goes to the wrong
 * one when the personal channel was picked at connect.
 */
export function youtubeChannelUrl(
  account: Record<string, unknown>
): string | null {
  if (account.platform !== 'youtube') return null
  const handle = displayHandle({
    platform: 'youtube',
    accountHandle: typeof account.accountHandle === 'string' ? account.accountHandle : '',
    accountId: typeof account.accountId === 'string' ? account.accountId : '',
  } as Pick<SocialAccount, 'platform' | 'accountHandle' | 'accountId'>)
  if (handle) return `https://www.youtube.com/@${encodeURIComponent(handle.replace(/^@/, ''))}`
  const id = typeof account.accountId === 'string' ? account.accountId : ''
  if (/^UC[\w-]{22}$/.test(id)) return `https://www.youtube.com/channel/${id}`
  const stored = typeof account.accountHandle === 'string' ? account.accountHandle.trim() : ''
  return /^UC[\w-]{22}$/.test(stored) ? `https://www.youtube.com/channel/${stored}` : null
}
