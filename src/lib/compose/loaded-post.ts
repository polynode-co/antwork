/**
 * What the composer is editing, as the heading ("Edit post" with a status
 * badge, or "New post") and the send paths read it.
 */
export type LoadedPostStatus = 'draft' | 'scheduled' | 'failed' | 'pending_approval'

/**
 * The status the composer takes from a post it opens. A clone (Duplicate as
 * a draft, Reuse) is a new post until its first save: it has no id, so it is
 * not "Edit post · Draft" (2026-11-20). The save that creates it marks it a
 * draft then.
 */
export function loadedStatusOf(post: { status?: string | null }, { asClone = false }: { asClone?: boolean } = {}): LoadedPostStatus | null {
  if (asClone) return null
  return post.status === 'scheduled' || post.status === 'failed' || post.status === 'pending_approval'
    ? post.status
    : 'draft'
}

/**
 * Each opened post's status as the database holds it now: its `status`, or
 * `null` when it is missing or deleted. A post whose read failed is left out.
 */
export type ServerPostStatuses = ReadonlyMap<string, string | null>

/** The statuses `/api/posts/draft` writes over; it refuses any other one. */
const DRAFT_SAVABLE = new Set(['draft', 'failed'])

/**
 * The silent saves' targets the draft route will take.
 *
 * The composer opens a post from the workspace list, which is read once and
 * not kept live: a post scheduled since (from this composer, another tab, MCP)
 * still reads as a draft there, and a silent draft save of it was refused
 * with `post_not_draft`. So an opened post's status is read again
 * (`readPostStatuses`) and a silent save goes only to a post that read
 * answered draft or failed. A post it has no answer for (not opened from the
 * list, or its read failed) keeps the composer's own verdict.
 */
export function draftSavableTargets<T extends { postId: string }>(
  targets: readonly T[],
  statuses: ServerPostStatuses,
): T[] {
  return targets.filter(target => {
    if (!statuses.has(target.postId)) return true
    const status = statuses.get(target.postId)
    return typeof status === 'string' && DRAFT_SAVABLE.has(status)
  })
}

/**
 * Read the statuses of `postIds` (`ServerPostStatuses`). `read` answers one
 * post's stored document, or `null` when there is none; a read that throws
 * leaves that post out, so the composer falls back to what it already knew.
 */
export async function readPostStatuses(
  postIds: readonly string[],
  read: (postId: string) => Promise<{ status?: unknown; deletedAt?: unknown } | null>,
): Promise<ServerPostStatuses> {
  const statuses = new Map<string, string | null>()
  await Promise.all(Array.from(new Set(postIds)).map(async postId => {
    try {
      const post = await read(postId)
      statuses.set(postId, post && !post.deletedAt && typeof post.status === 'string' ? post.status : null)
    } catch {
      // error-reporting: log-only — without an answer the composer keeps the
      // status it loaded, as it did before this check; the route still refuses
      // a save it should not take.
    }
  }))
  return statuses
}

/**
 * The post the address bar names, read from the live URL only.
 *
 * `useSearchParams` follows a `history.replaceState` in a transition, so for a
 * render or two after the composer strips `postId` it still names the post.
 * A post sent in place (a saved draft, a scheduled post published now) still
 * exists under that id, and the open-from-URL effect, which runs on every
 * render, opened it again over the cleared composer: "Edit post · Draft" with
 * an enabled Schedule on a post already scheduled (2026-11-20).
 */
export function postIdInUrl(search: string): { postId: string | null; isReuse: boolean; reuseFor: string | null } {
  const params = new URLSearchParams(search)
  const reuse = params.get('reuse')
  // `reuse=<accountId>`: a Reuse for that account instead of the post's own,
  // the second-network offer's "Draft it for <account>" (#3626). One param,
  // so every place that strips `reuse` strips it.
  const reuseFor = reuse && reuse !== 'true' && reuse !== 'false' ? reuse : null
  return { postId: params.get('postId') || null, isReuse: reuse === 'true' || reuseFor !== null, reuseFor }
}
