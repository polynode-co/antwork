import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { workspaceBillingOwner } from '@/lib/workspace-access';
import { isDocumentId } from '@/lib/firestore-ids';
import { captureServer } from '@/lib/server-analytics';
import { reportServerError } from '@/lib/server-error-reporting';
import { EVENTS } from '@/lib/events';
import { deletePostWithCascade } from '@/lib/posts/delete-post';
import { getPlatformDisplayName } from '@/lib/platform-utils';
import {
  IDEAS_COLLECTION,
  MAX_IDEAS_PER_WORKSPACE,
  deriveTitle,
  gate,
  refuse,
  validateIdeaFields,
  type IdeaDoc,
  type IdeaRefusal,
  type IdeaSurface,
} from './ideas';

/**
 * "Move to Ideas": unscheduled drafts become ideas, account dropped.
 *
 * Why: a backlog imported as drafts before Ideas existed can be moved over
 * in bulk. Web (the
 * Drafts tab's selection bar on Posts), MCP (`update_post(post_ids=…,
 * status="idea")`) and nothing else reach it.
 *
 * Each draft answers alone: a post that is not a draft, or not in this
 * workspace, is refused and the rest go on. Text (with its hashtags), media
 * and the https links in the text are kept; account, platform and settings
 * are dropped. The draft is then deleted the way the Posts page deletes one
 * (`deletePostWithCascade`).
 *
 * Idempotent: the idea's id comes from the post's (`post-<postId>`) and is
 * written only if absent, so a retry after a half-done move (idea written,
 * draft not yet deleted) finishes the delete without a second idea, and a
 * post already moved answers `alreadyMoved`.
 */

export const MAX_MOVE_BATCH = 50;

export type MovedPost = { postId: string; ideaId: string; alreadyMoved?: true };
export type NotMovedPost = { postId: string; code: string; message: string };

export function ideaIdForPost(postId: string): string {
  return `post-${postId}`;
}

const LINK = /https:\/\/[^\s)>\]]+/g;

/** The idea a draft becomes: its text (hashtags kept), its media, its https links. */
export function ideaFieldsFromPost(post: Record<string, unknown>): Record<string, unknown> {
  const content = (post.content ?? {}) as { text?: unknown; hashtags?: unknown; mediaUrls?: unknown };
  const text = typeof content.text === 'string' ? content.text.trim() : '';
  const tags = Array.isArray(content.hashtags)
    ? content.hashtags
        .filter((h): h is string => typeof h === 'string' && h.trim().length > 0)
        .map((h) => (h.startsWith('#') ? h : `#${h}`))
        .filter((h) => !text.includes(h))
    : [];
  const notes = [text, tags.join(' ')].filter(Boolean).join('\n\n');
  const links = Array.from(new Set(notes.match(LINK) ?? [])).slice(0, 10);
  const mediaUrls = Array.isArray(content.mediaUrls) ? content.mediaUrls.filter((u): u is string => typeof u === 'string') : [];
  const platform = typeof post.platform === 'string' && post.platform ? post.platform : null;
  return {
    notes,
    links,
    mediaUrls,
    source: platform ? `${getPlatformDisplayName(platform)} draft` : 'Draft',
  };
}

export async function movePostsToIdeas(
  userId: string,
  workspaceId: string,
  postIds: unknown,
  surface: IdeaSurface,
): Promise<
  | IdeaRefusal
  | { ok: true; moved: MovedPost[]; notMoved: NotMovedPost[]; movedCount: number; notMovedCount: number }
> {
  const g = await gate(userId, workspaceId, true);
  if (g) return g;
  const ids = Array.isArray(postIds)
    ? Array.from(new Set(postIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0).map((id) => id.trim())))
    : [];
  if (ids.length === 0) return refuse('invalid_posts', '`postIds` is required: the drafts to move.', 'postIds');
  if (ids.length > MAX_MOVE_BATCH) {
    return refuse('invalid_posts', `Up to ${MAX_MOVE_BATCH} drafts at a time; send the rest in another call.`, 'postIds');
  }

  const db = getAdminDb();
  const ideas = db.collection(IDEAS_COLLECTION);
  let open = (await ideas.where('workspaceId', '==', workspaceId).where('convertedAt', '==', null).count().get()).data().count;
  const ownerId = await workspaceBillingOwner(workspaceId, userId);
  const moved: MovedPost[] = [];
  const notMoved: NotMovedPost[] = [];
  const no = (postId: string, code: string, message: string) => notMoved.push({ postId, code, message });

  for (const postId of ids) {
    if (!isDocumentId(postId)) {
      no(postId, 'post_not_found', 'No post with this id in the workspace.');
      continue;
    }
    const ideaId = ideaIdForPost(postId);
    const ideaRef = ideas.doc(ideaId);
    try {
      const snap = await db.collection('posts').doc(postId).get();
      const post = snap.exists ? (snap.data() as Record<string, unknown>) : null;
      if (!post || post.deletedAt || post.workspaceId !== workspaceId) {
        const earlier = await ideaRef.get();
        if (earlier.exists && (earlier.data() as IdeaDoc).workspaceId === workspaceId) {
          moved.push({ postId, ideaId, alreadyMoved: true });
        } else {
          no(postId, 'post_not_found', 'No post with this id in the workspace.');
        }
        continue;
      }
      if (post.status !== 'draft') {
        no(postId, 'not_a_draft', `Only unscheduled drafts move to Ideas; this post is ${String(post.status ?? 'not a draft')}.`);
        continue;
      }
      const checked = validateIdeaFields(ideaFieldsFromPost(post), false);
      if (!checked.ok) {
        no(postId, checked.code, checked.message);
        continue;
      }
      const f = checked.fields;
      const created = post.createdAt instanceof Timestamp ? post.createdAt : Timestamp.now();
      const doc: IdeaDoc = {
        workspaceId,
        ownerId,
        createdBy: userId,
        title: deriveTitle(f.title ?? '', f.notes ?? ''),
        notes: f.notes ?? '',
        links: f.links ?? [],
        mediaUrls: f.mediaUrls ?? [],
        source: f.source ?? null,
        surface,
        // The draft's own age, so the oldest-first backlog keeps its order.
        createdAt: created,
        updatedAt: Timestamp.now(),
        convertedAt: null,
        convertedPostIds: [],
        fromPostId: postId,
      };
      const limitHit = open >= MAX_IDEAS_PER_WORKSPACE;
      const wrote = await db.runTransaction(async (tx) => {
        const existing = await tx.get(ideaRef);
        if (existing.exists) return false;
        if (limitHit) return null;
        tx.create(ideaRef, doc);
        return true;
      });
      if (wrote === null) {
        no(postId, 'idea_limit_reached', `A workspace keeps up to ${MAX_IDEAS_PER_WORKSPACE} open ideas.`);
        continue;
      }
      if (wrote) open += 1;
      await deletePostWithCascade(postId, { userId, requireMembership: true });
      moved.push({ postId, ideaId, ...(wrote ? {} : { alreadyMoved: true as const }) });
    } catch (error) {
      await reportServerError(error, 'ideas.from_posts', { distinctId: userId, workspaceId });
      no(postId, 'move_failed', 'Could not move this draft; it is unchanged or already an idea. Try again.');
    }
  }

  await captureServer(
    userId,
    EVENTS.DRAFTS_MOVED_TO_IDEAS,
    { workspace_id: workspaceId, requested: ids.length, moved: moved.length },
    undefined,
    surface === 'mcp' ? { surface: 'mcp' } : undefined,
  );
  return { ok: true, moved, notMoved, movedCount: moved.length, notMovedCount: notMoved.length };
}
