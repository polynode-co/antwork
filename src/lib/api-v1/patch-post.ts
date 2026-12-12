import { getAdminDb } from '@/lib/firebase-admin';
import type { ApiErrorType } from '@/lib/api-v1/errors';
import { postDetail } from '@/lib/api-v1/post-result';
import { publicRefusalCode } from '@/lib/api-v1/refusal-codes';
import { accountRefusal, commitRefusal, guardRefusal, sendRefusalBody } from '@/lib/api-v1/commit-refusals';
import { accountIssues } from '@/lib/posts/account-guard';
import { hasScope, type ApiKeyScope } from '@/lib/api-keys/types';
import { reportServerError } from '@/lib/server-error-reporting';
import { scheduleTooFarDetails } from '@/lib/posts/schedule-horizon';
import { createDraftContext, NEW_BOARD_KEY, type DraftAccount } from '@/lib/posts/draft-input';
import { createEditBoard, prepareEdit } from '@/lib/posts/edit-input';
import { editRefusal, updatePost } from '@/lib/posts/update-post';
import { editPublishedPost } from '@/lib/posts/edit-published-post';
import { youtubeLiveChangeFrom } from '@/lib/posts/edit-published-youtube';
import { canEditLive } from '@/lib/posts/live-edit-platforms';
import { liveEditPlatformNames, liveEditRefusalAnswer } from '@/lib/posts/live-edit-refusals';
import { publishedEditGuidance } from '@/lib/posts/published-edit-guidance';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { isDocumentId } from '@/lib/firestore-ids';
import { YOUTUBE_NOT_ON_API_MESSAGE } from '@/lib/posts/posting-guards';

/**
 * One post's edit as `PATCH /api/v1/posts/{id}` makes it, for that route and
 * for each entry of `PATCH /api/v1/posts` (#3096). One function, so a post
 * changes the same way whether it is sent alone or in a batch.
 *
 * MCP `update_post` and the composer's save, through the same engine:
 * `prepareEdit` (the account, hashtags folded, the board, the settings, the
 * agent's checks in the agent's order) and `updatePost` with text and hashtags
 * **set** (media and tags stay) and settings **merged** (one key at a time;
 * `null` removes a key, `options: null` removes them all).
 *
 * - **Scope.** `write`; and `publish` as well when the edit moves a scheduled
 *   post to a new time, because that commits it again (quota, daily cap,
 *   posting guards), as MCP's `require_scope("publish")` does. Moving a
 *   scheduled post back to `draft` only takes work out of the queue: `write`.
 * - **`scheduledFor`** on a draft or a failed post is a proposed time; on a
 *   scheduled post it reschedules it (the platform's dispatch guards run on the
 *   post as it will be, before anything is written).
 * - **Refusals.** Nothing is written when an argument is refused or a dispatch
 *   guard refuses. When the account or the plan refuses the new time, the edit
 *   IS saved and the post keeps its old schedule; the answer says so and
 *   carries the `post` as it now stands. New `text` (or `accountId`) on a
 *   scheduled X or Threads post that keeps its time is checked for repeats
 *   first: `duplicate_post` writes nothing and the post stays scheduled.
 * - **`newBoardName`** creates a Pinterest board, the composer's "Create
 *   board", after every check passed. It is the one change outside Antwork,
 *   which is why the routes honour `Idempotency-Key`.
 */

/** What an edit takes. Anything else is refused by name, so a typo is not a silent no-op. */
export const PATCH_FIELDS = ['text', 'hashtags', 'goal', 'accountId', 'options', 'newBoardName', 'scheduledFor', 'status'] as const;

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

const asMillis = (value: unknown): number | null => {
  const date = (value as { toDate?: () => Date } | undefined)?.toDate?.() ?? value;
  return date instanceof Date && !Number.isNaN(date.getTime()) ? date.getTime() : null;
};

/** An HTTP answer as plain data: the one-post route sends it, the batch puts it on the post's row. */
export interface PatchAnswer {
  status: number;
  body: Json;
}

/** The error envelope as an answer. */
const refuse = (status: number, type: ApiErrorType, code: string, message: string, param?: string, extra: Json = {}): PatchAnswer => ({
  status,
  body: { error: { type, code, message, ...(param ? { param } : {}) }, ...extra },
});

const bad = (code: string, message: string, param?: string) => refuse(400, 'invalid_request_error', code, message, param);

/** `options` problems point at the field: `options.privacyStatus`, `newBoardName`. */
function optionsParam(refusal: Json, fromNewBoardName: boolean): string {
  const problems = Array.isArray(refusal.problems) ? (refusal.problems as Array<{ field: string | null }>) : [];
  const field = problems[0]?.field;
  if (field === NEW_BOARD_KEY && fromNewBoardName) return 'newBoardName';
  return field ? `options.${field}` : 'options';
}

/**
 * What became of an edit before its write:
 * - `answer`: refused, or a live post changed on its network; nothing more to run.
 * - `edit`: every check passed; `run` writes it. The one-post route runs it
 *   under its Idempotency-Key, the batch under the key of the whole call.
 *   `moves` says the edit reschedules a scheduled post.
 */
export type PatchPlan =
  | { kind: 'answer'; answer: PatchAnswer }
  | { kind: 'edit'; moves: boolean; run: (movingPostIds?: readonly string[]) => Promise<PatchAnswer> };

/** The fields of an edit, checked for shape alone; null when they are well formed. */
export function patchBodyProblem(body: unknown): PatchAnswer | null {
  if (!isObject(body)) return bad('invalid_body', 'Body must be a JSON object.');
  const unknown = Object.keys(body).find((k) => !(PATCH_FIELDS as readonly string[]).includes(k));
  if (unknown) {
    return bad('invalid_body', `\`${unknown}\` cannot be changed here. Fields: ${PATCH_FIELDS.join(', ')}.`, unknown);
  }
  if (!PATCH_FIELDS.some((k) => body[k] !== undefined)) {
    return bad('invalid_body', `Nothing to change. Send at least one of: ${PATCH_FIELDS.join(', ')}.`);
  }
  if (body.text !== undefined && typeof body.text !== 'string') return bad('invalid_text', '`text` must be a string.', 'text');
  if (body.hashtags !== undefined && !(Array.isArray(body.hashtags) && body.hashtags.every((t) => typeof t === 'string'))) {
    return bad('invalid_hashtags', '`hashtags` must be an array of strings.', 'hashtags');
  }
  if (body.goal !== undefined && (typeof body.goal !== 'string' || !body.goal.trim())) {
    return bad('invalid_body', '`goal` must be a non-empty string, e.g. "Educate" or "Promote".', 'goal');
  }
  if (body.accountId !== undefined && (typeof body.accountId !== 'string' || !body.accountId)) {
    return bad('invalid_body', '`accountId` must be an account id from GET /api/v1/accounts.', 'accountId');
  }
  if (body.options !== undefined && body.options !== null && !isObject(body.options)) {
    return bad('invalid_option', '`options` must be an object of setting → value, or null to remove them all.', 'options');
  }
  if (body.newBoardName !== undefined && (typeof body.newBoardName !== 'string' || !body.newBoardName.trim())) {
    return bad('invalid_option', '`newBoardName` must be the name of the Pinterest board to create.', 'newBoardName');
  }
  if (body.status !== undefined && body.status !== 'draft') {
    return bad(
      'invalid_status',
      "`status` can only be 'draft' here (it moves a scheduled post back to draft). Schedule or publish with POST /api/v1/posts/{id}/schedule or /publish.",
      'status',
    );
  }
  if (body.scheduledFor !== undefined) {
    const scheduledFor = typeof body.scheduledFor === 'string' ? new Date(body.scheduledFor) : undefined;
    if (!scheduledFor || Number.isNaN(scheduledFor.getTime())) {
      return bad('invalid_scheduled_for', '`scheduledFor` must be an ISO 8601 date and time.', 'scheduledFor');
    }
  }
  return null;
}

const notFound = (postId: string) => refuse(404, 'invalid_request_error', 'post_not_found', `No post \`${postId}\` on this account.`);

/**
 * Check one post's edit and plan its write. *body* is well formed
 * (`patchBodyProblem`). A published post's change is made here, on its
 * network, and comes back as an `answer`: it is not a write under a key.
 */
export async function planPatch(input: {
  ownerId: string;
  scopes: readonly ApiKeyScope[];
  postId: string;
  body: Json;
}): Promise<PatchPlan> {
  const { ownerId, scopes, postId, body } = input;
  const answer = (value: PatchAnswer): PatchPlan => ({ kind: 'answer', answer: value });
  let scheduledFor = typeof body.scheduledFor === 'string' ? new Date(body.scheduledFor) : undefined;

  const db = getAdminDb();
  const snap = isDocumentId(postId) ? await db.collection('posts').doc(postId).get() : null;
  const post = snap?.exists ? (snap.data() as Json) : undefined;
  if (!post || post.deletedAt || !(await isWorkspaceMember(ownerId, String(post.workspaceId ?? '')))) {
    return answer(notFound(postId));
  }
  // YouTube is not on the API: no edit of a YouTube post, live or not.
  if (post.platform === 'youtube') {
    return answer(refuse(403, 'permission_error', 'youtube_not_available_via_api', YOUTUBE_NOT_ON_API_MESSAGE));
  }
  const notEditable = editRefusal(post);
  if (notEditable?.kind === 'published') {
    // A live post: only its text changes, on the platform itself, where the
    // platform allows it (`editPublishedPost`). On YouTube also `options`
    // title, description, tags, spoken language, captions and playlist (#2766, #2947), and the
    // custom thumbnail on any channel (#3568).
    const youtubeLive = youtubeLiveChangeFrom(post, body.options);
    const liveKeys = youtubeLive ? ['text', 'options'] : ['text'];
    const onlyText =
      (typeof body.text === 'string' || youtubeLive !== null) &&
      PATCH_FIELDS.every((k) => liveKeys.includes(k) || body[k] === undefined);
    if (!onlyText) {
      return answer(
        refuse(
          409,
          'invalid_request_error',
          'post_already_published',
          `This post is already published. ${publishedEditGuidance(post).message} ` +
            `Only \`text\` can change through this API, sent alone, and only on ${liveEditPlatformNames()}; ` +
            'on YouTube, also `options` thumbnailUrl on any channel, and title, description, tags, defaultAudioLanguage, captions and playlist where the channel allows it.',
        ),
      );
    }
    // A platform with no edit says so whatever the key may do, as MCP does.
    if (post.platform !== 'youtube' && !canEditLive(typeof post.platform === 'string' ? post.platform : '')) {
      const { message } = publishedEditGuidance(post);
      return answer(refuse(409, 'invalid_request_error', 'edit_not_supported_on_platform', message));
    }
    if (!hasScope(scopes as ApiKeyScope[], 'publish')) {
      return answer(
        refuse(403, 'permission_error', 'insufficient_scope', 'Changing a published post changes the live post and needs the `publish` scope.'),
      );
    }
    const edited = await editPublishedPost({
      postId,
      actorId: ownerId,
      workspaceId: String(post.workspaceId ?? ''),
      post,
      ...(typeof body.text === 'string' ? { text: body.text } : {}),
      ...(youtubeLive ? { youtube: youtubeLive } : {}),
      surface: 'api',
    });
    if (!edited.ok) {
      // error-reporting: log-only — a refusal is a product outcome, answered with its code.
      const { message } = liveEditRefusalAnswer(edited.refusal);
      switch (edited.refusal.kind) {
        case 'unsupported':
          return answer(refuse(409, 'invalid_request_error', 'edit_not_supported_on_platform', message));
        case 'no_platform_post':
          return answer(refuse(409, 'invalid_request_error', 'live_post_not_found', message));
        case 'invalid_text':
          return answer(refuse(400, 'invalid_request_error', 'invalid_text', message, 'text'));
        case 'approval_required':
          return answer(refuse(403, 'permission_error', 'approval_required', message));
        case 'account_unavailable':
          return answer(refuse(409, 'invalid_request_error', 'account_unavailable', message));
        case 'platform_error':
          return answer(refuse(502, 'api_error', 'platform_error', message));
        case 'app_access_refused':
          return answer(refuse(409, 'invalid_request_error', 'app_access_refused', message));
        case 'invalid_change':
          return answer(refuse(400, 'invalid_request_error', 'invalid_option', message, 'options'));
        case 'youtube_manage_unavailable':
          return answer(refuse(409, 'invalid_request_error', 'youtube_manage_unavailable', message));
        case 'youtube_thumbnail_refused':
          return answer(
            edited.refusal.reason === 'rate_limited'
              ? refuse(429, 'rate_limit_error', 'youtube_thumbnail_rate_limited', message, 'options')
              : refuse(409, 'invalid_request_error', 'youtube_thumbnail_unverified_channel', message, 'options'),
          );
        case 'reconnect_required':
          return answer(refuse(409, 'invalid_request_error', 'reconnect_required', message));
        default:
          return answer(notFound(postId));
      }
    }
    const fresh = (await db.collection('posts').doc(postId).get()).data() as Json;
    // Awaited: spread un-awaited, as it was, the post was missing from the
    // answer and a successful live edit read as `{}`.
    return answer({
      status: 200,
      body: { ...(await postDetail(postId, fresh)), ...(edited.youtube ? { youtubeChanges: edited.youtube } : {}) },
    });
  }
  if (notEditable) {
    return answer(
      refuse(
        409,
        'invalid_request_error',
        'post_not_editable',
        `Only a draft, scheduled, failed or pending_approval post can be edited; this one is ${String(notEditable.status)}.`,
      ),
    );
  }

  // A scheduled post given a new time is committed again; the same time is
  // no change at all (and must not replace its task).
  const unscheduling = body.status === 'draft' && post.status === 'scheduled';
  if (scheduledFor && post.status === 'scheduled' && !unscheduling && asMillis(post.scheduledFor) === scheduledFor.getTime()) {
    scheduledFor = undefined;
  }
  const reschedules = Boolean(scheduledFor) && post.status === 'scheduled' && !unscheduling;
  if (reschedules && !hasScope(scopes as ApiKeyScope[], 'publish')) {
    return answer(refuse(403, 'permission_error', 'insufficient_scope', 'Moving a scheduled post to a new time needs the `publish` scope.'));
  }

  const workspaceId = String(post.workspaceId ?? '');
  const ctx = createDraftContext(workspaceId);
  const accounts = new Map<string, DraftAccount | undefined>();
  const loadAccount = async (id: string) => {
    if (!accounts.has(id)) {
      const s = await db.collection('social_accounts').doc(id).get();
      accounts.set(id, s.exists ? { ...(s.data() as Json), id: s.id } : undefined);
    }
    return accounts.get(id);
  };

  const fromNewBoardName = typeof body.newBoardName === 'string';
  const options = {
    ...(isObject(body.options) ? body.options : {}),
    ...(fromNewBoardName ? { [NEW_BOARD_KEY]: body.newBoardName } : {}),
  };
  const prepared = await prepareEdit(
    ctx,
    post,
    {
      ...(typeof body.text === 'string' ? { text: body.text } : {}),
      ...(Array.isArray(body.hashtags) ? { hashtags: body.hashtags as string[] } : {}),
      ...(typeof body.accountId === 'string' ? { accountId: body.accountId } : {}),
      options,
    },
    'api',
    loadAccount,
  );
  if (!prepared.ok) {
    // error-reporting: log-only — an argument the engine refuses, answered
    // with its code; nothing was written.
    const code = publicRefusalCode(prepared.refusal);
    const message = String(prepared.refusal.message ?? prepared.refusal.error);
    const param =
      prepared.kind === 'account'
        ? 'accountId'
        : prepared.kind === 'board'
          ? 'options.boardId'
          : prepared.kind === 'slack_channel'
            ? 'options.channel'
            : prepared.kind === 'two_boards'
              ? 'newBoardName'
              : optionsParam(prepared.refusal, fromNewBoardName);
    return answer(refuse(400, 'invalid_request_error', code, message, param));
  }

  // `options: null`: every setting on the post's account goes.
  let edit = prepared;
  if (body.options === null) {
    const stored = isObject(post.platformMetadata) ? post.platformMetadata[edit.targetAccountId] : undefined;
    const merge = edit.platformMetadata && 'merge' in edit.platformMetadata ? edit.platformMetadata.merge : {};
    const own: Json = { ...(merge[edit.targetAccountId] ?? {}) };
    for (const key of Object.keys(isObject(stored) ? stored : {})) if (!(key in own)) own[key] = null;
    if (Object.keys(own).length) edit = { ...edit, platformMetadata: { merge: { ...merge, [edit.targetAccountId]: own } } };
  }

  // A new time re-sends the post, so its account is checked first, as on
  // /schedule and as MCP's update_post does when it schedules. Nothing is
  // written when it is refused.
  if (reschedules) {
    const refused = accountRefusal(await accountIssues(workspaceId, edit.targetAccountId, ownerId), workspaceId);
    if (refused) {
      // error-reporting: log-only — the account cannot post; answered with its code.
      return answer({ status: refused.status, body: sendRefusalBody(refused) });
    }
  }

  const run = async (movingPostIds?: readonly string[]): Promise<PatchAnswer> => {
    const withBoard = await createEditBoard(ctx, edit, loadAccount);
    if (!withBoard.ok) {
      // error-reporting: log-only — Pinterest refused the board (a duplicate
      // name, an expired token): relayed, nothing else was written.
      return refuse(
        400,
        'invalid_request_error',
        publicRefusalCode(withBoard.refusal),
        String(withBoard.refusal.message ?? withBoard.refusal.error),
        'newBoardName',
        withBoard.refusal.reconnect ? { reconnect: true } : {},
      );
    }
    const ready = withBoard.edit;

    const outcome = await updatePost({
      postId,
      actorId: ownerId,
      workspaceId,
      post,
      ...(ready.content ? { content: ready.content } : {}),
      ...(ready.platformMetadata ? { platformMetadata: ready.platformMetadata } : {}),
      ...(ready.account ? { account: ready.account } : {}),
      ...(typeof body.goal === 'string' ? { goal: body.goal.trim() } : {}),
      ...(unscheduling ? { status: 'draft' } : {}),
      ...(scheduledFor ? { scheduledFor } : {}),
      ...(movingPostIds?.length ? { movingPostIds } : {}),
      surface: 'api',
      dispatchGuards: true,
    });

    const current = async () => {
      const fresh = (await db.collection('posts').doc(postId).get()).data() as Json;
      return postDetail(postId, fresh);
    };
    const board = withBoard.board ? { pinterestBoardCreated: withBoard.board } : {};
    if (outcome.ok) return { status: 200, body: { ...(await current()), ...board } };

    const { refusal } = outcome;
    switch (refusal.kind) {
      case 'schedule_in_past':
        return refuse(400, 'invalid_request_error', 'scheduled_for_in_past', '`scheduledFor` must be in the future.', 'scheduledFor', board);
      case 'schedule_too_far':
        return refuse(
          400,
          'invalid_request_error',
          'scheduled_for_too_far',
          `${scheduleTooFarDetails().message} Upgrade to schedule any time: ${scheduleTooFarDetails(new Date(), workspaceId).upgradeUrl}`,
          'scheduledFor',
          board,
        );
      case 'dispatch': {
        // error-reporting: log-only — the post as edited breaks a platform
        // rule; refused before anything was written.
        const guard = guardRefusal(refusal.refusal);
        return refuse(guard.status, 'invalid_request_error', guard.code, guard.message, undefined, board);
      }
      case 'pinterest_board':
        // The edit is saved; only the new time was refused.
        return refuse(400, 'invalid_request_error', 'pinterest_board_required', refusal.message, undefined, {
          post: await current(),
          ...board,
        });
      case 'quota':
      case 'daily_cap':
      case 'posting_guard': {
        // error-reporting: log-only — the plan or the account has no room at
        // that time: a product outcome. The edit is saved, the old schedule kept.
        const sent = commitRefusal(refusal.error)!;
        // An in-place text edit refused as a repeat wrote nothing.
        const unsaved = refusal.kind === 'posting_guard' && refusal.saved === false;
        const tail = unsaved ? 'Nothing was changed; the post stays scheduled as it was.' : 'The edit is saved; the post keeps its old time.';
        return refuse(sent.status, 'invalid_request_error', sent.code, `${sent.message} ${tail}`, undefined, {
          post: await current(),
          ...board,
        });
      }
      case 'schedule_failed':
        await reportServerError(refusal.error, 'api.v1.posts.update_schedule', { distinctId: ownerId });
        return refuse(500, 'api_error', 'schedule_failed', 'The edit is saved, but the new time could not be queued. The post keeps its old time; retry.', undefined, {
          post: await current(),
          ...board,
        });
      case 'published':
        return refuse(409, 'invalid_request_error', 'post_already_published', 'This post is already published.', undefined, board);
      case 'not_editable':
        return refuse(409, 'invalid_request_error', 'post_not_editable', 'This post can no longer be edited.', undefined, board);
      case 'invalid_status':
        // Unreachable: `status` other than 'draft' is refused above. Kept so a
        // widening of that check still answers with the right code.
        return refuse(400, 'invalid_request_error', 'invalid_status', "`status` can only be 'draft' here.", 'status', board);
      case 'not_bound':
        return refuse(400, 'invalid_request_error', 'account_unresolved', 'This post is not bound to an account; set `accountId`.', 'accountId', board);
      default:
        // `not_found` / `forbidden` (the post moved workspace mid-request),
        // `scheduled_for_required` (never asked for here).
        return refuse(404, 'invalid_request_error', 'post_not_found', `No post \`${postId}\` on this account.`, undefined, board);
    }
  };
  return { kind: 'edit', moves: reschedules, run };
}
