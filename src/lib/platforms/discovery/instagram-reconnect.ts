import { usesInstagramGraph } from '@/lib/platforms/instagram/graph-host'
import type { SocialAccount } from '@/types/database'

type InstagramLike = { id?: unknown; platform?: unknown; loginType?: unknown }

/**
 * What the reconnect needs, said by the refusal and by `get_post_context`.
 * The link opens Unified Login, which Meta documents as needing a Business
 * portfolio and no Facebook Page:
 * https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login
 */
export const INSTAGRAM_CREATOR_READS_NEEDS =
  'the Facebook-based Instagram login, which requires access to the Meta Business portfolio that holds the Instagram account'

/**
 * The Instagram account a reconnect would unlock creator reads for, or null.
 *
 * Business Discovery runs on graph.facebook.com only, so any Unified or
 * Facebook Login account in the workspace already reads creators
 * (`discoverPlatformPosts` picks it). Only a workspace whose every Instagram
 * account is on Instagram Login is refused with
 * `instagram_reconnect_for_discovery`; this names the account it would point
 * at (the first), so the notice, `get_post_context` and the refusal agree (#2765).
 */
export function instagramCreatorReadsReconnectTarget(accounts: readonly InstagramLike[]): string | null {
  const instagram = accounts.filter((a) => a.platform === 'instagram')
  if (!instagram.length || instagram.some((a) => !usesInstagramGraph(a as Pick<SocialAccount, 'loginType'>))) return null
  const id = instagram[0].id
  return typeof id === 'string' && id ? id : null
}
