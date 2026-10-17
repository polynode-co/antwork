/**
 * Per-account caches of posts read back from a platform: Home's recent posts
 * (`recent-posts-store.ts`) and the drafting reads (the internal `fetch-posts`
 * route). Both hold the account's own post text, so they go when the account
 * is deleted, not only when they expire.
 */
export const ACCOUNT_POST_CACHE_COLLECTIONS = ['account_recent_posts', 'account_draft_posts'] as const

type Batchable = {
  collection(name: string): { doc(id: string): unknown }
}

/** The cache documents to delete alongside a social account. */
export function accountPostCacheRefs<T>(db: Batchable, accountId: string): T[] {
  return ACCOUNT_POST_CACHE_COLLECTIONS.map(name => db.collection(name).doc(accountId) as T)
}
