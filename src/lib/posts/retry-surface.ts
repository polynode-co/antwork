/**
 * Who re-queued a failed post (`requeueFailedPost` in `retry-post.ts`, #3041):
 * the web's Retry button, the user's AI (`publish_post` on a failed post), the
 * REST API, the Slack button, or Antwork's own retry of a failure on its side.
 *
 * Kept apart from `retry-post.ts` so the publish route can read it without
 * loading the re-queue itself.
 */
export type RetrySurface = 'web' | 'mcp' | 'api' | 'slack' | 'internal_retry';

/**
 * `retry_surface` for the publish events: who re-queued the post, or null when
 * this send is not a retry. Read with `publishTrigger`, so a stamp left by an
 * earlier retry never rides along on a send that is not one.
 */
export function retrySurfaceOf(post: { publishTrigger?: string; retrySurface?: string }): string | null {
  return post.publishTrigger === 'retry' ? post.retrySurface ?? 'unknown' : null;
}
