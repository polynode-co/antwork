import { getAdminDb } from '@/lib/firebase-admin'
import { ACCOUNT_POST_CACHE_COLLECTIONS } from '@/lib/platforms/account-post-caches'
import { RECENT_POSTS_MAX } from '@/lib/home/recent-posts'

/**
 * How many of an account's posts the platform listed that `get_performance`
 * does not count, from a read Antwork already holds (Home's recent posts, the
 * drafting read). Never a platform call.
 *
 * On 2026-11-06 an AI saw 10 TikTok posts in `get_post_context` and 5 in
 * `get_performance` and filed it as a defect; the report counts only posts
 * Antwork published. `coverage.note` said so in general; this says how many,
 * per account, when Antwork already knows.
 */

export interface ReadbackGap {
  accountId: string
  platform: string
  /** Posts the platform listed in the window that were not published through Antwork. */
  posts: number
  /** The stored read was full, so there may be more. */
  atLeast: boolean
  /** When the stored read was made, ISO: posts after it are not counted on either side. */
  readAt: string
}

export interface StoredRead {
  posts: Array<{ publishedAt?: unknown }>
  fetchedAt: number
  /** The read stopped at its cap: older posts were never listed. */
  capped: boolean
}

const time = (value: unknown): number => (typeof value === 'string' ? Date.parse(value) : NaN)

/**
 * The gap for one account, pure. `antworkPublishedAt` are the account's posts
 * in the report. Both sides are counted in [from, min(to, readAt)], so a post
 * published after the read is on neither. Null when the read says nothing about
 * the window or there is no gap.
 */
export function readbackGap(
  account: { id: string; platform: string },
  read: StoredRead,
  antworkPublishedAt: Array<string | null>,
  window: { from: string; to: string }
): ReadbackGap | null {
  const from = Date.parse(window.from)
  const to = Math.min(Date.parse(window.to), read.fetchedAt)
  if (!(to > from)) return null
  const inWindow = (t: number) => Number.isFinite(t) && t >= from && t <= to
  const listed = read.posts.map((p) => time(p.publishedAt))
  const platformCount = listed.filter(inWindow).length
  const antworkCount = antworkPublishedAt.map(time).filter(inWindow).length
  const gap = platformCount - antworkCount
  if (gap <= 0) return null
  // A full read whose oldest post is inside the window did not reach the window's start.
  const oldest = Math.min(...listed.filter(Number.isFinite))
  return {
    accountId: account.id,
    platform: account.platform,
    posts: gap,
    atLeast: read.capped && oldest >= from,
    readAt: new Date(read.fetchedAt).toISOString(),
  }
}

type CacheDoc = { posts?: unknown; fetchedAt?: unknown; requested?: unknown }

/** Home's import keeps up to RECENT_POSTS_MAX; the drafting read keeps what was asked for. */
function storedRead(data: CacheDoc | undefined, cap: number | null): StoredRead | null {
  if (!data || !Array.isArray(data.posts) || !data.posts.length || typeof data.fetchedAt !== 'number') return null
  const limit = cap ?? (typeof data.requested === 'number' ? data.requested : Infinity)
  return { posts: data.posts as StoredRead['posts'], fetchedAt: data.fetchedAt, capped: data.posts.length >= limit }
}

/**
 * The gaps for the accounts in view, from the newer of each one's stored reads.
 * Best-effort: a failed read answers no gaps, and the note still says what the
 * report counts.
 */
export async function loadReadbackGaps(
  accounts: Array<{ id: string; platform: string }>,
  rows: Array<{ accountId?: string; publishedAt: string | null }>,
  window: { from: string; to: string }
): Promise<ReadbackGap[]> {
  if (!accounts.length) return []
  try {
    const db = getAdminDb()
    const [recentName, draftName] = ACCOUNT_POST_CACHE_COLLECTIONS
    const refs = accounts.flatMap((a) => [db.collection(recentName).doc(a.id), db.collection(draftName).doc(a.id)])
    const snaps = await db.getAll(...refs)
    const gaps: ReadbackGap[] = []
    accounts.forEach((account, i) => {
      const recent = storedRead(snaps[2 * i]?.data() as CacheDoc | undefined, RECENT_POSTS_MAX)
      const draft = storedRead(snaps[2 * i + 1]?.data() as CacheDoc | undefined, null)
      const read = [recent, draft].filter((r): r is StoredRead => !!r).sort((a, b) => b.fetchedAt - a.fetchedAt)[0]
      if (!read) return
      const published = rows.filter((r) => r.accountId === account.id).map((r) => r.publishedAt)
      const gap = readbackGap(account, read, published, window)
      if (gap) gaps.push(gap)
    })
    return gaps
  } catch (error) {
    // error-reporting: log-only — a cache read; without it the answer only omits the count.
    console.warn('[performance] could not read the stored platform reads', { error })
    return []
  }
}
