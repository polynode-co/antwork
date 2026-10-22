/**
 * Send a stored post: publish it now, or schedule it, past the checks every
 * dispatch runs. The one sequence behind the agent's `publish-post` and
 * `schedule-post` routes and the API's `POST /api/v1/posts/{id}/publish`,
 * `/schedule` and the campaign twins, so a post is refused for the same
 * reasons whichever way it is sent.
 *
 * In order, each before anything is written:
 *
 * 1. published already: nothing to send;
 * 2. bound to a platform;
 * 3. the dispatch guards (`dispatchRefusal`: over the limit, no text, media
 *    missing or wrong, a video too long, no TikTok audience);
 * 4. a Pinterest pin has a board (an MCP or API draft never passed the
 *    composer's board picker);
 * 5. `commitPost` (the plan's quota, the daily cap, the posting guards), which
 *    throws its refusal before anything is queued.
 *
 * Callers own the auth, the "is it this caller's post" check and the answer's
 * shape: the agent's routes answer with the payloads the tools relay, the API
 * with its codes.
 */

import { FieldValue } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import type { QuotaSurface } from '@/lib/quota-helpers';
import { commitPost, PostQuotaExceededError } from './commit-post';
import { dispatchRefusal } from './dispatch-guards';
import { isDailyCapRefusal, type DailyCapRefusal } from './daily-cap';
import { pinterestBoardBlocker } from './pinterest-board-gate';
import { isPostingGuardRefusal, type PostingGuardRefusal } from './posting-guards';
import { schedulePostById } from './schedule-post';

type Json = Record<string, unknown>;

export type SendRefusalKind =
  | { kind: 'published' }
  | { kind: 'not_bound' }
  /** A dispatch guard's payload (`{error, message, …}`), as `dispatchRefusal` returns it. */
  | { kind: 'dispatch'; refusal: Json }
  | { kind: 'pinterest_board'; message: string }
  /** `commitPost` refused: the plan, the daily cap, or a posting guard. */
  | { kind: 'commit'; error: PostQuotaExceededError | DailyCapRefusal | PostingGuardRefusal };

export type SendOutcome =
  | { ok: true; platform: string; at: Date; cloudTaskName: string | null }
  | { ok: false; refusal: SendRefusalKind };

export interface SendInput {
  postId: string;
  /** The post as read by the caller, who checked it is theirs. */
  post: Json;
  workspaceId: string;
  surface: QuotaSurface;
}

/** Steps 1 to 4: null when the post may be committed. */
async function sendRefusal(input: SendInput): Promise<SendRefusalKind | null> {
  const { postId, post, workspaceId } = input;
  if (post.status === 'published') return { kind: 'published' };
  const platform = post.platform as string | undefined;
  if (!platform) return { kind: 'not_bound' };

  const guard = await dispatchRefusal(postId, post, workspaceId);
  if (guard) return { kind: 'dispatch', refusal: guard };

  if (platform === 'pinterest' && typeof post.accountId === 'string') {
    const message = await pinterestBoardBlocker(post.accountId, post.platformMetadata);
    if (message) return { kind: 'pinterest_board', message };
  }
  return null;
}

/** `commitPost`'s refusals as an outcome; anything else is rethrown. */
function commitOutcome(error: unknown): SendOutcome {
  if (isDailyCapRefusal(error) || error instanceof PostQuotaExceededError || isPostingGuardRefusal(error)) {
    // The plan or the account has no room: a product outcome each caller
    // answers in its own shape.
    return { ok: false, refusal: { kind: 'commit', error } };
  }
  throw error;
}

/**
 * Publish a stored post now: committed with a delivery time of now, its
 * previous attempt's outcome cleared, and a Cloud Task with no delay.
 */
export async function publishPostById(input: SendInput): Promise<SendOutcome> {
  const { postId, post, workspaceId, surface } = input;
  const refused = await sendRefusal(input);
  if (refused) return { ok: false, refusal: refused };
  const platform = post.platform as string;
  const db = getAdminDb();

  // Commit before minting the task, so a refused post never gets a live
  // publish queued behind it.
  const deliverAt = new Date();
  try {
    await commitPost({
      postId,
      ownerId: post.ownerId as string,
      workspaceId,
      toStatus: 'scheduled',
      deliverAt,
      surface,
    });
  } catch (error) {
    // error-reporting: log-only — `commitOutcome` returns a commit refusal and
    // rethrows anything else to the caller's own reporting.
    return commitOutcome(error);
  }

  // Clear the last attempt's outcome before queuing this one. `publish_post`
  // in the agent waits on `platformStatus.<platform>`, and a failure left
  // over from an earlier attempt read as this attempt's answer: on
  // 2026-10-08 the MCP reported "account needs to be reconnected" for a
  // publish that went out a minute later. Before the task, so the publish
  // route's own write cannot land first and be erased.
  await db.collection('posts').doc(postId).update({
    [`platformStatus.${platform}`]: FieldValue.delete(),
    errorMessage: FieldValue.delete(),
  });

  // The funnel's middle step for a publish of an existing draft. Everything
  // goes through Cloud Tasks, so this is a scheduled publish with a zero
  // delay, and `publish_now` is true by construction. Same property set as
  // the other emitters.
  await captureServer(post.ownerId as string, EVENTS.POST_SCHEDULED, {
    post_id: postId,
    workspace_id: workspaceId,
    platform,
    publish_now: true,
    campaign_id: (post.campaignId as string | undefined) ?? null,
    scheduled_for: deliverAt.toISOString(),
  });

  // One account, one task.
  const cloudTaskName = await CloudTasksService.schedulePost(postId, deliverAt, platform, true);

  await db.collection('posts').doc(postId).update({
    cloudTaskName,
    updatedAt: new Date(),
  });

  return { ok: true, platform, at: deliverAt, cloudTaskName };
}

/**
 * Schedule a stored post at `at` (already checked to be in the future and in
 * the window): the same checks as a publish, then `schedulePostById`, which
 * commits, mints the task, replaces an old one and emits `post_scheduled`.
 */
export async function scheduleStoredPost(input: SendInput & { at: Date }): Promise<SendOutcome> {
  const { postId, post, workspaceId, surface, at } = input;
  const refused = await sendRefusal(input);
  if (refused) return { ok: false, refusal: refused };
  const platform = post.platform as string;
  try {
    const { cloudTaskName } = await schedulePostById({
      postId,
      workspaceId,
      ownerId: post.ownerId as string,
      at,
      platform,
      surface,
      previous: post,
    });
    return { ok: true, platform, at, cloudTaskName };
  } catch (error) {
    // error-reporting: log-only — `commitOutcome` returns a commit refusal and
    // rethrows anything else (Cloud Tasks) to the caller's own reporting.
    return commitOutcome(error);
  }
}
