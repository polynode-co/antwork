import { createHash } from 'node:crypto'
import { Timestamp } from 'firebase-admin/firestore'
import { getAdminDb } from '@/lib/firebase-admin'
import type { DiscoveredPost, ScoreBasis } from './types'

/**
 * Firestore for viral discovery: a 24-hour copy of each read, and the weekly
 * X budget per workspace owner. Both server-only (firestore.rules), both with
 * an `expireAt` Firestore TTL field (firestore.indexes.json); TTL deletion is
 * lazy, so a read checks the date too.
 *
 * The copy is the ranked result only, never a corpus: the networks' terms
 * allow reading at request time, not keeping their posts (X forbids training
 * on them, YouTube caps storage at 30 days). A day is the most it is kept.
 */

export const DISCOVERY_CACHE_COLLECTION = 'discovery_cache'
export const DISCOVERY_USAGE_COLLECTION = 'discovery_usage'
export const DISCOVERY_CACHE_TTL_MS = 24 * 60 * 60 * 1000

/**
 * Uncached X reads a workspace owner may make in a week. X bills each post a
 * read returns: at the 25-post cap, 20 reads is about $2.50 a week.
 */
export const X_DISCOVERY_WEEKLY_READS = 20

export interface CacheKeyParts {
  platform: string
  source: string
  /** The query or handle, as sent. Compared case-insensitively. */
  term: string
  sinceDays: number
  /** Mastodon: the server, whose view of the network is its own. */
  scope?: string
}

export function discoveryCacheKey(parts: CacheKeyParts): string {
  const raw = JSON.stringify([parts.platform, parts.source, parts.term.trim().toLowerCase(), parts.sinceDays, parts.scope ?? ''])
  return createHash('sha256').update(raw).digest('hex').slice(0, 40)
}

export interface CachedDiscovery {
  posts: DiscoveredPost[]
  scoreBasis: ScoreBasis
  cachedAt: Date
}

interface CacheDoc {
  posts: string
  scoreBasis: ScoreBasis
  /** How many posts the read asked the network for. */
  requested: number
  cachedAt: Timestamp
  expireAt: Timestamp
}

/**
 * A fresh copy holding at least `limit` posts, or every post the network had
 * (it returned fewer than were asked for). `limit` 0: any fresh copy, whole.
 */
export async function readDiscoveryCache(key: string, limit: number, now = Date.now()): Promise<CachedDiscovery | null> {
  try {
    const snap = await getAdminDb().collection(DISCOVERY_CACHE_COLLECTION).doc(key).get()
    if (!snap.exists) return null
    const doc = snap.data() as Partial<CacheDoc>
    if (!doc.expireAt || doc.expireAt.toMillis() <= now || typeof doc.posts !== 'string') return null
    const posts = JSON.parse(doc.posts) as DiscoveredPost[]
    const exhausted = posts.length < (doc.requested ?? 0)
    if (limit > 0 && posts.length < limit && !exhausted) return null
    return { posts: limit > 0 ? posts.slice(0, limit) : posts, scoreBasis: doc.scoreBasis ?? 'set', cachedAt: doc.cachedAt?.toDate() ?? new Date(now) }
  } catch (error) {
    // error-reporting: log-only — a cache read that fails is a miss; the live read follows.
    console.warn('[discovery] cache read failed:', error)
    return null
  }
}

export async function writeDiscoveryCache(
  key: string,
  value: { posts: DiscoveredPost[]; scoreBasis: ScoreBasis; requested: number; platform: string; source: string },
  now = Date.now(),
): Promise<void> {
  const doc: CacheDoc & { platform: string; source: string } = {
    platform: value.platform,
    source: value.source,
    posts: JSON.stringify(value.posts),
    scoreBasis: value.scoreBasis,
    requested: value.requested,
    cachedAt: Timestamp.fromMillis(now),
    expireAt: Timestamp.fromMillis(now + DISCOVERY_CACHE_TTL_MS),
  }
  try {
    await getAdminDb().collection(DISCOVERY_CACHE_COLLECTION).doc(key).set(doc)
  } catch (error) {
    // error-reporting: log-only — best-effort write; the next read goes to the network.
    console.warn('[discovery] cache write failed:', error)
  }
}

/** The ISO week a moment falls in, UTC: `2026-W45`. */
export function isoWeekKey(now: Date): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const day = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - day)
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1)
  const week = Math.ceil(((d.getTime() - yearStart) / 86_400_000 + 1) / 7)
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}

/**
 * Take one uncached X read from the owner's week, or say none is left.
 * Taken before the read, in a transaction, so two calls at once cannot both
 * take the last one; a read that then fails still counts, which errs on the
 * side of the bill.
 */
export async function takeXDiscoveryRead(
  ownerId: string,
  now = new Date(),
): Promise<{ ok: true; used: number } | { ok: false; used: number; resetsAt: string }> {
  const week = isoWeekKey(now)
  const db = getAdminDb()
  const ref = db.collection(DISCOVERY_USAGE_COLLECTION).doc(`${ownerId}_${week}`)
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref)
    const used = Number((snap.data() as { xReads?: unknown } | undefined)?.xReads ?? 0)
    if (used >= X_DISCOVERY_WEEKLY_READS) return { ok: false as const, used, resetsAt: nextIsoWeekStart(now).toISOString() }
    tx.set(
      ref,
      {
        ownerId,
        week,
        // The read above is inside the transaction, so this is the counter, not a guess.
        xReads: used + 1,
        expireAt: Timestamp.fromDate(new Date(nextIsoWeekStart(now).getTime() + 7 * 86_400_000)),
      },
    )
    return { ok: true as const, used: used + 1 }
  })
}

/** Monday 00:00 UTC after `now`. */
export function nextIsoWeekStart(now: Date): Date {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const day = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 8 - day)
  return d
}
