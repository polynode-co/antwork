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
  /**
   * Every saved post this state edits: the open post, or each version of a
   * multi-account post (whose save leaves `draftId` null). `[]` means a new
   * post that was never saved. Absent on snapshots written before it existed.
   */
  postIds?: string[] | null
}

/** The saved posts a snapshot edits, from the open post and its other versions. */
export function snapshotPostIds(
  draftId: string | null | undefined,
  versionPostIds: readonly (string | null | undefined)[] = [],
): string[] {
  return Array.from(new Set([draftId, ...versionPostIds].filter((id): id is string => !!id)))
}

/**
 * Whether a New post (no `postId` in the URL) may open with this snapshot.
 *
 * Only a snapshot of a post that was never saved. A copy of an edit, a
 * scheduled post's or a multi-account post's, carries that post's accounts
 * and time: restored into New post, one click on its publish button sent the
 * same posts a second time (2026-11-20). A snapshot from before `postIds`
 * existed cannot say what it was, so it is not restored either.
 */
export function snapshotRestorableAsNewPost(snapshot: SnapshotIdentity | null | undefined): boolean {
  if (!snapshot || snapshot.draftId) return false
  return Array.isArray(snapshot.postIds) && snapshot.postIds.length === 0
}

export function snapshotStandsInForPost(
  snapshot: SnapshotIdentity | null | undefined,
  postId: string,
  postUpdatedMs: number,
): boolean {
  if (!snapshot) return false
  const edits = snapshot.draftId === postId || (Array.isArray(snapshot.postIds) && snapshot.postIds.includes(postId))
  if (!edits) return false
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

/** The newest readable `updatedAt` (ms) among a post's versions. NaN when none is readable. */
export function latestUpdatedMs(values: readonly unknown[]): number {
  const times = values.map(updatedAtMs).filter(Number.isFinite)
  return times.length > 0 ? Math.max(...times) : NaN
}

export interface ComposerIdentity {
  content: string
  mediaCount: number
  /** The open saved post, if any. */
  draftId: string | null
  /** The open multi-account post's versions, if any. */
  campaignEdit: { postIdByAccount: Record<string, string> } | null
}

/**
 * The composer holds a new post's text or media that was never saved. An
 * opened post, single or multi-account, is saved already: what it holds is an
 * edit of that post, never a new post to keep.
 */
export function holdsUnsavedNewPost(state: ComposerIdentity): boolean {
  if (state.draftId) return false
  if (state.campaignEdit && Object.keys(state.campaignEdit.postIdByAccount).length > 0) return false
  return state.content.trim().length > 0 || state.mediaCount > 0
}

/**
 * What a Duplicate link (`?postId=…&reuse=true`) does with what is on screen:
 * load the copy, or ask first when a never-saved new post would be lost. It
 * never saves anything by itself: that auto-save once wrote a full second copy
 * of the post edited last, and the Duplicate never showed (2026-11-20).
 */
export function reuseOpenAction(state: ComposerIdentity): 'load' | 'ask' {
  return holdsUnsavedNewPost(state) ? 'ask' : 'load'
}
