import { canDeleteFromPlatform } from '@/lib/posts/platform-deletion';
import { getAdminDb } from '@/lib/firebase-admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { isWorkspaceMember, workspaceBillingOwner } from '@/lib/workspace-access';
import { youtubeForceSslRequestedFor } from '@/lib/socials/youtube-scopes';
import type { ScheduledPost } from '@/types/database';
import { isDocumentId } from '@/lib/firestore-ids';

const SUPPORTED_PLATFORMS = ['linkedin', 'x', 'youtube', 'threads', 'facebook', 'instagram', 'tiktok', 'pinterest', 'bluesky', 'discord', 'mastodon', 'telegram', 'google_business', 'slack'] as const;
type SupportedPlatform = typeof SUPPORTED_PLATFORMS[number];

export interface DeletePostOptions {
  /**
   * Also delete the post from the native platform(s) it was published to.
   * `true`  — every platform the post was successfully published to.
   * `string[]` — only these platforms (filtered to those that were actually published).
   * `false`/omitted — leave platform posts live.
   */
  deleteFromPlatforms?: boolean | string[];
  /**
   * Keep the post's engagement snapshots and soft-delete the post instead of hard-deleting.
   * Defaults to true for posts with status='published' so historical analytics survive deletion.
   */
  preserveAnalytics?: boolean;
  /** User ID to record as the deleter on soft-delete. */
  userId?: string;
  /**
   * When true, require `userId` to be a member of the post's workspace before
   * deleting. Set by user-facing callers to prevent cross-tenant deletion;
   * internal callers that already validated workspace scope leave it off.
   */
  requireMembership?: boolean;
}

export interface DeletePostResult {
  postId: string;
  softDeleted: boolean;
  platformDeletionQueuedFor: string[];
  /**
   * Asked for, published there, but Antwork cannot delete it there: remove it
   * in the platform's app (Instagram, TikTok, and YouTube where the channel
   * lacks `youtube.force-ssl`).
   */
  platformDeletionUnsupported: string[];
}

/**
 * Delete a post's engagement snapshots.
 *
 * The rows are top-level and keyed `${postId}_${platform}_${date}`. Queried by `postId`
 * rather than reconstructed from the id, because the platform set is not known
 * here and a post that changed binding has rows under more than one.
 *
 * Best-effort: an analytics mirror must not be able to fail a deletion the user
 * asked for. A leftover row is a wrong number in a dashboard; a thrown error
 * here would leave the post itself undeleted, which is worse.
 */
async function deleteFlatMetricSnapshots(postId: string): Promise<number> {
  const db = getAdminDb();
  let total = 0;
  try {
    for (;;) {
      const snapshot = await db
        .collection('post_metric_snapshots')
        .where('postId', '==', postId)
        .limit(400)
        .get();
      if (snapshot.empty) break;
      const batch = db.batch();
      snapshot.docs.forEach(doc => batch.delete(doc.ref));
      await batch.commit();
      total += snapshot.size;
      if (snapshot.size < 400) break;
    }
  } catch (error) {
    // error-reporting: log-only — see the note above. The next run of the
    // backfill script reconciles, and the rows are analytics-only.
    console.warn('Failed to clear post_metric_snapshots for post %s:', postId, error);
  }
  return total;
}

function getPublishedPlatforms(post: ScheduledPost): SupportedPlatform[] {
  const platforms: SupportedPlatform[] = [];
  const status = post.platformStatus || {};
  for (const platform of SUPPORTED_PLATFORMS) {
    const entry = status[platform];
    const isSuccess =
      entry === 'success' ||
      (typeof entry === 'object' && entry !== null && 'status' in entry && entry.status === 'success');
    if (isSuccess) platforms.push(platform);
  }
  return platforms;
}

/**
 * Delete (or soft-delete) a post and cascade-clean its associated data.
 *
 * Cleans: pending Cloud Tasks, and (unless preserveAnalytics) the post's
 * engagement snapshots in `post_metric_snapshots`. That collection is the
 * single home for them; adding a second place that stores metrics means adding
 * a second delete here, which is the bug this comment exists to prevent.
 *
 * Optionally queues per-platform Cloud Tasks that remove the post from the
 * native social network (LinkedIn, X, etc.).
 */
export async function deletePostWithCascade(
  postId: string,
  options: DeletePostOptions = {}
): Promise<DeletePostResult> {
  if (!isDocumentId(postId)) {
    throw new Error('Post not found');
  }
  const adminDb = getAdminDb();
  const postRef = adminDb.collection('posts').doc(postId);
  const postDoc = await postRef.get();

  if (!postDoc.exists) {
    throw new Error('Post not found');
  }

  const post = { id: postDoc.id, ...postDoc.data() } as ScheduledPost;

  if (options.requireMembership) {
    const allowed = await isWorkspaceMember(options.userId, post.workspaceId);
    if (!allowed) {
      throw new Error('Unauthorized');
    }
  }

  const isPublished = post.status === 'published';
  const preserveAnalytics = options.preserveAnalytics ?? isPublished;

  // Queue platform-side deletion first — we need platformStatus[platform].postId intact.
  let queuedPlatforms: string[] = [];
  let unsupportedPlatforms: string[] = [];
  if (options.deleteFromPlatforms) {
    const publishedPlatforms = getPublishedPlatforms(post);
    if (options.deleteFromPlatforms === true) {
      queuedPlatforms = publishedPlatforms;
    } else if (Array.isArray(options.deleteFromPlatforms)) {
      queuedPlatforms = options.deleteFromPlatforms.filter((p): p is SupportedPlatform =>
        SUPPORTED_PLATFORMS.includes(p as SupportedPlatform) && publishedPlatforms.includes(p as SupportedPlatform)
      );
    }
    // Reported, not queued: a task here could only fail (see platform-deletion.ts).
    // YouTube needs the owner's youtube.force-ssl, read only when YouTube is asked for.
    const youtubeManage =
      queuedPlatforms.includes('youtube') && typeof post.workspaceId === 'string'
        ? youtubeForceSslRequestedFor(await workspaceBillingOwner(post.workspaceId, ''))
        : false;
    unsupportedPlatforms = queuedPlatforms.filter(p => !canDeleteFromPlatform(p, { youtubeManage }));
    queuedPlatforms = queuedPlatforms.filter(p => canDeleteFromPlatform(p, { youtubeManage }));
    // Single-account: at most one published platform per post.
    if (queuedPlatforms.length > 0) {
      const platform = queuedPlatforms[0];
      const entry = (post.platformStatus as Record<string, unknown> | undefined)?.[platform];
      const platformPostId =
        typeof entry === 'object' && entry !== null && 'postId' in entry && typeof entry.postId === 'string'
          ? entry.postId
          : undefined;
      await CloudTasksService.schedulePostDeletion(
        postId,
        platform,
        platformPostId && post.accountId ? { platformPostId, accountId: post.accountId } : undefined
      );
    }
  }

  // Cancel any pending publish task.
  if (post.cloudTaskName) {
    await CloudTasksService.cancelScheduledPost(post.cloudTaskName);
  }

  // Engagement history — only when not preserving analytics.
  //
  // One home: the flat, top-level `post_metric_snapshots`. It replaced the
  // `metrics_history` subcollection, which the PostHog warehouse source could
  // not reach. Orphaned rows here do not merely linger, they SYNC, so a
  // hard-deleted post would keep reporting engagement in SQL with no post left
  // to explain it.
  if (!preserveAnalytics) {
    const deletedFlat = await deleteFlatMetricSnapshots(postId);
    if (deletedFlat > 0) {
      console.log(`Deleted ${deletedFlat} post_metric_snapshots docs for post ${postId}`);
    }
  }

  // 3. The post itself.
  const softDeleted = preserveAnalytics && isPublished;
  if (softDeleted) {
    await postRef.update({
      deletedAt: Timestamp.now(),
      deletedBy: options.userId ?? null,
      // What was asked of the networks, so get_post can say whether the
      // platform-side delete is still queued (`deletedPostTombstone`).
      platformDeletionQueuedFor: queuedPlatforms,
      platformDeletionUnsupported: unsupportedPlatforms,
      updatedAt: Timestamp.now(),
    });
  } else if (!isPublished && spentCredits(post) && typeof post.ownerId === 'string') {
    // An X post that spent prepaid X credits (`commitPost`) and never went
    // out: X billed nothing, so the credits go back, with the delete.
    const { link, post: posts } = spentCredits(post)!;
    await adminDb.runTransaction(async (tx) => {
      tx.delete(postRef);
      tx.update(adminDb.collection('users').doc(post.ownerId as string), {
        ...(link > 0 ? { xLinkCredits: FieldValue.increment(link) } : {}),
        ...(posts > 0 ? { xPostCredits: FieldValue.increment(posts) } : {}),
      });
    });
  } else {
    await postRef.delete();
  }

  return {
    postId,
    softDeleted,
    platformDeletionQueuedFor: queuedPlatforms,
    platformDeletionUnsupported: unsupportedPlatforms,
  };
}

/** The X credits a post spent when committed (`commit-post.ts`), or null. */
function spentCredits(post: unknown): { link: number; post: number } | null {
  const p = post as { xLinkCredit?: unknown; xPostCredits?: unknown };
  const link = p.xLinkCredit === true ? 1 : 0;
  const posts = Math.max(0, Math.floor(Number(p.xPostCredits) || 0));
  return link + posts > 0 ? { link, post: posts } : null;
}
