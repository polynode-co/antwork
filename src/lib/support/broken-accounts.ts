import type { ScheduledPost, SocialAccount } from '@/types/database'

/**
 * The accounts that cannot publish until reconnected, for the help surfaces
 * (Report issue's hint, Support's checks). The same rule as the `reconnect`
 * need in `buildNeeds` (Home), which `broken-accounts.test.ts` holds it to, so
 * the surfaces never disagree; this hands back the accounts themselves,
 * because a hint names the platform.
 *
 * Pass every account (`allAccounts`): `socialAccounts` leaves out exactly the
 * ones this is looking for.
 */
export function brokenAccounts(accounts: SocialAccount[]): SocialAccount[] {
  return accounts.filter((a) => a.tokenHealthStatus === 'expired' || a.tokenHealthStatus === 'needs_reconnection')
}

/** Scheduled posts that go to one of `accounts`: the ones that fail until it is fixed. */
export function postsAtRisk(posts: ScheduledPost[], accounts: SocialAccount[]): number {
  const ids = new Set(accounts.map((a) => a.id))
  return posts.filter((p) => p.status === 'scheduled' && !p.deletedAt && !!p.accountId && ids.has(p.accountId)).length
}

/**
 * The scheduled posts that will fail when their time comes, because their
 * account needs reconnecting (#3274): Home's `willFail` need, Posts' "Needs
 * you" and the red "Reconnect" badge on Home, Posts and the Calendar. The
 * same rule as `agentAttention`'s `willFail` bucket for the AI and the API.
 *
 * Pass every account (`allAccounts`); the broken ones are picked here.
 */
export function reconnectBlockedPosts<P extends Pick<ScheduledPost, 'status' | 'deletedAt' | 'accountId'>>(
  posts: P[],
  accounts: SocialAccount[],
): P[] {
  const ids = new Set(brokenAccounts(accounts).map((a) => a.id))
  if (ids.size === 0) return []
  return posts.filter((p) => p.status === 'scheduled' && !p.deletedAt && !!p.accountId && ids.has(p.accountId))
}

export const accountDisplayName = (a: SocialAccount): string => a.accountName || a.accountHandle || a.platform
