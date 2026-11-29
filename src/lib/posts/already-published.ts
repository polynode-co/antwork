/**
 * The web routes' refusal for a post that already went out (#3613).
 *
 * `PUT /api/posts/update` answers `403` with this `code` when an edit, a
 * reschedule or a Publish now reaches a post the worker already published,
 * and `/api/posts/draft` answers `409` with it. The page that sent it was
 * showing a stale copy, so the answer to it is to read the post again and say
 * it is out, never "try again".
 *
 * A `postIds` batch carries it per row, in `results[].code`.
 */
export const POST_ALREADY_PUBLISHED = 'post_already_published'

/** True when a route's JSON body says the post (or one in a batch) already published. */
export function isAlreadyPublishedRefusal(body: unknown): boolean {
  if (!body || typeof body !== 'object') return false
  const b = body as { code?: unknown; results?: unknown }
  if (b.code === POST_ALREADY_PUBLISHED) return true
  return Array.isArray(b.results) && b.results.some((r) => (r as { code?: unknown } | null)?.code === POST_ALREADY_PUBLISHED)
}
