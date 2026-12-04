/**
 * What the Media page reads from `DELETE /api/workspace/:id/media`.
 *
 * A 404 means the library record is already gone, which is what the person
 * asked for, so it counts as deleted. A second press of Delete while the first
 * was still running asked again for files that request had just removed; the
 * 404 failed the whole batch with a delete error (#3312).
 */
export type MediaDeleteOutcome = 'deleted' | 'in_use' | 'failed'

export function mediaDeleteOutcome(status: number): MediaDeleteOutcome {
  if (status === 409) return 'in_use'
  if (status === 404 || (status >= 200 && status < 300)) return 'deleted'
  return 'failed'
}

/** One post that still carries a file, as the 409's `usedInPosts` lists it. */
export interface PostUsingFile {
  id: string
  status: string
  scheduledFor: string | null
}

/** A file the server refused to delete, and the posts that hold it. */
export interface MediaInUse<F extends { id: string; name: string } = { id: string; name: string }> {
  file: F
  posts: PostUsingFile[]
}

/**
 * The posts a 409 `media_in_use` names. An unreadable body gives an empty list:
 * the refusal still stands, it only cannot say which posts.
 */
export async function postsUsingFrom(response: Pick<Response, 'json'>): Promise<PostUsingFile[]> {
  try {
    const body = (await response.json()) as { usedInPosts?: unknown }
    if (!Array.isArray(body.usedInPosts)) return []
    return body.usedInPosts
      .filter((p): p is Record<string, unknown> => typeof p === 'object' && p !== null)
      .map((p) => ({
        id: String(p.id ?? ''),
        status: String(p.status ?? ''),
        scheduledFor: typeof p.scheduledFor === 'string' ? p.scheduledFor : null,
      }))
  } catch {
    // error-reporting: log-only — the refusal is already known from the status;
    // only the post names are lost.
    return []
  }
}

/** A post's date for the refusal line, in the reader's locale. Empty when unreadable. */
export function formatPostDate(iso: string, locale: string): string {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return ''
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(at)
}
