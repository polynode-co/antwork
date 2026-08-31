import { getAdminDb, admin } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { isWorkspaceMember } from '@/lib/workspace-access';
import type { ScheduledPost } from '@/types/database';

const SUPPORTED_PLATFORMS = ['linkedin', 'x', 'youtube', 'threads', 'facebook', 'instagram', 'tiktok', 'pinterest'] as const;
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
   * Keep the metrics_history subcollection and soft-delete the post instead of hard-deleting.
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
}

async function deleteSubcollection(
  parentRef: FirebaseFirestore.DocumentReference,
  subcollection: string
): Promise<number> {
  const db = getAdminDb();
  let total = 0;
  while (true) {
    const snapshot = await parentRef.collection(subcollection).limit(400).get();
    if (snapshot.empty) break;
    const batch = db.batch();
    snapshot.docs.forEach(doc => batch.delete(doc.ref));
    await batch.commit();
    total += snapshot.size;
    if (snapshot.size < 400) break;
  }
  return total;
}

/**
 * Delete a post's rows from the flat `post_metric_snapshots` mirror.
 *
 * Not a subcollection, so `deleteSubcollection` cannot reach it — the rows are
 * top-level and keyed `${postId}_${platform}_${date}`. Queried by `postId`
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
    console.warn(`Failed to clear post_metric_snapshots for post ${postId}:`, error);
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
 * Cleans: pending Cloud Tasks, and (unless preserveAnalytics) BOTH homes of
 * the post's engagement history — the `metrics_history` subcollection and the
 * flat `post_metric_snapshots` mirror the warehouse syncs. Adding a third place
 * that stores metrics means adding a third delete here.
 *
 * Optionally queues per-platform Cloud Tasks that remove the post from the
 * native social network (LinkedIn, X, etc.).
 */
export async function deletePostWithCascade(
  postId: string,
  options: DeletePostOptions = {}
): Promise<DeletePostResult> {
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
  if (options.deleteFromPlatforms) {
    const publishedPlatforms = getPublishedPlatforms(post);
    if (options.deleteFromPlatforms === true) {
      queuedPlatforms = publishedPlatforms;
    } else if (Array.isArray(options.deleteFromPlatforms)) {
      queuedPlatforms = options.deleteFromPlatforms.filter((p): p is SupportedPlatform =>
        SUPPORTED_PLATFORMS.includes(p as SupportedPlatform) && publishedPlatforms.includes(p as SupportedPlatform)
      );
    }
    // Single-account: at most one published platform per post.
    if (queuedPlatforms.length > 0) {
      await CloudTasksService.schedulePostDeletion(postId, queuedPlatforms[0]);
    }
  }

  // Cancel any pending publish task.
  if (post.cloudTaskName) {
    await CloudTasksService.cancelScheduledPost(post.cloudTaskName);
  }

  // Engagement history — only when not preserving analytics.
  //
  // TWO homes, so two deletes. `metrics_history` is the subcollection the
  // rollup reads; `post_metric_snapshots` is the flat top-level mirror the
  // PostHog warehouse syncs, which exists because the warehouse source cannot
  // reach a subcollection. Deleting only the first left the mirror orphaned —
  // and orphaned rows do not merely linger, they sync, so a hard-deleted post
  // would keep reporting engagement in every SQL query over that table.
  if (!preserveAnalytics) {
    const deletedMetrics = await deleteSubcollection(postRef, 'metrics_history');
    if (deletedMetrics > 0) {
      console.log(`Deleted ${deletedMetrics} metrics_history docs for post ${postId}`);
    }
    const deletedFlat = await deleteFlatMetricSnapshots(postId);
    if (deletedFlat > 0) {
      console.log(`Deleted ${deletedFlat} post_metric_snapshots docs for post ${postId}`);
    }
  }

  // 3. The post itself.
  const softDeleted = preserveAnalytics && isPublished;
  if (softDeleted) {
    await postRef.update({
      deletedAt: admin.firestore.Timestamp.now(),
      deletedBy: options.userId ?? null,
      updatedAt: admin.firestore.Timestamp.now(),
    });
  } else {
    await postRef.delete();
  }

  return { postId, softDeleted, platformDeletionQueuedFor: queuedPlatforms };
}
