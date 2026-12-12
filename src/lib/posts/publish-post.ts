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
 * 3. a TikTok post's settings: the user's answers for this post, checked
 *    against live creator info (`resolveTikTokDispatch`), or
 *    `tiktok_choices_needed` with everything to ask;
 * 3b. the dispatch guards (`dispatchRefusal`: over the limit, no text, media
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
import { resolveTikTokDispatch } from '@/lib/platforms/tiktok/dispatch-settings';
import type { YouTubeSendOptions } from './youtube-send-gate';

type Json = Record<string, unknown>;

export type SendRefusalKind =
  /** `post`: the live post, so the refusal can say where to change it (#2696). */
  | { kind: 'published'; post?: Json }
  | { kind: 'not_bound' }
  /** A dispatch guard's payload (`{error, message, …}`), as `dispatchRefusal` returns it. */
  | { kind: 'dispatch'; refusal: Json }
  | { kind: 'pinterest_board'; message: string }
  /** `commitPost` refused: the plan, the daily cap, or a posting guard. */
  | { kind: 'commit'; error: PostQuotaExceededError | DailyCapRefusal | PostingGuardRefusal };

export type SendOutcome =
  /**
   * `pendingApproval`: the workspace requires approval and this post has none,
   * so `commitPost` held it (`pending_approval`); nothing is queued yet and
   * `at` is the time it asked for.
   */
  | { ok: true; platform: string; at: Date; cloudTaskName: string | null; pendingApproval?: true; youtubeConsent?: true }
  | { ok: false; refusal: SendRefusalKind };

export interface SendInput {
  postId: string;
  /** The post as read by the caller, who checked it is theirs. */
  post: Json;
  workspaceId: string;
  surface: QuotaSurface;
  /**
   * A TikTok post's settings as the user answered them for this send (MCP
   * `tiktok_settings`, the API's `tiktokSettings`). Checked against live
   * creator info and written to this post only once every check passes.
   */
  tiktokSettings?: unknown;
  /** Who is sending, for a held send's `approval.requestedBy`. */
  actorId?: string;
  /** A YouTube post: the owner's yes with this send, or a hold instead of a refusal (`youtube-send-gate.ts`). */
  youtube?: YouTubeSendOptions;
}

/** API surfaces word the TikTok next step with the API's field names. */
function tiktokCaller(surface: QuotaSurface): 'mcp' | 'api' {
  return String(surface).startsWith('api') ? 'api' : 'mcp';
}

/**
 * Steps 1 to 4: a refusal, or the post as it will be committed (with this
 * send's TikTok settings applied) and the settings to write.
 */
async function sendRefusal(
  input: SendInput,
  action: 'publish' | 'schedule',
): Promise<{ refusal: SendRefusalKind } | { refusal: null; platformMetadata: Json | null }> {
  const { postId, workspaceId } = input;
  let { post } = input;
  if (post.status === 'published') return { refusal: { kind: 'published', post } };
  const platform = post.platform as string | undefined;
  if (!platform) return { refusal: { kind: 'not_bound' } };

  const tiktok = await resolveTikTokDispatch({
    postId,
    post,
    workspaceId,
    settings: input.tiktokSettings,
    caller: tiktokCaller(input.surface),
    action,
  });
  if (!tiktok.ok) return { refusal: { kind: 'dispatch', refusal: tiktok.refusal } };
  post = tiktok.post;

  const guard = await dispatchRefusal(postId, post, workspaceId);
  if (guard) return { refusal: { kind: 'dispatch', refusal: guard } };

  if (platform === 'pinterest' && typeof post.accountId === 'string') {
    const message = await pinterestBoardBlocker(post.accountId, post.platformMetadata);
    if (message) return { refusal: { kind: 'pinterest_board', message } };
  }
  return { refusal: null, platformMetadata: tiktok.platformMetadata };
}

/** This send's TikTok settings, on this post, before it is committed. */
async function writeTikTokSettings(postId: string, platformMetadata: Json | null): Promise<void> {
  if (!platformMetadata) return;
  await getAdminDb().collection('posts').doc(postId).update({ platformMetadata, updatedAt: new Date() });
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
  const checked = await sendRefusal(input, 'publish');
  if (checked.refusal) return { ok: false, refusal: checked.refusal };
  const platform = post.platform as string;
  const db = getAdminDb();
  await writeTikTokSettings(postId, checked.platformMetadata);

  // Commit before minting the task, so a refused post never gets a live
  // publish queued behind it.
  const deliverAt = new Date();
  try {
    const committed = await commitPost({
      postId,
      ownerId: post.ownerId as string,
      workspaceId,
      toStatus: 'scheduled',
      deliverAt,
      surface,
      publishNow: true,
      actorId: input.actorId,
      ...(input.youtube ? { youtube: input.youtube } : {}),
    });
    // Held for approval: the approval replays this publish, so nothing more here.
    if (committed?.status === 'pending_approval') {
      return {
        ok: true,
        platform,
        at: deliverAt,
        cloudTaskName: null,
        pendingApproval: true,
        ...(committed.youtubeConsent ? { youtubeConsent: true as const } : {}),
      };
    }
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
export async function scheduleStoredPost(
  input: SendInput & { at: Date; movingPostIds?: readonly string[] },
): Promise<SendOutcome> {
  const { postId, post, workspaceId, surface, at } = input;
  const checked = await sendRefusal(input, 'schedule');
  if (checked.refusal) return { ok: false, refusal: checked.refusal };
  const platform = post.platform as string;
  await writeTikTokSettings(postId, checked.platformMetadata);
  try {
    const { cloudTaskName, pendingApproval, youtubeConsent } = await schedulePostById({
      postId,
      workspaceId,
      ownerId: post.ownerId as string,
      at,
      platform,
      surface,
      previous: post,
      actorId: input.actorId,
      movingPostIds: input.movingPostIds,
      ...(input.youtube ? { youtube: input.youtube } : {}),
    });
    return {
      ok: true,
      platform,
      at,
      cloudTaskName,
      ...(pendingApproval ? { pendingApproval } : {}),
      ...(youtubeConsent ? { youtubeConsent } : {}),
    };
  } catch (error) {
    // error-reporting: log-only — `commitOutcome` returns a commit refusal and
    // rethrows anything else (Cloud Tasks) to the caller's own reporting.
    return commitOutcome(error);
  }
}
