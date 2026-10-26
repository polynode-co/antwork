/**
 * Which accounts the composer selects when it opens a saved post.
 *
 * The composer keeps a local snapshot of its state (`compose-state-<wid>`),
 * and when that snapshot is newer than the post it wins: it holds edits not
 * saved yet. But it is written by a timer, also while a post is still loading,
 * and the account list arrives on its own subscription. A snapshot taken in
 * that gap carries an empty selection that nobody chose.
 *
 * On 2026-10-22 that empty selection won on every open of a draft: the post
 * loaded once from the workspace list, the accounts arrived, then the
 * `?postId=` API fallback returned and loaded it a second time from the
 * snapshot. The snapshot is rewritten on every visit, so the draft kept
 * opening with "Pick where this post goes" while its document had an account.
 */

/**
 * The selection a loaded post opens with: the snapshot's when it has one,
 * else the post's own accounts. An empty snapshot selection is never an edit
 * worth keeping over the post's binding: a post with an account cannot be
 * published without one, and an empty one is what the loading gap writes.
 */
export function selectionForLoadedPost(
  snapshotSelection: readonly string[] | null | undefined,
  postAccountIds: readonly string[],
): string[] {
  if (snapshotSelection && snapshotSelection.length > 0) return [...snapshotSelection]
  return [...postAccountIds]
}

