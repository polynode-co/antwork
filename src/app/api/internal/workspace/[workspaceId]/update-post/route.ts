import { NextRequest, NextResponse } from 'next/server';
import { withWorkspaceOffer } from '@/lib/billing/refusal-offer';
import { findSimilarRecent } from '@/lib/posts/similar-posts';
import { accountDispatchRefusal, postAccountId } from '@/lib/posts/account-guard';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { reportServerError } from '@/lib/server-error-reporting';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { composeUrl } from '@/lib/compose/compose-focus';
import { chosenPinterestBoardId } from '@/lib/platforms/pinterest/boards';
import { quotaRefusalPayload } from '@/lib/posts/commit-post';
import { dailyCapRefusalPayload, proposedTimeConflict } from '@/lib/posts/daily-cap';
import { movingPostIdsFrom, postingGuardRefusalPayload } from '@/lib/posts/posting-guards';
import { scheduleTooFarDetails } from '@/lib/posts/schedule-horizon';
import {
  accountCharLimitInfo,
  derivedTitleNotice,
  draftMentionNotice,
  hasExplicitYoutubeTitle,
  publishBlockers,
} from '@/lib/posts/post-readiness';
import {
  createDraftContext,
  describePlatformOptions,
  draftBoardNotice,
  type DraftAccount,
} from '@/lib/posts/draft-input';
import { createEditBoard, prepareEdit, type EditRefusalKind, type EditSpec } from '@/lib/posts/edit-input';
import { editRefusal, updatePost, type UpdateRefusal } from '@/lib/posts/update-post';
import { editPublishedPost } from '@/lib/posts/edit-published-post';
import { youtubeLiveChangeFrom } from '@/lib/posts/edit-published-youtube';
import { liveEditPlatformNames, liveEditRefusalAnswer } from '@/lib/posts/live-edit-refusals';
import { publishedPostRefusal } from '@/lib/posts/published-edit-guidance';
import { inPastWindow, refusalTimeZone, tooFarWindow } from '@/lib/posts/schedule-refusal-window';
import { PENDING_APPROVAL_MESSAGE } from '@/lib/posts/send-refusal-payload';
import { isDocumentId } from '@/lib/firestore-ids';
import { firstCommentCheck } from '@/lib/comments/first-comment-plan';
import { youtubeExtrasCheck } from '@/lib/platforms/youtube/extras-notice';

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const optionalString = (value: unknown) => value === undefined || value === null || typeof value === 'string';

// error-reporting: log-only — a malformed request from the agent, refused with
// a code; nothing was written.
const invalid = (message: string) => NextResponse.json({ error: 'invalid_arguments', message }, { status: 400 });

/**
 * A refusal the tool returns as its result, verbatim. Answered inside a 200,
 * like the drafts route's `rejected` rows: several are sentences, not codes,
 * and the agent's client only reads a coded 4xx as a refusal. `guard` marks a
 * dispatch-guard refusal, which the tool stamps with the workspace's
 * connection state as it always has.
 */
// error-reporting: log-only — a product refusal relayed to the model.
const refused = (payload: Json, guard = false) =>
  NextResponse.json({ refused: payload, ...(guard ? { guard: true } : {}) });

const PUBLISHED_MESSAGE =
  'This post is already published. Only its text can change, sent alone ' +
  `(update_post with post_id and text), and only on ${liveEditPlatformNames()}; ` +
  'for anything else, create a new post.';


/** The tool's answer for each refusal `updatePost` can give, as the agent gave it. */
async function mcpRefusal(refusal: Exclude<UpdateRefusal, { kind: 'schedule_failed' }>, postId: string, workspaceId: string) {
  switch (refusal.kind) {
    // Only the web passes `draftAccountCheck`; the agent checks the account
    // itself (`accountDispatchRefusal`) before it calls the engine.
    case 'account':
      return refused(refusal.refusal);
    case 'not_found':
      return refused({ error: 'Post not found.' });
    case 'forbidden':
      return refused({ error: 'Post not found.' });
    case 'published':
      return refused({ error: 'post_already_published', message: PUBLISHED_MESSAGE, postId });
    case 'not_editable':
      return refused({
        error: 'post_not_editable',
        message: `Only a draft, scheduled, failed or pending_approval post can be edited; this one is ${String(refusal.status)}.`,
        postId,
      });
    case 'invalid_status':
      // Unreachable from the tool, which sends only 'draft' or 'scheduled'.
      return refused({ error: 'invalid_status', message: "status must be 'draft' or 'scheduled'.", postId });
    case 'schedule_in_past': {
      const now = new Date();
      return refused({
        error: 'schedule_in_past',
        message:
          `${refusal.at.toISOString()} has already passed (server time ${now.toISOString()}). ` +
          'The draft is saved and was not scheduled. Pick a later time, or publish it now if that is what the user wants.',
        serverTime: now.toISOString(),
        postId,
      });
    }
    case 'schedule_too_far': {
      const tooFar = scheduleTooFarDetails(new Date(), workspaceId);
      return refused({
        error: 'schedule_too_far',
        message:
          `${tooFar.message} The draft is saved. Tell the user: they can pick a time within ${tooFar.maxDays} days, ` +
          `or upgrade to schedule any time (${tooFar.upgradeUrl}).`,
        maxDays: tooFar.maxDays,
        latestAt: tooFar.latestAt,
        upgradeUrl: tooFar.upgradeUrl,
        postId,
      });
    }
    case 'scheduled_for_required':
      return refused({
        error: 'scheduled_time_required',
        message:
          'This post has no usable future scheduled time, so it cannot ' +
          'be scheduled. Call update_post again with an explicit ' +
          'scheduled_for (ISO 8601, in the future).',
        postId,
      });
    case 'not_bound':
      return refused({ error: 'Updated other fields but failed to reschedule: Post is not bound to a platform' });
    case 'dispatch':
      return refused({ ...refusal.refusal, postId }, true);
    case 'pinterest_board':
      // The edit is written; only the schedule was refused, as the agent said.
      return refused({ error: `Updated other fields but failed to reschedule: ${refusal.message}` });
    case 'quota':
      return refused({ ...(await withWorkspaceOffer(quotaRefusalPayload(refusal.error, workspaceId), workspaceId, refusal.error.quota.trialPlan ?? 'builder')), postId });
    case 'daily_cap':
      return refused({ ...(await withWorkspaceOffer(dailyCapRefusalPayload(refusal.error, workspaceId), workspaceId)), postId });
    case 'posting_guard':
      return refused({ ...(await withWorkspaceOffer(postingGuardRefusalPayload(refusal.error, workspaceId), workspaceId)), postId });
  }
}

/** A refusal from the shared edit checks, in the shape the tool has always returned it. */
function mcpEditRefusal(kind: EditRefusalKind, refusal: Json, postId: string, workspaceId: string) {
  switch (kind) {
    case 'account':
    case 'board_platform':
      return refused(refusal);
    case 'settings':
      return refused({ ...refusal, postId, settingsUrl: composeUrl(workspaceId, postId, 'settings') });
    default:
      return refused({ ...refusal, postId });
  }
}

/**
 * POST /api/internal/workspace/[workspaceId]/update-post
 *
 * Called by the agent service (OIDC auth) for MCP `update_post`. The checks
 * `update_post_tool` ran on the model's arguments (the new account, hashtags
 * folded, the board, the settings, a `newBoardName`), then `updatePost`, the
 * composer's edit, in its MCP modes: text and hashtags set, settings merged.
 *
 * The agent keeps what is about the call, not the post: the `publish` scope
 * for a schedule (decided before this call), the time it parsed, and whether
 * the time moved. It sends `status: 'scheduled'` with `scheduledFor` when the
 * edit schedules the post.
 *
 * Body: { actorId, postId, text?, hashtags?, accountId?, goal?, campaignId?, status?,
 *         scheduledFor?, pinterestBoardId?, slackChannel?, platformOptions?, movingPostIds? }
 * `movingPostIds`: posts of the same `update_post(updates)` call that move
 * after this one; their current times do not count against it (`commitPost`).
 * 200:  { success, postId, text, hashtags, pinterestBoardId, characterCount…, publishBlocker?,
 *         pinterestBoardCreated?, platformOptions?, derivedTitle?, mentions?, pinterestBoard?,
 *         youtubeExtrasNote?, youtubeExtrasSkipped? }
 *     | { refused: <the tool's result>, guard? }
 * 500:  { error } — the sentence the tool returns.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as Json;
    const { actorId, postId } = body;
    if (typeof actorId !== 'string' || !actorId) return invalid('actorId is required.');
    if (typeof postId !== 'string' || !postId) return invalid('postId is required.');
    for (const key of ['text', 'accountId', 'goal', 'campaignId', 'pinterestBoardId', 'scheduledFor'] as const) {
      if (!optionalString(body[key])) return invalid(`${key} must be a string.`);
    }
    const hashtags = body.hashtags;
    if (hashtags !== undefined && hashtags !== null && !(Array.isArray(hashtags) && hashtags.every((t) => typeof t === 'string'))) {
      return invalid('hashtags must be a list of strings.');
    }
    if (body.status !== undefined && body.status !== null && body.status !== 'draft' && body.status !== 'scheduled') {
      return invalid("status must be 'draft' or 'scheduled'.");
    }
    let scheduledFor: Date | undefined;
    if (typeof body.scheduledFor === 'string') {
      scheduledFor = new Date(body.scheduledFor);
      if (Number.isNaN(scheduledFor.getTime())) {
        return refused({
          error: 'invalid_scheduled_for',
          message: `"${body.scheduledFor.slice(0, 64)}" is not a valid ISO 8601 date and time. The draft is saved and was not scheduled.`,
          postId,
        });
      }
    }
    if (body.status === 'scheduled' && !scheduledFor) return invalid('scheduledFor is required with status scheduled.');

    if (!(await isWorkspaceMember(actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }

    if (!isDocumentId(postId)) return refused({ error: 'Post not found.' });
    const db = getAdminDb();
    const snap = await db.collection('posts').doc(postId).get();
    const post = snap.exists ? (snap.data() ?? {}) : null;
    if (!post || post.deletedAt || post.workspaceId !== workspaceId) return refused({ error: 'Post not found.' });
    // Scheduling it: can the account it will go out on post? First, as the
    // agent checked it before calling here.
    if (body.status === 'scheduled') {
      const accountId = typeof body.accountId === 'string' && body.accountId ? body.accountId : postAccountId(post);
      const accountRefusal = await accountDispatchRefusal(workspaceId, accountId, actorId, 'schedule');
      if (accountRefusal) return refused({ ...accountRefusal, postId }, true);
    }
    // Before anything below can change Pinterest.
    const notEditable = editRefusal(post);
    // A live post's text alone: changed on the platform itself, where it allows it.
    // On YouTube the video's title, description, tags, spoken language, captions and playlist too,
    // as `platformOptions` (#2766).
    const youtubeLive = notEditable?.kind === 'published' ? youtubeLiveChangeFrom(post, body.platformOptions) : null;
    const EDIT_KEYS = ['hashtags', 'accountId', 'goal', 'campaignId', 'status', 'scheduledFor', 'pinterestBoardId', 'slackChannel', ...(youtubeLive ? [] : ['platformOptions'])];
    if (
      notEditable?.kind === 'published' &&
      (typeof body.text === 'string' || youtubeLive) &&
      EDIT_KEYS.every((k) => body[k] === undefined || body[k] === null)
    ) {
      const edited = await editPublishedPost({
        postId,
        actorId,
        workspaceId,
        post,
        ...(typeof body.text === 'string' ? { text: body.text } : {}),
        ...(youtubeLive ? { youtube: youtubeLive } : {}),
        surface: 'mcp',
      });
      if (!edited.ok) {
        const answer = liveEditRefusalAnswer(edited.refusal);
        if (edited.refusal.kind === 'unsupported') return refused(publishedPostRefusal(post, postId, answer.code));
        return refused({ error: answer.code, message: answer.message, postId });
      }
      return NextResponse.json({
        success: true,
        postId,
        text: typeof body.text === 'string' ? body.text.trim() : null,
        hashtags: null,
        pinterestBoardId: null,
        editedLive: true,
        editedAt: edited.editedAt,
        ...(edited.youtube ? { youtubeChanges: edited.youtube } : {}),
        ...(edited.publishedUrl ? { publishedUrl: edited.publishedUrl } : {}),
      });
    }
    if (notEditable?.kind === 'published') return refused(publishedPostRefusal(post, postId, 'post_already_published'));
    if (notEditable) return mcpRefusal(notEditable, postId, workspaceId);

    const ctx = createDraftContext(workspaceId);
    const accountSnap = async (id: string): Promise<DraftAccount | undefined> => {
      const s = await db.collection('social_accounts').doc(id).get();
      return s.exists ? { ...s.data(), id: s.id } : undefined;
    };

    // The tool's checks on its arguments (`edit-input.ts`, shared with
    // PATCH /api/v1/posts/{id}), then the one change on Pinterest.
    const spec: EditSpec = {
      ...(typeof body.text === 'string' ? { text: body.text } : {}),
      ...(Array.isArray(hashtags) ? { hashtags: hashtags as string[] } : {}),
      ...(typeof body.accountId === 'string' ? { accountId: body.accountId } : {}),
      ...(typeof body.pinterestBoardId === 'string' ? { pinterestBoardId: body.pinterestBoardId } : {}),
      ...(typeof body.slackChannel === 'string' ? { slackChannel: body.slackChannel } : {}),
      options: body.platformOptions,
    };
    const prepared = await prepareEdit(ctx, post, spec, 'mcp', accountSnap);
    if (!prepared.ok) return mcpEditRefusal(prepared.kind, prepared.refusal, postId, workspaceId);
    const withBoard = await createEditBoard(ctx, prepared, accountSnap);
    if (!withBoard.ok) return mcpEditRefusal(withBoard.kind, withBoard.refusal, postId, workspaceId);
    const edit = withBoard.edit;
    const createdBoard = withBoard.board;
    const { text, hashtags: tags, boardId, slackChannel, newAccount } = edit;
    const newPlatform = edit.account?.platform;

    const outcome = await updatePost({
      postId,
      actorId,
      workspaceId,
      post,
      ...(edit.content ? { content: edit.content } : {}),
      ...(edit.platformMetadata ? { platformMetadata: edit.platformMetadata } : {}),
      ...(edit.account ? { account: edit.account } : {}),
      ...(typeof body.campaignId === 'string' ? { campaignId: body.campaignId } : {}),
      ...(typeof body.goal === 'string' ? { goal: body.goal } : {}),
      ...(body.status === 'draft' || body.status === 'scheduled' ? { status: body.status } : {}),
      ...(scheduledFor ? { scheduledFor } : {}),
      surface: 'mcp',
      dispatchGuards: true,
      movingPostIds: movingPostIdsFrom(body.movingPostIds),
    });
    if (!outcome.ok) {
      if (outcome.refusal.kind === 'schedule_failed') {
        // The agent's scheduling boundary: Cloud Tasks failed after the edit was
        // written, and the post is back on its old schedule.
        await reportServerError(outcome.refusal.error, 'api.internal.update_post_schedule', { workspaceId });
        return NextResponse.json(
          { error: 'Updated other fields but failed to reschedule: Failed to schedule post' },
          { status: 500 }
        );
      }
      const answer = await (await mcpRefusal(outcome.refusal, postId, workspaceId)).json();
      // The two date refusals name the allowed window in the account's zone.
      if (outcome.refusal.kind === 'schedule_in_past' || outcome.refusal.kind === 'schedule_too_far') {
        const tz = await refusalTimeZone(workspaceId, typeof body.accountId === 'string' && body.accountId ? body.accountId : postAccountId(post));
        const now = new Date();
        const window = outcome.refusal.kind === 'schedule_in_past' ? inPastWindow(now, tz) : tooFarWindow(now, tz);
        return refused({ ...(answer.refused as Json), ...window, postId });
      }
      return NextResponse.json(answer);
    }

    // What the saved post still needs, read back as it now stands.
    const fresh = (await db.collection('posts').doc(postId).get()).data() ?? {};
    const freshContent = isObject(fresh.content) ? fresh.content : {};
    const platform = typeof fresh.platform === 'string' ? fresh.platform : '';
    const freshText = typeof freshContent.text === 'string' ? freshContent.text : '';
    const readiness = {
      id: postId,
      workspaceId,
      platform,
      accountId: (fresh.accountId as string | undefined) ?? null,
      text: freshText,
      hashtags: freshContent.hashtags,
      mediaUrls: freshContent.mediaUrls,
      platformMetadata: fresh.platformMetadata ?? {},
    };

    const response: Json = {
      success: true,
      postId,
      // For `updatedFields`: what the tool wrote, after the fold.
      text: text ?? null,
      hashtags: tags ?? null,
      pinterestBoardId: boardId ?? null,
      ...(slackChannel ? { slackChannel: { id: slackChannel.id, name: slackChannel.name ? `#${slackChannel.name}` : null } } : {}),
      ...(await accountCharLimitInfo(
        readiness,
        freshText,
        Array.isArray(freshContent.mediaUrls) && freshContent.mediaUrls.length > 0,
      )),
    };
    const blocker = await publishBlockers(readiness);
    if (blocker) response.publishBlocker = blocker;
    if (createdBoard) response.pinterestBoardCreated = createdBoard;
    // Threads: the hashtags became the topic, or were not kept.
    if (edit.note) response.note = edit.note;
    const options = describePlatformOptions(readiness);
    if (options) response.platformOptions = options;
    // Setting a first comment that will not post: Free keeps it (`paid_plan` at
    // publish), an account without the comment permission would fail it (#3371).
    if (body.platformOptions !== undefined || edit.account) {
      const planNotice = await firstCommentCheck(workspaceId, { actorId })(readiness.platformMetadata, readiness.accountId);
      if (planNotice) Object.assign(response, planNotice);
      // A playlist or captions the publisher will skip (no youtube.force-ssl yet, #3460).
      const extras = await youtubeExtrasCheck(workspaceId)(platform, readiness.platformMetadata, readiness.accountId);
      if (extras) Object.assign(response, extras);
    }
    const title = derivedTitleNotice(platform, freshText, hasExplicitYoutubeTitle(readiness));
    if (title) response.derivedTitle = title;
    // The schedule was held for a person to approve: not scheduled yet.
    if (outcome.pendingApproval) {
      response.status = 'pending_approval';
      response.pendingApproval = true;
      response.message = PENDING_APPROVAL_MESSAGE;
    }
    // A draft's proposed time moved: would schedule_post be refused there?
    if (scheduledFor && fresh.status === 'draft' && readiness.accountId && platform) {
      const conflict = await proposedTimeConflict({
        ownerId: (fresh.ownerId as string | undefined) ?? actorId,
        workspaceId,
        accountId: readiness.accountId,
        platform,
        at: scheduledFor,
      });
      if (conflict) response.proposedTimeConflict = conflict;
    }
    const mentions = draftMentionNotice(platform, freshText, freshContent.userTags || []);
    if (mentions) response.mentions = mentions;
    // A text edit: does the new copy now read like another post on the account?
    if (text !== undefined && readiness.accountId) {
      const similar = await findSimilarRecent({ workspaceId, accountId: readiness.accountId, text: freshText, excludeId: postId });
      if (similar.length) response.similarRecent = similar;
    }
    // Only when this edit moved the post onto a Pinterest account: ordinary
    // edits should not cost a Pinterest round trip each.
    if (newAccount && newPlatform === 'pinterest') {
      const notice = await draftBoardNotice(ctx, newAccount, chosenPinterestBoardId(fresh.platformMetadata, newAccount.id));
      if (notice) response.pinterestBoard = notice;
    }
    return NextResponse.json(response);
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.update_post', {
      body: { error: 'Failed to update post.' },
      workspaceId,
    });
  }
}
