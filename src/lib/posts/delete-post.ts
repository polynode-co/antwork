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
 * Cleans: pending Cloud Tasks, and (unless preserveAnalytics)
 * the metrics_history subcollection.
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

  // metrics_history subcollection — only when not preserving analytics.
  if (!preserveAnalytics) {
    const deletedMetrics = await deleteSubcollection(postRef, 'metrics_history');
    if (deletedMetrics > 0) {
      console.log(`Deleted ${deletedMetrics} metrics_history docs for post ${postId}`);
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
