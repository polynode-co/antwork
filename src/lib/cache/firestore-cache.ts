/**
 * Simple in-memory cache with TTL for Firestore document reads.
 * Eliminates redundant reads during AI generation flows where the same
 * brand DNA / workspace documents are fetched multiple times per request chain.
 *
 * Default TTL: 5 minutes. Brand DNA and workspace data change rarely (manual user edits),
 * so a short TTL is sufficient to avoid stale data while preventing redundant reads.
 */

interface CacheEntry<T> {
  data: T;
  expires: number;
}

class FirestoreCache {
  private cache = new Map<string, CacheEntry<unknown>>();

  get<T>(key: string): T | null {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expires) {
      this.cache.delete(key);
      return null;
    }
    return entry.data as T;
  }

  set<T>(key: string, data: T, ttlMs = 300_000): void {
    this.cache.set(key, { data, expires: Date.now() + ttlMs });
  }

  invalidate(key: string): void {
    this.cache.delete(key);
  }

  /**
   * Invalidate all keys matching a prefix (e.g. "voice_profiles:ws123" pattern).
   */
  invalidateByPrefix(prefix: string): void {
    for (const key of Array.from(this.cache.keys())) {
      if (key.startsWith(prefix)) {
        this.cache.delete(key);
      }
    }
  }
}

export const firestoreCache = new FirestoreCache();
