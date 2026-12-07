import { getAdminDb } from '@/lib/firebase-admin'
import type { SocialAccount, PlatformPost } from '@/types/database'
import { ensureValidToken } from '@/lib/platforms/common/token-utils'
import { getFetcher, getRefreshFn } from '@/lib/platforms/common/post-fetchers'
import { truncateChars } from '@/lib/platforms/common/truncate'
import {
  RECENT_POSTS_MAX,
  RECENT_POST_TEXT_CHARS,
  selectRecentPosts,
  type RecentPost,
} from '@/lib/home/recent-posts'

/**
 * The cache behind Home's recent posts: one `account_recent_posts/{accountId}`
 * document per account, `{ workspaceId, platform, posts, fetchedAt }`.
 *
 * Deliberately not `posts` documents. Anything there is an Antwork post: it
 * fires `post_published`, counts in the publishing stats and plan limits, and
 * enters the metrics refresh. These are a read-only snapshot of what the
 * platform already has, so they get their own collection, which the rules'
 * default-deny keeps server-only and the warehouse sync does not copy.
 *
 * Imported when Home asks, not when an account connects: an account nobody
 * looks at costs nothing, and the connect callbacks stay untouched.
 */
export const RECENT_POSTS_COLLECTION = 'account_recent_posts'

const HOUR_MS = 60 * 60 * 1000
/** X bills every post read, so it refreshes weekly; the rest daily. */
const REFRESH_AFTER_MS: Record<string, number> = { x: 7 * 24 * HOUR_MS }
const DEFAULT_REFRESH_AFTER_MS = 24 * HOUR_MS
/**
 * A fetch that takes longer is abandoned for this request. The Instagram
 * fetcher sleeps a minute on a 429, and Home must not wait on that.
 */
const FETCH_TIMEOUT_MS = 15_000

export function refreshAfterMs(platform: string): number {
  return REFRESH_AFTER_MS[platform] ?? DEFAULT_REFRESH_AFTER_MS
}

/** A platform fetch reduced to what Home stores. */
export function toRecentPosts(posts: PlatformPost[], now: number): RecentPost[] {
  const mapped: RecentPost[] = posts
    // A YouTube video scheduled in Studio is not published yet.
    .filter(p => !p.scheduledFor)
    .map(p => {
      const publishedAt = p.publishedAt instanceof Date ? p.publishedAt.toISOString() : String(p.publishedAt ?? '')
      const m = p.engagementMetrics ?? {}
      const post: RecentPost = {
        platformPostId: p.platformPostId || p.id,
        text: truncateChars(p.text ?? '', RECENT_POST_TEXT_CHARS),
        publishedAt,
      }
      if (p.mediaType) post.mediaType = p.mediaType
      if (p.permalink) post.permalink = p.permalink
      if (typeof m.likes === 'number') post.likes = m.likes
      if (typeof m.comments === 'number') post.comments = m.comments
      if (typeof m.shares === 'number') post.shares = m.shares
      if (typeof m.views === 'number') post.views = m.views
      return post
    })
    .filter(p => p.text.trim().length > 0)
  return selectRecentPosts(mapped, now)
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`recent posts fetch timed out after ${ms}ms`)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

async function fetchFromPlatform(account: SocialAccount): Promise<PlatformPost[] | null> {
  const fetcher = await getFetcher(account.platform)
  if (!fetcher) return null
  const db = getAdminDb()
  await ensureValidToken(account, account.platform, await getRefreshFn(account.platform))
  // Re-read: the refresh above writes the new token to the document.
  const fresh = await db.collection('social_accounts').doc(account.id).get()
  const refreshed = { id: fresh.id, ...fresh.data() } as SocialAccount
  return fetcher.fetchHistoricalPosts(refreshed, { maxPosts: RECENT_POSTS_MAX })
}

/**
 * An account's recent posts: the cached snapshot while it is fresh, otherwise
 * a new fetch written back. A failed fetch falls back to whatever snapshot
 * exists (stale beats nothing) and throws only when there is none.
 */
export async function loadRecentPosts(account: SocialAccount, now = Date.now()): Promise<RecentPost[]> {
  const db = getAdminDb()
  const ref = db.collection(RECENT_POSTS_COLLECTION).doc(account.id)
  const snap = await ref.get()
  const cached = snap.exists ? snap.data() : undefined
  const cachedPosts = Array.isArray(cached?.posts) ? (cached.posts as RecentPost[]) : null
  const fetchedAt = typeof cached?.fetchedAt === 'number' ? cached.fetchedAt : 0
  if (cachedPosts && now - fetchedAt < refreshAfterMs(account.platform)) return cachedPosts

  try {
    const fetched = await withTimeout(fetchFromPlatform(account), FETCH_TIMEOUT_MS)
    if (fetched === null) return cachedPosts ?? []
    const posts = toRecentPosts(fetched, now)
    await ref.set({ workspaceId: account.workspaceId, platform: account.platform, posts, fetchedAt: now })
    return posts
  } catch (error) {
    if (cachedPosts) return cachedPosts
    throw error
  }
}
