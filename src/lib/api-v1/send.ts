import type { DocumentSnapshot } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { isBeyondOwnerHorizon, scheduleTooFarDetails } from '@/lib/posts/schedule-horizon';
import { dispatchRefusal } from '@/lib/posts/dispatch-guards';
import { publishPostById, scheduleStoredPost } from '@/lib/posts/publish-post';
import { requeueFailedPost } from '@/lib/posts/retry-post';
import { YOUTUBE_UPLOAD_LIMIT_CODE, youtubeUploadLimitHold, youtubeUploadLimitMessage } from '@/lib/posts/youtube-upload-limit';
import { listPosts } from '@/lib/posts/list-posts';
import { reportServerError } from '@/lib/server-error-reporting';
import { accountIssues } from '@/lib/posts/account-guard';
import { accountRefusal, commitRefusal, guardRefusal, sendRefusal, type SendRefusal } from './commit-refusals';
import { batchAnswer, type PostResultRow } from './post-batch';
import { postDetail, postResultLinks } from './post-result';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { isDocumentId } from '@/lib/firestore-ids';

/**
 * Sending stored posts from the API: `POST /api/v1/posts/{id}/publish` and
 * `/schedule`, and the campaign twins, which run the same call per post.
 *
 * Never a synchronous wait: the post is committed and its Cloud Task queued,
 * the answer is a 202, and the caller polls `GET /api/v1/posts/{id}`. (MCP's
 * `publish_post` polls for 25 seconds because a chat has nobody to poll; a
 * program does.)
 */

type Json = Record<string, unknown>;

export type SendMode = (
  | { kind: 'publish' }
  /** `movingPostIds`: posts of the same batch that move after this one (`CommitPostInput.movingPostIds`). */
  | { kind: 'schedule'; at: Date; movingPostIds?: readonly string[] }
) & {
  /** This post's TikTok settings, as the user answered them (`tiktokSettings`). */
  tiktokSettings?: unknown;
  /** The key's owner, who is sending: the account check signs nothing for them, but needs who acts. */
  actorId: string;
};

const isPlainObject = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * `tiktokSettings` from a send body: an object. A single-post endpoint takes
 * the settings themselves; a campaign endpoint takes them keyed by post id, or
 * one answer for its TikTok posts (`campaignTikTokSettings`).
 */
export function readTikTokSettings(body: unknown): { ok: true; settings: unknown } | { ok: false; message: string } {
  const raw = isPlainObject(body) ? body.tiktokSettings : undefined;
  if (raw === undefined || raw === null) return { ok: true, settings: undefined };
  if (!isPlainObject(raw)) return { ok: false, message: '`tiktokSettings` must be an object.' };
  return { ok: true, settings: raw };
}

/**
 * A campaign's `tiktokSettings` keyed by post id. Keyed already, as given; one
 * answer (the settings themselves, or `useLast`) covers every TikTok post in
 * the campaign, as on MCP's `schedule_post(post_ids=…)` (#3047), but never
 * two TikTok accounts: settings are not shared across accounts (Iker,
 * 2026-10-23). Each post is still checked against its creator's live options.
 */
export function campaignTikTokSettings(
  snaps: DocumentSnapshot[],
  settings: unknown,
  /** What the posts are, for the refusal: a campaign, or a `postIds` batch. */
  what: 'campaign' | 'batch' = 'campaign',
): { ok: true; settings: Record<string, unknown> | undefined } | { ok: false; message: string } {
  if (!isPlainObject(settings)) return { ok: true, settings: undefined };
  const values = Object.values(settings);
  if (values.length && values.every(isPlainObject)) return { ok: true, settings };
  const tiktok = snaps.filter((snap) => String((snap.data() as Json | undefined)?.platform ?? '').toLowerCase() === 'tiktok');
  const accounts = new Set(tiktok.map((snap) => String((snap.data() as Json).accountId ?? '')));
  // `useLast` is each account's own answers, and `sendToApp` carries none.
  if (accounts.size > 1 && settings.useLast !== true && settings.sendToApp !== true) {
    return {
      ok: false,
      message:
        `This ${what} has TikTok posts on several accounts, and one answer never covers two accounts: key \`tiktokSettings\` by post id, \`{"<postId>": {privacyLevel, ...}}\`.`,
    };
  }
  return { ok: true, settings: Object.fromEntries(tiktok.map((snap) => [snap.id, settings])) };
}

/** `pendingApproval`: held for a person to approve (Agency); the post reads `pending_approval`. */
export type SentOutcome = { ok: true; retried: boolean; pendingApproval?: boolean } | { ok: false; refusal: SendRefusal };

/** A post in one of the caller's workspaces, or null: anyone else's, a deleted one and none all read as missing. */
export async function loadOwnPost(postId: string, ownerId: string): Promise<DocumentSnapshot | null> {
  if (!isDocumentId(postId)) return null;
  const snap = await getAdminDb().collection('posts').doc(postId).get();
  const data = snap.exists ? (snap.data() as Json) : undefined;
  if (!data || data.deletedAt) return null;
  if (!(await isWorkspaceMember(ownerId, typeof data.workspaceId === 'string' ? data.workspaceId : undefined))) return null;
  return snap;
}

/**
 * Send one stored post. A publish of a failed post is its retry, as on MCP
 * (`publish_post` on a failed post): the same dispatch guards, then
 * `requeueFailedPost`, which clears the platform's error and queues it a
 * minute out.
 */
export async function sendStoredPost(snap: DocumentSnapshot, mode: SendMode): Promise<SentOutcome> {
  const postId = snap.id;
  const post = snap.data() as Json;
  const workspaceId = String(post.workspaceId ?? '');

  // The account first, as MCP's send does: a dead token or an account waiting
  // on payment would otherwise be queued and fail at publish time. A post with
  // no account is left to the engine's own `not_bound` answer below.
  if (post.platform && typeof post.accountId === 'string' && post.accountId) {
    const refused = accountRefusal(await accountIssues(workspaceId, post.accountId, mode.actorId), workspaceId);
    if (refused) return { ok: false, refusal: refused };
  }

  if (mode.kind === 'publish' && post.status === 'failed') {
    if (!post.platform) return { ok: false, refusal: sendRefusal({ kind: 'not_bound' }) };
    // A YouTube channel at its daily upload limit fails the same way for 24 hours.
    const uploadLimit = youtubeUploadLimitHold(post);
    if (uploadLimit) {
      return {
        ok: false,
        refusal: {
          status: 409,
          code: YOUTUBE_UPLOAD_LIMIT_CODE,
          message: youtubeUploadLimitMessage(uploadLimit),
          details: { earliestScheduledFor: uploadLimit.earliestAt.toISOString() },
        },
      };
    }
    const guard = await dispatchRefusal(postId, post, workspaceId);
    if (guard) return { ok: false, refusal: guardRefusal(guard) };
    let requeued: Awaited<ReturnType<typeof requeueFailedPost>>;
    try {
      requeued = await requeueFailedPost(snap, workspaceId, 'api_retry', 'api');
    } catch (error) {
      // error-reporting: log-only — a commit refusal is answered with its
      // code; anything else is rethrown to the route's `apiServerError`.
      const refused = commitRefusal(error);
      if (!refused) throw error;
      return { ok: false, refusal: refused };
    }
    return { ok: true, retried: true, ...(requeued?.pendingApproval ? { pendingApproval: true } : {}) };
  }

  const send = { postId, post, workspaceId, tiktokSettings: mode.tiktokSettings, actorId: mode.actorId };
  const outcome =
    mode.kind === 'publish'
      ? await publishPostById({ ...send, surface: 'api_publish' })
      : await scheduleStoredPost({
          ...send,
          surface: 'api_schedule',
          at: mode.at,
          ...(mode.movingPostIds?.length ? { movingPostIds: mode.movingPostIds } : {}),
        });
  if (!outcome.ok) return { ok: false, refusal: sendRefusal(outcome.refusal) };
  return { ok: true, retried: false, ...(outcome.pendingApproval ? { pendingApproval: true } : {}) };
}

/**
 * `scheduledFor` from a schedule body: a future ISO 8601 time inside the
 * window of `ownerId`'s plan (Free: 30 days; paid plans: any time).
 */
export async function parseScheduledFor(
  body: unknown,
  ownerId: string,
): Promise<{ ok: true; at: Date } | { ok: false; code: string; message: string }> {
  const raw = body && typeof body === 'object' && !Array.isArray(body) ? (body as Json).scheduledFor : undefined;
  const at = typeof raw === 'string' ? new Date(raw) : null;
  if (!at || Number.isNaN(at.getTime())) {
    return { ok: false, code: 'invalid_scheduled_for', message: '`scheduledFor` is required: an ISO 8601 date and time.' };
  }
  if (at <= new Date()) {
    return { ok: false, code: 'scheduled_for_in_past', message: '`scheduledFor` must be in the future. Use /publish to send it now.' };
  }
  if (await isBeyondOwnerHorizon(at, ownerId)) {
    const tooFar = scheduleTooFarDetails();
    return {
      ok: false,
      code: 'scheduled_for_too_far',
      message: `${tooFar.message} Upgrade to schedule any time: ${tooFar.upgradeUrl}`,
    };
  }
  return { ok: true, at };
}

/** Posts one campaign call sends, as MCP's `_MAX_CAMPAIGN_POSTS`: a campaign is one post per target. */
export const MAX_CAMPAIGN_POSTS = 10;

/**
 * The caller's posts in a campaign, oldest first, or why there are none to
 * send. Read through `listPosts` (A1), which keeps only the owner's live posts,
 * so another owner's campaign id finds nothing, as a missing one does.
 */
export async function loadCampaign(
  ownerId: string,
  campaignId: string,
): Promise<{ ok: true; snaps: DocumentSnapshot[] } | { ok: false; status: number; code: string; message: string }> {
  const listed = await listPosts({ ownerId, filters: { campaignId }, limit: MAX_CAMPAIGN_POSTS + 1 });
  const posts = listed.ok ? listed.posts : [];
  if (!posts.length) {
    return { ok: false, status: 404, code: 'campaign_not_found', message: `No campaign \`${campaignId}\` on this account.` };
  }
  if (posts.length > MAX_CAMPAIGN_POSTS) {
    return {
      ok: false,
      status: 400,
      code: 'too_many_posts',
      message: `One call sends at most ${MAX_CAMPAIGN_POSTS} posts, and this campaign has more. Send them one by one with /api/v1/posts/{id}/publish or /schedule.`,
    };
  }
  const db = getAdminDb();
  const snaps = await Promise.all([...posts].reverse().map((p) => db.collection('posts').doc(p.id).get()));
  return { ok: true, snaps };
}

/**
 * Send every post of a campaign, each on its own: one refused or failing post
 * does not stop the others (a `post_result` per post, the create's shape).
 * `accepted` posts are queued; poll each with `GET /api/v1/posts/{id}`.
 */
export async function sendCampaign(
  snaps: DocumentSnapshot[],
  campaignId: string,
  mode: SendMode,
  ownerId: string,
): Promise<{ status: number; body: unknown }> {
  const rows: PostResultRow[] = [];
  const perPost = (mode.tiktokSettings ?? {}) as Record<string, unknown>;
  for (const snap of snaps) {
    rows.push(await sendRow(snap, { ...mode, tiktokSettings: perPost[snap.id] }, ownerId, 'api.v1.campaigns.send'));
  }
  return batchAnswer(rows, campaignId, 'campaignId');
}

/** The `post_result` of an id that is not a post on this account: rejected, `post_not_found`. */
export const missingPostRow = (postId: string): PostResultRow => ({
  object: 'post_result',
  id: postId,
  accountId: null,
  platform: null,
  status: 'rejected',
  reason: 'post_not_found',
  message: `No post \`${postId}\` on this account.`,
  readiness: null,
  editUrl: null,
  settingsUrl: null,
});

/**
 * Send the posts named by `postIds` now, each on its own
 * (`POST /api/v1/posts/publish`, MCP `publish_post(post_ids=…)`): an id that
 * is not the caller's post is its own rejected row, and the rest still go.
 * One after another, so each post's daily cap and gap checks count the ones
 * before it. *snaps* is in the order asked, null for a missing post.
 */
export async function publishPosts(
  postIds: string[],
  snaps: Array<DocumentSnapshot | null>,
  tiktokSettings: Record<string, unknown> | undefined,
  ownerId: string,
): Promise<{ status: number; body: unknown }> {
  const rows: PostResultRow[] = [];
  for (const [i, snap] of snaps.entries()) {
    rows.push(
      snap
        ? await sendRow(snap, { kind: 'publish', tiktokSettings: tiktokSettings?.[snap.id], actorId: ownerId }, ownerId, 'api.v1.posts.publish_batch')
        : missingPostRow(postIds[i]),
    );
  }
  return batchAnswer(rows, null, 'postIds');
}

/**
 * One post of a batch, sent and answered as its `post_result`: accepted,
 * rejected with the refusal's code, or `failed` when it could not be queued
 * (reported under *scope*, and never stopping the posts after it). The
 * campaign sends and the `postIds` batches share it.
 */
export async function sendRow(snap: DocumentSnapshot, mode: SendMode, ownerId: string, scope: string): Promise<PostResultRow> {
  const post = snap.data() as Json;
  const workspaceId = String(post.workspaceId ?? '');
  const base = {
    object: 'post_result' as const,
    id: snap.id,
    accountId: (post.accountId as string | undefined) ?? null,
    platform: (post.platform as string | undefined) ?? null,
  };
  let sent: SentOutcome;
  try {
    sent = await sendStoredPost(snap, mode);
  } catch (error) {
    // One post's Cloud Tasks failure is ours to look at, and must not stop
    // the rest of the batch.
    await reportServerError(error, scope, { distinctId: ownerId });
    return {
      ...base,
      status: 'failed',
      reason: 'schedule_failed',
      message: 'This post could not be queued. Retry it with /api/v1/posts/{id}/publish or /schedule.',
      readiness: null,
      ...postResultLinks(workspaceId, snap.id),
    };
  }
  const fresh = (await snap.ref.get()).data() as Json;
  const detail = await postDetail(snap.id, fresh);
  return sent.ok
    ? {
        ...base,
        status: 'accepted',
        reason: null,
        message: null,
        readiness: detail.readiness,
        editUrl: detail.editUrl,
        settingsUrl: detail.settingsUrl,
        retried: sent.retried,
        ...(sent.pendingApproval ? { pendingApproval: true } : {}),
        // A YouTube upload's playlist or captions the publisher will skip (#3460).
        ...(detail.youtubeExtrasNote
          ? { youtubeExtrasNote: detail.youtubeExtrasNote, youtubeExtrasSkipped: detail.youtubeExtrasSkipped }
          : {}),
      }
    : {
        ...base,
        status: 'rejected',
        reason: sent.refusal.code,
        message: sent.refusal.message,
        readiness: detail.readiness,
        editUrl: detail.editUrl,
        settingsUrl: detail.settingsUrl,
        ...(sent.refusal.details?.tiktokChoices
          ? { tiktokChoices: sent.refusal.details.tiktokChoices as Record<string, unknown> }
          : {}),
        ...(sent.refusal.details?.problems ? { problems: sent.refusal.details.problems as unknown[] } : {}),
      };
}
