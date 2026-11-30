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
