import type { ScheduledPost, SocialAccount } from '@/types/database'
import { firstCommentFor } from '@/lib/platforms/common/first-comment'
import { isStoryPublish } from '@/lib/platforms/common/media-specs'
import { tokenCanPublish } from '@/lib/socials/account-attention'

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

/**
 * The scheduled posts that go out without their first comment (#3402): the
 * post publishes, but its account's grant lacks the comment permission, so
 * the network will refuse the comment (`firstCommentNeedsReconnect`, set by
 * GET /api/workspace/[id]/social-accounts, #3371). A reconnect lets it post.
 * Home's `firstCommentSkipped` need, Posts' "Needs you", the post details
 * notice; `agentAttention`'s `firstCommentSkipped` bucket for the AI and the API.
 *
 * Left out: an account that needs reconnecting anyway (its posts are
 * `reconnectBlockedPosts`, which fail whole), a story (no comments), and the
 * whole rule while the owner is on Free (`locked`): the publish skips the
 * comment there for the plan, which a reconnect does not change.
 */
export function firstCommentSkippedPosts<
  P extends Pick<ScheduledPost, 'status' | 'deletedAt' | 'accountId' | 'platformMetadata'>,
>(
  posts: P[],
  accounts: Pick<SocialAccount, 'id' | 'platform' | 'tokenHealthStatus' | 'firstCommentNeedsReconnect'>[],
  opts: { locked?: boolean } = {},
): P[] {
  if (opts.locked) return []
  const refused = new Map(
    accounts
      .filter((a) => a.firstCommentNeedsReconnect === true && tokenCanPublish(a.tokenHealthStatus))
      .map((a) => [a.id, a.platform]),
  )
  if (refused.size === 0) return []
  return posts.filter((p) => {
    if (p.status !== 'scheduled' || p.deletedAt || !p.accountId) return false
    const platform = refused.get(p.accountId)
    if (!platform || !firstCommentFor(p.platformMetadata, p.accountId)) return false
    const settings = (p.platformMetadata as Record<string, Record<string, unknown> | undefined> | undefined)?.[p.accountId]
    return !isStoryPublish(platform, settings?.publishType)
  })
}

export const accountDisplayName =(a: SocialAccount): string => a.accountName || a.accountHandle || a.platform
