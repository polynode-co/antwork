import type { Firestore } from 'firebase-admin/firestore';

/** A post a web-app send created in place of a draft that no longer exists. */
export interface ReplacementPost {
  postId: string;
  status: string;
  platform: string;
  accountId: string | null;
}

/**
 * The posts that replaced the draft `postId` in `workspaceId`.
 *
 * The composer sends a loaded draft as fresh posts and deletes the draft; each
 * new post stores the draft ids it replaced (`replacesPostIds`). A link to the
 * draft (an AI's post card, a bookmark) then points at nothing, so the web
 * route answers with where it went instead of a bare 404 (#2988). Same lookup
 * as MCP `get_post` (`get_posts_replacing` in agent-service).
 *
 * The caller checks the user's access to `workspaceId` first: this reveals
 * post ids in it.
 */
export async function postsReplacing(
  db: Firestore,
  postId: string,
  workspaceId: string
): Promise<ReplacementPost[]> {
  const snap = await db
    .collection('posts')
    .where('replacesPostIds', 'array-contains', postId)
    .limit(10)
    .get();
  return snap.docs
    .filter((doc) => {
      const data = doc.data();
      return data.workspaceId === workspaceId && !data.deletedAt;
    })
    .map((doc) => {
      const data = doc.data();
      return {
        postId: doc.id,
        status: typeof data.status === 'string' ? data.status : '',
        platform: typeof data.platform === 'string' ? data.platform : '',
        accountId: typeof data.accountId === 'string' ? data.accountId : null,
      };
    });
}

const EDITABLE = new Set(['draft', 'scheduled', 'failed', 'pending_approval']);

/** Which replacement a link to the old draft should open: one still editable, else the first. */
export function replacementToOpen(replacedBy: readonly ReplacementPost[]): {
  post: ReplacementPost;
  editable: boolean;
} | null {
  if (replacedBy.length === 0) return null;
  const editable = replacedBy.find((p) => EDITABLE.has(p.status));
  return editable ? { post: editable, editable: true } : { post: replacedBy[0], editable: false };
}
