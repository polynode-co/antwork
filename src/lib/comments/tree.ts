import type { Comment } from './types';

/**
 * A flat thread as one nesting level: comments on the post, each with every
 * reply under it, however deep: comments newest first, as every network's
 * own list and the AI's "latest 20" read them, replies oldest first, as a
 * conversation reads.
 *
 * Networks that return a whole thread (Mastodon's context, Bluesky's thread)
 * nest as deep as people reply. The panel and the AI both read one level: a
 * reply to a reply sits under the comment that started it, with `parentId`
 * still naming the one it answered.
 *
 * `rootId` is the post's own id; a comment whose parent is unknown (the
 * network dropped a deleted one from the thread) counts as top-level.
 */
export function nestOneLevel(flat: Comment[], rootId: string): Comment[] {
  const byId = new Map(flat.map((c) => [c.id, c]));
  const topOf = (c: Comment): Comment => {
    let current = c;
    const seen = new Set<string>();
    while (current.parentId && current.parentId !== rootId && byId.has(current.parentId) && !seen.has(current.id)) {
      seen.add(current.id);
      current = byId.get(current.parentId)!;
    }
    return current;
  };

  const top: Comment[] = [];
  const replies = new Map<string, Comment[]>();
  for (const c of flat) {
    const head = topOf(c);
    if (head === c) top.push({ ...c, replies: [] });
    else replies.set(head.id, [...(replies.get(head.id) ?? []), { ...c, replies: undefined }]);
  }
  const oldestFirst = (a: Comment, b: Comment) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '');
  return top
    .map((c) => ({ ...c, replies: (replies.get(c.id) ?? []).sort(oldestFirst) }))
    .sort((a, b) => oldestFirst(b, a));
}
