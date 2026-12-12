/**
 * Change an existing post: the one server-side writer behind the composer's
 * saves (`/api/posts/update`) and MCP `update_post` (the agent's `update-post`
 * route).
 *
 * Each field group has two modes, because the two callers mean different
 * things by an edit:
 *
 * - `content: {replace}` writes the whole `content` object (the composer holds
 *   the whole post); `{set: {text?, hashtags?}}` writes only those fields, so
 *   media and tags stay (MCP).
 * - `platformMetadata: {replace}` writes the whole map (composer);
 *   `{merge: {[accountId]: {key: value | null}}}` writes one setting at a time
 *   and deletes a setting given `null`, so a Pinterest board change keeps the
 *   pin title (MCP).
 *
 * The rules are the same for both:
 *
 * - a post is read-only once it is `published`, or once ANY `platformStatus`
 *   succeeded: an edit here would not reach the live post (a live post's text
 *   changes through `editPublishedPost`, on platforms that allow it);
 * - only `draft`, `scheduled`, `failed` and `pending_approval` posts are edited;
 * - a caller sets `status` to `draft`, `scheduled` or `published` only
 *   (`STATUS_ALLOWLIST`). `pending_approval` and `failed` are written by the
 *   engine, so no surface can mark a post approved-looking or held by hand;
 * - approvals (Agency): moving a held post to `draft` withdraws it; changing
 *   an approved post's text, media or account deletes its approval, and a
 *   scheduled one is sent through `commitPost` again, which holds it for a new
 *   approval when the workspace requires one;
 * - scheduling, and moving a scheduled post to a new time, goes through
 *   `schedulePostById`, so `commitPost` re-checks the plan quota, the daily cap
 *   and the posting guards every time;
 * - a new text (or account) on a scheduled post, at its own time or a new one,
 *   is checked for repeats (`assertNotDuplicate`) before anything is written,
 *   so the post stays as it was, still scheduled, when it is refused;
 * - moving a scheduled post back to `draft` cancels its Cloud Task;
 * - `updatedBy` is the verified actor, never a value from the request body.
 *
 * Order: the checks that need nothing written (who may edit, the time, the
 * dispatch guards for MCP), then the field write, then the schedule. A
 * schedule refused by the quota, the daily cap, a posting guard or a Pinterest
 * account with no board keeps the edit: the post is saved, not scheduled, as
 * the refusal says.
 */

import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { pinterestBoardBlocker } from './pinterest-board-gate';
import { isBeyondOwnerHorizon } from './schedule-horizon';
import { PostQuotaExceededError } from './commit-post';
import { isDailyCapRefusal, type DailyCapRefusal } from './daily-cap';
import { assertNotDuplicate, isPostingGuardRefusal, type PostingGuardRefusal } from './posting-guards';
import { assessPost } from './post-readiness';
import { isApproved } from './approval-gate';
import { schedulePostById } from './schedule-post';
import { unschedulePostById } from './unschedule-post';
import { reportYouTubeConsentInvalidated, youtubeConsentLost } from '@/lib/platforms/youtube/consent';

type Json = Record<string, unknown>;

export type ContentChange = { replace: Json } | { set: { text?: string; hashtags?: string[] } };
export type MetadataChange = { replace: Json } | { merge: Record<string, Record<string, unknown>> };

export interface UpdatePostInput {
  postId: string;
  /** The verified user making the edit. Written as `updatedBy`. */
  actorId: string;
  /**
   * The workspace the caller is acting in (internal routes). Omitted on the
   * web, where the actor must be a member of the post's own workspace.
   */
  workspaceId?: string;
  /** The post doc, when the caller already read it. */
  post?: Json;
  content?: ContentChange;
  platformMetadata?: MetadataChange;
  /** Rebind to this account, its platform already resolved by the caller. */
  account?: { id: string; platform: string };
  /** A string sets it; `null` or `''` removes it. */
  campaignId?: string | null;
  goal?: string;
  status?: string;
  scheduledFor?: Date;
  /** Who is editing: the composer, MCP `update_post`, or `PATCH /api/v1/posts/{id}`. */
  surface: 'web' | 'mcp' | 'api';
  /**
   * Run the dispatch guards (`assessPost`, phase `dispatch`) on the post as it
   * will be, before anything is written, when the edit schedules it.
   */
  dispatchGuards?: boolean;
  baseUrl?: string;
  /** Batch posts that move after this one (`CommitPostInput.movingPostIds`); MCP `update_post(updates)`. */
  movingPostIds?: readonly string[];
  /**
   * A draft being scheduled: the caller's own account check (the web's token
   * check, `sendTokenRefusal`), run after the dispatch guards and before
   * anything is written, as `createPosts` orders them. A refusal answers
   * `{kind: 'account', refusal}` with the caller's own body.
   */
  draftAccountCheck?: (accountId: string, at: Date) => Promise<Json | null>;
}

export type UpdateRefusal =
  | { kind: 'not_found' }
  | { kind: 'forbidden' }
  | { kind: 'published' }
  | { kind: 'not_editable'; status: unknown }
  /** A `status` no caller may write (anything but draft, scheduled, published). */
  | { kind: 'invalid_status'; status: unknown }
  | { kind: 'schedule_in_past'; at: Date }
  | { kind: 'schedule_too_far' }
  | { kind: 'scheduled_for_required' }
  | { kind: 'not_bound' }
  | { kind: 'dispatch'; refusal: Json }
  | { kind: 'pinterest_board'; message: string }
  | { kind: 'quota'; error: PostQuotaExceededError }
  | { kind: 'daily_cap'; error: DailyCapRefusal }
  /**
   * `saved: false`: an in-place edit of a scheduled post refused as a repeat
   * before anything was written; the post is unchanged and still scheduled.
   * Otherwise the edit is saved and only the new schedule was refused.
   */
  | { kind: 'posting_guard'; error: PostingGuardRefusal; saved?: false }
  /** `draftAccountCheck` refused the draft's account; nothing was written. */
  | { kind: 'account'; refusal: Json }
  /** Cloud Tasks failed after the edit was written; the post was put back to its old schedule. */
  | { kind: 'schedule_failed'; error: unknown };

export type UpdatePostOutcome =
  /** `pendingApproval`: the schedule was held for a person to approve (`commitPost`); nothing is queued. */
  | { ok: true; postId: string; cloudTaskName?: string; committed: boolean; pendingApproval?: true }
  | { ok: false; refusal: UpdateRefusal };

const EDITABLE_STATUSES = new Set(['draft', 'scheduled', 'failed', 'pending_approval']);

/**
 * The only statuses a caller may ask for. Before 2026-10-28 any string was
 * written raw, which would have let any surface set `pending_approval` (or
 * clear it) around the approvals gate.
 */
const STATUS_ALLOWLIST = new Set(['draft', 'scheduled', 'published']);

const UPDATE_QUOTA_SURFACE = { web: 'web_update', mcp: 'mcp_update', api: 'api_update' } as const;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const asDate = (value: unknown): Date | null => {
  const date = (value as { toDate?: () => Date } | undefined)?.toDate?.() ?? value;
  return date instanceof Date && !Number.isNaN(date.getTime()) ? date : null;
};

/** Did any platform report this post live? */
function anyPlatformPublished(platformStatus: unknown): boolean {
  if (!isObject(platformStatus)) return false;
  return Object.values(platformStatus).some(
    (s) => s === 'success' || (isObject(s) && s.status === 'success')
  );
}

/**
 * Null when the post may be edited, else why not. Exported so the agent's
 * route can refuse before it creates a Pinterest board for an edit that will
 * never be written.
 */
export function editRefusal(post: Json): Extract<UpdateRefusal, { kind: 'published' | 'not_editable' }> | null {
  if (post.status === 'published' || anyPlatformPublished(post.platformStatus)) return { kind: 'published' };
  if (!EDITABLE_STATUSES.has(String(post.status))) return { kind: 'not_editable', status: post.status };
  return null;
}

const textOf = (post: Json): string => {
  const text = isObject(post.content) ? post.content.text : undefined;
  return typeof text === 'string' ? text : '';
};

/** Text, hashtags and media as one comparable value. */
function contentKey(content: unknown): string {
  const c = isObject(content) ? content : {};
  return JSON.stringify([c.text ?? '', c.hashtags ?? [], c.mediaUrls ?? []]);
}

/**
 * Does this edit change what a reviewer approved: the text, hashtags, media or
 * the account it goes to? A time change does not.
 */
function changesApprovedContent(post: Json, next: Json): boolean {
  return contentKey(post.content) !== contentKey(next.content) || post.accountId !== next.accountId;
}

/** The post as it will read after the edit, for the dispatch guards. */
function candidate(post: Json, input: UpdatePostInput, postId: string): Json {
  const content: Json = { ...(isObject(post.content) ? post.content : {}) };
  if (input.content && 'replace' in input.content) Object.assign(content, input.content.replace);
  if (input.content && 'set' in input.content) {
    const { text, hashtags } = input.content.set;
    if (text !== undefined) content.text = text;
    if (hashtags !== undefined) content.hashtags = hashtags;
  }
  let metadata: Json = isObject(post.platformMetadata) ? { ...post.platformMetadata } : {};
  if (input.platformMetadata && 'replace' in input.platformMetadata) metadata = { ...input.platformMetadata.replace };
  if (input.platformMetadata && 'merge' in input.platformMetadata) {
    for (const [acc, fields] of Object.entries(input.platformMetadata.merge)) {
      const merged: Json = { ...(isObject(metadata[acc]) ? (metadata[acc] as Json) : {}), ...fields };
      metadata[acc] = Object.fromEntries(Object.entries(merged).filter(([, v]) => v !== null && v !== undefined));
    }
  }
  return {
    ...post,
    id: postId,
    content,
    platformMetadata: metadata,
    ...(input.account ? { accountId: input.account.id, platform: input.account.platform } : {}),
  };
}

export async function updatePost(input: UpdatePostInput): Promise<UpdatePostOutcome> {
  const { postId, actorId, surface } = input;
  const db = getAdminDb();
  const postRef = db.collection('posts').doc(postId);

  let post = input.post;
  if (!post) {
    const snap = await postRef.get();
    if (!snap.exists) return { ok: false, refusal: { kind: 'not_found' } };
    post = snap.data() ?? {};
  }
  const workspaceId = post.workspaceId as string | undefined;
  if (input.workspaceId !== undefined) {
    if (workspaceId !== input.workspaceId) return { ok: false, refusal: { kind: 'not_found' } };
  } else if (!(await isWorkspaceMember(actorId, workspaceId))) {
    return { ok: false, refusal: { kind: 'forbidden' } };
  }

  if (input.status !== undefined && !STATUS_ALLOWLIST.has(input.status)) {
    // error-reporting: log-only — a status no caller may write, refused as a product outcome.
    return { ok: false, refusal: { kind: 'invalid_status', status: input.status } };
  }

  const notEditable = editRefusal(post);
  if (notEditable) return { ok: false, refusal: notEditable };

  // The field write. Dotted paths for `set` / `merge`, so the fields this edit
  // does not name stay as they are.
  const updateData: Json = { updatedAt: Timestamp.now(), updatedBy: actorId };
  if (input.content && 'replace' in input.content) updateData.content = input.content.replace;
  if (input.content && 'set' in input.content) {
    const { text, hashtags } = input.content.set;
    if (text !== undefined) updateData['content.text'] = text;
    if (hashtags !== undefined) updateData['content.hashtags'] = hashtags;
  }
  if (input.account) {
    updateData.accountId = input.account.id;
    updateData.platform = input.account.platform;
  }
  if (input.campaignId !== undefined) {
    updateData.campaignId = input.campaignId ? input.campaignId : FieldValue.delete();
  }
  if (input.goal !== undefined) updateData.goal = input.goal;
  if (input.platformMetadata && 'replace' in input.platformMetadata) {
    updateData.platformMetadata = input.platformMetadata.replace;
  }
  if (input.platformMetadata && 'merge' in input.platformMetadata) {
    // Account ids are Firestore doc ids and never contain a dot.
    for (const [acc, fields] of Object.entries(input.platformMetadata.merge)) {
      for (const [key, value] of Object.entries(fields)) {
        updateData[`platformMetadata.${acc}.${key}`] = value === null || value === undefined ? FieldValue.delete() : value;
      }
    }
  }

  // Approvals. An edit to what was approved takes the approval away; one to a
  // scheduled post sends it through `commitPost` again below (at its own time,
  // keeping its task unless that holds it), so the edited copy cannot go out
  // on the old yes.
  const { status, scheduledFor } = input;
  const current = post.status;
  const approvalLost = isApproved(post) && changesApprovedContent(post, candidate(post, input, postId));
  if (approvalLost) updateData.approval = FieldValue.delete();
  // YouTube: a new video, title, description, visibility, made-for-kids or
  // disclosure voids the owner's consent (a new time keeps it). A scheduled
  // post is sent through `commitPost` again, which asks for a new yes (the
  // composer's save is one); the publish check holds it if none comes.
  const youtubeLost = youtubeConsentLost(post, candidate(post, input, postId));
  if (youtubeLost) updateData.youtubeConsent = FieldValue.delete();
  // Moving a held post back to draft withdraws it from review.
  const withdraw = status === 'draft' && current === 'pending_approval';
  if (withdraw) updateData.approval = FieldValue.delete();
  const storedAt = asDate(post.scheduledFor);
  const recommit = (approvalLost || youtubeLost) && status === undefined && !scheduledFor && current === 'scheduled' && !!storedAt && storedAt > new Date();

  // What the edit does to the schedule. A status of `scheduled` or `published`
  // is a commitment, and so is a new time for a post already scheduled.
  const existingTask = typeof post.cloudTaskName === 'string' && post.cloudTaskName ? post.cloudTaskName : null;
  const commitTo: 'scheduled' | 'published' | null =
    status === 'scheduled' || status === 'published'
      ? status
      : status === undefined && (scheduledFor || recommit) && current === 'scheduled'
        ? 'scheduled'
        : null;
  const unschedule = !commitTo && status === 'draft' && current === 'scheduled';
  if (!commitTo && !unschedule && status !== undefined) updateData.status = status;
  // A draft's proposed time is a plain field until it is scheduled.
  if (!commitTo && scheduledFor) updateData.scheduledFor = Timestamp.fromDate(scheduledFor);
  // A held post's new time is the one its approval will send it at.
  if (!commitTo && scheduledFor && current === 'pending_approval' && !withdraw) {
    updateData['approval.intent'] = { kind: 'at', at: scheduledFor.toISOString() };
  }

  let at: Date | null = null;
  let mintTask = false;
  let platform = ((input.account?.platform ?? post.platform) as string | undefined) ?? '';
  if (commitTo === 'scheduled') {
    // A new task unless the post is already scheduled, with one, at this time.
    mintTask = Boolean(scheduledFor) || !(current === 'scheduled' && existingTask);
    if (scheduledFor) {
      if (scheduledFor <= new Date()) return { ok: false, refusal: { kind: 'schedule_in_past', at: scheduledFor } };
      if (await isBeyondOwnerHorizon(scheduledFor, post.ownerId as string | undefined)) return { ok: false, refusal: { kind: 'schedule_too_far' } };
      at = scheduledFor;
    } else {
      // Scheduling at the time already stored on the post: the Posts list
      // "Schedule" action and any client that only flips the status.
      const stored = asDate(post.scheduledFor);
      if (mintTask && (!stored || stored <= new Date())) {
        return { ok: false, refusal: { kind: 'scheduled_for_required' } };
      }
      if (mintTask && stored && (await isBeyondOwnerHorizon(stored, post.ownerId as string | undefined))) return { ok: false, refusal: { kind: 'schedule_too_far' } };
      at = stored ?? new Date();
    }

    if (mintTask && !platform && typeof post.accountId === 'string') {
      // A draft bound to an account but saved without its platform: the
      // composer's direct draft save could drop it.
      // Read it off the account and write it back, so the post heals instead
      // of refusing a schedule its list row says should work.
      try {
        const account = (await db.collection('social_accounts').doc(post.accountId).get()).data();
        if (account?.workspaceId === workspaceId && typeof account?.platform === 'string') {
          platform = account.platform;
          updateData.platform = platform;
        }
      } catch (err) {
        // error-reporting: log-only — falls through to the refusal below,
        // which tells the user to pick the account again
        console.warn('[update-post] platform backfill lookup failed:', err);
      }
    }
    if (mintTask && !platform) return { ok: false, refusal: { kind: 'not_bound' } };
  } else if (commitTo === 'published') {
    at = scheduledFor ?? asDate(post.scheduledFor) ?? new Date();
  }

  // An edit to a post already committed (scheduled, or held for approval) is
  // checked as a schedule would be: it passed the guards with its old copy,
  // and an edit that breaks them would otherwise fail at its time unsaid.
  const editsCommitted =
    !commitTo &&
    !unschedule &&
    !withdraw &&
    (current === 'scheduled' || current === 'pending_approval') &&
    Boolean(input.content || input.platformMetadata || input.account);
  if ((commitTo || editsCommitted) && input.dispatchGuards) {
    const { refusal } = await assessPost(candidate(post, input, postId), {
      phase: 'dispatch',
      workspaceId,
      baseUrl: input.baseUrl,
    });
    if (refusal) return { ok: false, refusal: { kind: 'dispatch', refusal } };
  }

  // A scheduled post whose text (or account) changes at its own time keeps its
  // Cloud Task and never reaches `commitPost`, so its repeat check runs here,
  // on every surface, before the write: refused, the post stays as it was.
  // A move that also changes the text is checked here too, at its new time:
  // `commitPost` would refuse it only after the write below, leaving the
  // repeated copy scheduled at the old time (the composer sends the time with
  // the text since #3682). A status change and a re-approval commit below,
  // where all the guards run.
  const moves = commitTo === 'scheduled' && current === 'scheduled' && !!scheduledFor;
  const repeatCheckAt = moves ? scheduledFor : editsCommitted && current === 'scheduled' ? storedAt : null;
  if (repeatCheckAt) {
    const next = candidate(post, input, postId);
    if (textOf(next) !== textOf(post) || next.accountId !== post.accountId) {
      try {
        await assertNotDuplicate({
          postId,
          workspaceId: workspaceId as string,
          accountId: typeof next.accountId === 'string' ? next.accountId : undefined,
          platform: typeof next.platform === 'string' ? next.platform : undefined,
          text: textOf(next),
          deliverAt: repeatCheckAt,
        });
      } catch (error) {
        // error-reporting: log-only — a repeat is a product outcome each caller answers.
        if (isPostingGuardRefusal(error)) return { ok: false, refusal: { kind: 'posting_guard', error, saved: false } };
        throw error;
      }
    }
  }

  // A draft going out for the first time has its account checked, as a
  // fresh schedule's is, before the edit is written.
  if (commitTo === 'scheduled' && current === 'draft' && at && input.draftAccountCheck) {
    const bound = input.account?.id ?? (typeof post.accountId === 'string' ? post.accountId : undefined);
    const refusal = bound ? await input.draftAccountCheck(bound, at) : null;
    if (refusal) return { ok: false, refusal: { kind: 'account', refusal } };
  }

  await postRef.update(updateData);
  if (youtubeLost) await reportYouTubeConsentInvalidated(postId, post, actorId, surface);

  if (unschedule) {
    await unschedulePostById(postId, post);
    return { ok: true, postId, committed: false };
  }
  if (!commitTo || !at) return { ok: true, postId, committed: false };

  // A Pinterest post with no board cannot publish, and this is a way into
  // `scheduled` that never passes the composer's validation bar (the Posts
  // list schedules through it). Refused before anything is queued.
  const accountId = input.account?.id ?? (post.accountId as string | undefined);
  if (platform.toLowerCase() === 'pinterest' && accountId) {
    const metadata = input.platformMetadata && 'replace' in input.platformMetadata
      ? input.platformMetadata.replace
      : (candidate(post, input, postId).platformMetadata as Json);
    const blocker = await pinterestBoardBlocker(accountId, metadata);
    if (blocker) return { ok: false, refusal: { kind: 'pinterest_board', message: blocker } };
  }

  try {
    const { cloudTaskName, pendingApproval } = await schedulePostById({
      postId,
      workspaceId: workspaceId as string,
      // Every surface commits on the post owner's plan: the workspace owner,
      // who pays for members' posts too. The web used to use the actor, which
      // was the same person before workspaces had members.
      ownerId: (post.ownerId as string | undefined) ?? actorId,
      at,
      platform,
      surface: UPDATE_QUOTA_SURFACE[surface],
      previous: post,
      toStatus: commitTo,
      mintTask,
      actorId,
      movingPostIds: input.movingPostIds,
    });
    // Held for approval: written as `pending_approval`, nothing committed.
    if (pendingApproval) return { ok: true, postId, committed: false, pendingApproval };
    return { ok: true, postId, committed: true, ...(cloudTaskName ? { cloudTaskName } : {}) };
  } catch (error) {
    // error-reporting: log-only — a refusal is a product outcome, and anything
    // else is returned as `schedule_failed`, which each caller reports under
    // its own scope before answering 500.
    if (isDailyCapRefusal(error)) return { ok: false, refusal: { kind: 'daily_cap', error } };
    if (error instanceof PostQuotaExceededError) return { ok: false, refusal: { kind: 'quota', error } };
    if (isPostingGuardRefusal(error)) return { ok: false, refusal: { kind: 'posting_guard', error } };
    return { ok: false, refusal: { kind: 'schedule_failed', error } };
  }
}
