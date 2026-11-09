import { getAdminDb } from '@/lib/firebase-admin'
import { isDocumentId } from '@/lib/firestore-ids'
import type { SocialAccount } from '@/types/database'
import { getFetcher, getRefreshFn } from '@/lib/platforms/common/post-fetchers'
import { ensureValidToken } from '@/lib/platforms/common/token-utils'
import { isPlatformReadError } from '@/lib/platforms/common/platform-read-error'

/**
 * An account's recent posts, read back from the platform itself (not only the
 * ones Antwork published), with metrics and permalinks.
 *
 * One function for every door: MCP `fetch_platform_posts`
 * (`fetchWorkspacePlatformPosts`, the internal `platform-posts` route),
 * `get_post_context`'s voice samples and
 * `POST /api/v1/accounts/{id}/platform-posts:fetch`.
 *
 * Each call spends the account owner's platform API quota. X also bills
 * Antwork per post a read returns ($0.005 each, deduplicated within a UTC
 * day), so X reads are kept a week in Firestore, the same as Home's
 * (`recent-posts-store.ts`). Its own collection rather than Home's document:
 * Home stores a truncated, filtered selection, and drafting needs the posts as
 * the platform returned them.
 *
 * Only a read that returned posts is kept. An empty one is never cached: it
 * costs nothing to repeat (X bills per post returned), and an X failure on
 * our side (the spend cap) must not be kept a week as "this account has no
 * posts". And a publish
 * through Antwork drops the account's copy (`dropDraftPostsCache`), so a read
 * after it includes the new post.
 */

const DRAFT_POSTS_COLLECTION = 'account_draft_posts'
/** How long a read is kept, per platform. Absent: always read the platform. */
export const PLATFORM_POSTS_CACHE_MS: Readonly<Record<string, number>> = { x: 7 * 24 * 60 * 60 * 1000 }

export interface PlatformPostRow {
  id: string
  text: string
  publishedAt: string | unknown
  engagementMetrics: unknown
  mediaType: unknown
  permalink: unknown
  /** The post's files, where the platform's read gives them: `add_media(url=…)` takes one. */
  mediaUrls?: string[]
}

type DraftCache = { posts?: unknown[]; requested?: number; fetchedAt?: number }

async function cachedPosts(
  accountId: string,
  platform: string,
  maxPosts: number
): Promise<{ posts: unknown[]; fetchedAt: number } | null> {
  const ttl = PLATFORM_POSTS_CACHE_MS[platform]
  if (!ttl) return null
  try {
    const data = (await getAdminDb().collection(DRAFT_POSTS_COLLECTION).doc(accountId).get()).data() as DraftCache | undefined
    if (!data?.posts?.length || typeof data.fetchedAt !== 'number' || Date.now() - data.fetchedAt > ttl) return null
    const fetchedAt = data.fetchedAt
    if (data.posts.length >= maxPosts) return { posts: data.posts.slice(0, maxPosts), fetchedAt }
    // Fewer than asked for is still a hit when the account had no more to give.
    return (data.requested ?? 0) >= maxPosts ? { posts: data.posts, fetchedAt } : null
  } catch {
    // error-reporting: log-only — a cache read; on failure the platform is asked directly.
    return null
  }
}

/**
 * Drop an account's kept drafting read, so the next one asks the platform.
 * Called when Antwork publishes to the account: the kept read predates the
 * post. Best-effort.
 */
export async function dropDraftPostsCache(accountId: string, platform: string): Promise<void> {
  if (!PLATFORM_POSTS_CACHE_MS[platform] || !isDocumentId(accountId)) return
  try {
    await getAdminDb().collection(DRAFT_POSTS_COLLECTION).doc(accountId).delete()
  } catch (error) {
    // error-reporting: log-only — a kept read that outlives a publish is stale for at most a week.
    console.warn('[platform-posts] could not drop the drafting cache', { platform, error })
  }
}

export type FetchPlatformPostsOutcome =
  | {
      ok: true
      posts: unknown[]
      cached: boolean
      /** When the kept read was made, ISO, for a cached answer. */
      fetchedAt?: string
    }
  | {
      ok: false
      reason: 'account_not_found' | 'wrong_workspace' | 'inactive' | 'unsupported_platform'
      message: string
    }
  | {
      ok: false
      /** The platform refused or failed the read: not "no posts". */
      reason: 'platform_error'
      status: number
      message: string
    }

/**
 * Up to `maxPosts` of the account's posts, newest first. `platform` is the
 * platform to read (the caller's, as the agent's route always took it).
 *
 * The order of checks is the route's: the account, its workspace, the X
 * cache (a cached read needs no live token), the token, then the platform.
 * A platform or token failure throws, for the caller to report.
 */
export async function fetchPlatformPosts(input: {
  workspaceId: string
  accountId: string
  platform: string
  maxPosts: number
}): Promise<FetchPlatformPostsOutcome> {
  const { workspaceId, accountId, platform, maxPosts } = input
  const db = getAdminDb()

  if (!isDocumentId(accountId)) return { ok: false, reason: 'account_not_found', message: 'Social account not found' }
  const accountDoc = await db.collection('social_accounts').doc(accountId).get()
  if (!accountDoc.exists) return { ok: false, reason: 'account_not_found', message: 'Social account not found' }
  const account = { id: accountDoc.id, ...accountDoc.data() } as SocialAccount
  if (account.workspaceId !== workspaceId) {
    return { ok: false, reason: 'wrong_workspace', message: 'Account does not belong to workspace' }
  }

  const cached = await cachedPosts(accountId, platform, maxPosts)
  if (cached) return { ok: true, posts: cached.posts, cached: true, fetchedAt: new Date(cached.fetchedAt).toISOString() }

  if (!account.isActive || !account.accessToken) {
    return { ok: false, reason: 'inactive', message: 'Account is inactive or has no token' }
  }

  const refreshFn = await getRefreshFn(platform)
  await ensureValidToken(account, platform, refreshFn)

  // Re-read: the refresh may have written a new token.
  const refreshedDoc = await db.collection('social_accounts').doc(accountId).get()
  const refreshedAccount = { id: refreshedDoc.id, ...refreshedDoc.data() } as SocialAccount

  const fetcher = await getFetcher(platform)
  if (!fetcher) return { ok: false, reason: 'unsupported_platform', message: `Unsupported platform: ${platform}` }

  let posts: Awaited<ReturnType<typeof fetcher.fetchHistoricalPosts>>
  try {
    posts = await fetcher.fetchHistoricalPosts(refreshedAccount, { maxPosts })
  } catch (error) {
    // error-reporting: log-only — the platform said no (a lock, a limit, its
    // outage); the caller tells the user it could not read, rather than "no
    // posts". Anything else is rethrown for the caller to report.
    if (!isPlatformReadError(error)) throw error
    return {
      ok: false,
      reason: 'platform_error',
      status: error.status,
      message: `${platform} did not return the account's posts (HTTP ${error.status}). This is not an empty account; try again later.`,
    }
  }
  const rows: PlatformPostRow[] = posts.map((post) => ({
    id: post.id,
    text: post.text,
    publishedAt: post.publishedAt?.toISOString?.() ?? post.publishedAt,
    engagementMetrics: post.engagementMetrics || null,
    mediaType: post.mediaType,
    permalink: post.permalink,
    ...(post.mediaUrls?.length ? { mediaUrls: post.mediaUrls } : {}),
  }))

  if (PLATFORM_POSTS_CACHE_MS[platform] && rows.length > 0) {
    await db
      .collection(DRAFT_POSTS_COLLECTION)
      .doc(accountId)
      .set({ workspaceId, platform, posts: rows, requested: maxPosts, fetchedAt: Date.now() })
      .catch(() => {
        // error-reporting: log-only — best-effort cache write; the next read refetches.
      })
  }

  return { ok: true, posts: rows, cached: false }
}

/**
 * Why an account cannot be read back at all, or null. LinkedIn closed
 * `r_member_social`, so a personal profile cannot list its own posts; only
 * organization pages can. Ported from the agent (its copy is gone),
 * same sentence.
 */
export function fetchUnsupportedReason(account: Record<string, unknown>): string | null {
  if (account.platform === 'linkedin' && account.accountType !== 'organization') {
    return (
      "LinkedIn doesn't expose an API for personal accounts to read " +
      'their own posts (the r_member_social scope is closed). Only ' +
      'LinkedIn Organization pages can be fetched this way.'
    )
  }
  return null
}
