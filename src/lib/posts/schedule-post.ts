import { FieldValue } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import type { QuotaSurface } from '@/lib/quota-helpers';
import { commitPost } from './commit-post';
import { emitPostEvent } from '@/lib/webhooks/emit';
import type { YouTubeSendOptions } from './youtube-send-gate';

export interface SchedulePostInput {
  postId: string;
  workspaceId: string;
  /** Whose quota the commit spends, and who the funnel event is attributed to. */
  ownerId: string;
  at: Date;
  platform: string;
  surface: QuotaSurface;
  /** The post as read before this call: restored if the task cannot be minted, its task replaced. */
  previous: Record<string, unknown>;
  toStatus?: 'scheduled' | 'published';
  /** False re-commits a post already scheduled at this time without replacing its task. */
  mintTask?: boolean;
  /** Who is sending, for a held send's `approval.requestedBy`. */
  actorId?: string;
  /** Batch posts that move after this one (`CommitPostInput.movingPostIds`). */
  movingPostIds?: readonly string[];
  /** A YouTube post's consent with this send (`CommitPostInput.youtube`). */
  youtube?: YouTubeSendOptions;
}

export interface SchedulePostResult {
  cloudTaskName: string | null;
  /** Held for approval (`commitPost`): no task was minted and no `post_scheduled` sent. */
  pendingApproval?: true;
  /** Held for the YouTube channel owner's yes, not an Agency approval. */
  youtubeConsent?: true;
}

/**
 * The last attempt's failure stored on the post (`platformStatus`,
 * `errorMessage`), or null when there is none to clear. A post with any
 * `success` entry is left alone: the publish worker reads that entry to never
 * send the post twice.
 */
function lastFailure(post: Record<string, unknown>): { platformStatus?: unknown; errorMessage?: unknown } | null {
  const { platformStatus, errorMessage } = post;
  const entries = platformStatus && typeof platformStatus === 'object' ? Object.values(platformStatus) : [];
  if (entries.some((e) => e === 'success' || (e as { status?: unknown } | null)?.status === 'success')) return null;
  const failure = {
    ...(entries.length > 0 ? { platformStatus } : {}),
    ...(errorMessage ? { errorMessage } : {}),
  };
  return Object.keys(failure).length > 0 ? failure : null;
}

/**
 * Commit an existing post to `scheduled` (or `published`) and give it the Cloud
 * Task that publishes it.
 *
 * A post that failed before is a new send: its old failure is cleared in the
 * same write as the commit, as a retry does (`requeueFailedPost`), so no
 * surface shows the failure, or offers a Retry, on a post that is scheduled.
 *
 * The one sequence behind every "schedule this post" on the server: the agent's
 * `schedule-post` route, a web edit that schedules or reschedules
 * (`/api/posts/update`) and the agent's `update-post` route. Each caller does
 * its own request checks (the time is valid and in the window, the post is
 * theirs, a Pinterest post has a board) and renders the refusals in its own
 * shape; this owns the order of the writes.
 *
 * Commit before minting the task. The other order mints a task first and would
 * leave a live publish scheduled for a post the quota just refused.
 *
 * Mint the new task before cancelling the old one, and put the post back if
 * minting fails. The other order cancelled a reschedule's existing task and
 * then left the post marked scheduled with no task at all, which publishes
 * nothing and tells nobody.
 *
 * A send held for approval stops at the commit: `commitPost` already wrote
 * `pending_approval` and cancelled any old task, so there is nothing to mint.
 *
 * @throws PostQuotaExceededError | DailyCapRefusal | PostingGuardRefusal from
 *   `commitPost`, before anything is written. Anything else (Cloud Tasks) after
 *   the post was put back as it was.
 */
export async function schedulePostById(input: SchedulePostInput): Promise<SchedulePostResult> {
  const { postId, workspaceId, ownerId, at, platform, surface, previous } = input;
  const toStatus = input.toStatus ?? 'scheduled';
  const postRef = getAdminDb().collection('posts').doc(postId);

  // Only for a new send. A re-commit that keeps its task (`mintTask: false`)
  // is the same one, so what its attempts recorded stays.
  const failure = toStatus === 'scheduled' && input.mintTask !== false ? lastFailure(previous) : null;

  const committed = await commitPost({
    postId,
    ownerId,
    workspaceId,
    toStatus,
    deliverAt: at,
    surface,
    actorId: input.actorId,
    movingPostIds: input.movingPostIds,
    ...(failure ? { fields: { platformStatus: FieldValue.delete(), errorMessage: FieldValue.delete() } } : {}),
    ...(input.youtube ? { youtube: input.youtube } : {}),
  });
  // Optional chaining: a mocked `commitPost` in older tests answers nothing.
  if (committed?.status === 'pending_approval') {
    return { cloudTaskName: null, pendingApproval: true, ...(committed.youtubeConsent ? { youtubeConsent: true as const } : {}) };
  }

  let cloudTaskName: string | null = null;
  if (toStatus === 'scheduled' && input.mintTask !== false) {
    try {
      cloudTaskName = await CloudTasksService.schedulePost(postId, at, platform, false);
    } catch (error) {
      await postRef.update({
        status: previous.status ?? 'draft',
        scheduledFor: previous.scheduledFor ?? FieldValue.delete(),
        ...(failure ?? {}),
        updatedAt: new Date(),
      });
      throw error;
    }

    const existingTask = previous.cloudTaskName;
    if (typeof existingTask === 'string' && existingTask) {
      await CloudTasksService.cancelScheduledPost(existingTask);
    }
    await postRef.update({ cloudTaskName, updatedAt: new Date() });
  }

  // The funnel's middle step, for every path that schedules an existing post:
  // the MCP two-step (`create_post` then `schedule_post`), and a draft saved in
  // compose or over MCP then scheduled from the web. `posts/create` emits for
  // a post created already scheduled. Same property set everywhere, so they
  // aggregate (`post-scheduled-coverage.test.ts`).
  await captureServer(ownerId, EVENTS.POST_SCHEDULED, {
    post_id: postId,
    workspace_id: workspaceId,
    platform,
    publish_now: toStatus === 'published',
    campaign_id: (previous.campaignId as string | undefined) ?? null,
    scheduled_for: at.toISOString(),
  });
  if (toStatus !== 'published') await emitPostEvent('post.scheduled', postId, workspaceId);

  return { cloudTaskName };
}
