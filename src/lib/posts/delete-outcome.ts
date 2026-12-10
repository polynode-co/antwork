/**
 * Whether a `DELETE /api/posts/delete` answer means the post is gone.
 *
 * The route answers 404 only when the post does not exist (`Post not found`),
 * which is what a delete asked for: another tab, the MCP `delete_post` tool or
 * the REST API removed it first, and the list on screen had not caught up.
 * A 403 or 5xx is still a failure. `DatabaseService.deleteScheduledPost` reads
 * the answer the same way.
 */
export function deleteLeftPostGone(res: { ok: boolean; status: number }): boolean {
  return res.ok || res.status === 404
}
