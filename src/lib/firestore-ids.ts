/**
 * Whether a string can name a Firestore document at all.
 *
 * Firestore refuses some ids outright rather than reporting them missing: a
 * lookup throws `3 INVALID_ARGUMENT` for `__placeholder__`, because ids of the
 * form `__.*__` are reserved. An AI client can pass exactly that as a post id
 * to `add_media`, and `attachMedia` would answer with a 500 instead of "post
 * not found". Ids reach these lookups from AI clients and the
 * REST API, so anything that cannot be a document is answered as missing
 * before Firestore is asked.
 *
 * The rules are Firestore's own: non-empty, at most 1,500 bytes, no `/`, not
 * `.` or `..`, and not `__…__`.
 */
export function isDocumentId(id: unknown): id is string {
  if (typeof id !== 'string' || id.length === 0) return false
  if (id === '.' || id === '..' || id.includes('/')) return false
  if (/^__.*__$/.test(id)) return false
  return new TextEncoder().encode(id).length <= 1500
}
