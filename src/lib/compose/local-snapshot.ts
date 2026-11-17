/**
 * When the composer's local snapshot (`compose-state-<workspaceId>`) may stand
 * in for the saved post it was taken from (#2990).
 *
 * The snapshot is rewritten 500 ms after any state change, including the state
 * set by loading the post itself, so its own `timestamp` says nothing about
 * edits: a composer left open re-stamped a copy nobody touched, and that copy
 * then beat a newer saved post on every open. A video attached over MCP was
 * hidden by it, and the next autosave wrote the old media back over the post.
 *
 * So the snapshot carries `baseUpdatedAt`: the saved post's `updatedAt` it was
 * loaded from, moved forward when this composer saves the post itself. It wins
 * only while the saved post is no newer than that base, meaning nothing else
 * (MCP, the API, another tab) has written the post since. A snapshot equal to
 * the saved post wins harmlessly; one without a base (written before this
 * rule) never does.
 */

export interface SnapshotIdentity {
  draftId?: string | null
  baseUpdatedAt?: number | null
}

export function snapshotStandsInForPost(
  snapshot: SnapshotIdentity | null | undefined,
  postId: string,
  postUpdatedMs: number,
): boolean {
  if (!snapshot || snapshot.draftId !== postId) return false
  const base = snapshot.baseUpdatedAt
  if (typeof base !== 'number' || !Number.isFinite(base)) return false
  // A post with no readable `updatedAt` cannot have been changed after the base.
  if (!Number.isFinite(postUpdatedMs)) return true
  return postUpdatedMs <= base
}

/** `updatedAt` as epoch ms, from a Date, a Firestore Timestamp or a string. NaN when unreadable. */
export function updatedAtMs(value: unknown): number {
  if (value == null) return NaN
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'object' && 'toMillis' in value && typeof (value as { toMillis: unknown }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis()
  }
  if (typeof value === 'string' || typeof value === 'number') return new Date(value).getTime()
  return NaN
}
