import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import type { CommentPage } from './types';

/**
 * A short-lived copy of a post's first page of comments, for networks that
 * bill every comment read (X: $0.005 per post returned). Opening the panel
 * twice, or the AI reading the same post again, costs nothing for
 * `cacheTtlMs` (the registry, per network).
 *
 * `comment_cache/{postId}`, server-only (firestore.rules). `expireAt` is the
 * Firestore TTL field (firestore.indexes.json); TTL deletion is lazy, so a
 * read also checks it. A reply from Antwork deletes the document, so the
 * next read shows it. Only the first page is kept: a `cursor` read always
 * goes to the network.
 *
 * Every failure here is a cache miss, never a refusal: the live read is the
 * fallback.
 */

export const COMMENT_CACHE_COLLECTION = 'comment_cache';

export interface CacheKey {
  platform: string;
  accountId: string;
  platformPostId: string;
  /** How many comments the read asked the network for. */
  limit: number;
}

interface CachedDoc extends CacheKey {
  /** The `CommentPage`, as JSON: nested replies carry `undefined`, which Firestore refuses. */
  page: string;
  cachedAt: Timestamp;
  expireAt: Timestamp;
}

export interface CachedComments {
  page: CommentPage;
  cachedAt: Date;
}

/**
 * The cached page, when it is fresh, for the same account and post, and
 * holds at least `limit` comments (or the whole list: no next page).
 */
export async function readCachedComments(postId: string, key: CacheKey, now = Date.now()): Promise<CachedComments | null> {
  try {
    const snap = await getAdminDb().collection(COMMENT_CACHE_COLLECTION).doc(postId).get();
    if (!snap.exists) return null;
    const doc = snap.data() as Partial<CachedDoc>;
    if (!doc.expireAt || doc.expireAt.toMillis() <= now) return null;
    if (doc.platform !== key.platform || doc.accountId !== key.accountId || doc.platformPostId !== key.platformPostId) return null;
    const page = JSON.parse(doc.page ?? '') as CommentPage;
    if ((doc.limit ?? 0) < key.limit && page.nextCursor) return null;
    return { page, cachedAt: doc.cachedAt?.toDate() ?? new Date(now) };
  } catch (error) {
    // error-reporting: log-only — a cache read that fails is a miss; the live read follows.
    console.warn('[comments] cache read failed for post %s:', postId, error);
    return null;
  }
}

export async function writeCachedComments(postId: string, key: CacheKey, page: CommentPage, ttlMs: number, now = Date.now()): Promise<void> {
  const doc: CachedDoc = {
    ...key,
    page: JSON.stringify(page),
    cachedAt: Timestamp.fromMillis(now),
    expireAt: Timestamp.fromMillis(now + ttlMs),
  };
  try {
    await getAdminDb().collection(COMMENT_CACHE_COLLECTION).doc(postId).set(doc);
  } catch (error) {
    // error-reporting: log-only — best-effort write; the next read goes to the network.
    console.warn('[comments] cache write failed for post %s:', postId, error);
  }
}

export async function invalidateCachedComments(postId: string): Promise<void> {
  try {
    await getAdminDb().collection(COMMENT_CACHE_COLLECTION).doc(postId).delete();
  } catch (error) {
    // error-reporting: log-only — the copy expires on its own within the TTL.
    console.warn('[comments] cache invalidation failed for post %s:', postId, error);
  }
}
