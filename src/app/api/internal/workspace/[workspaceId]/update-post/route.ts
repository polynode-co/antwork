import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { reportServerError } from '@/lib/server-error-reporting';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { composeUrl } from '@/lib/compose/compose-focus';
import { chosenPinterestBoardId } from '@/lib/platforms/pinterest/boards';
import { quotaRefusalPayload } from '@/lib/posts/commit-post';
import { dailyCapRefusalPayload } from '@/lib/posts/daily-cap';
import { postingGuardRefusalPayload } from '@/lib/posts/posting-guards';
import { MAX_SCHEDULE_DAYS, SUPPORTED_PLATFORMS } from '@/lib/posts/create-posts';
import { foldHashtagsForPlatform } from '@/lib/posts/fold-hashtags';
import {
  charLimitInfo,
  derivedTitleNotice,
  draftMentionNotice,
  hasExplicitYoutubeTitle,
  publishBlockers,
} from '@/lib/posts/post-readiness';
import {
  createBoardForAccount,
  createDraftContext,
  describePlatformOptions,
  draftBoardNotice,
  normalizePlatformOptions,
  validateBoardChoice,
  type DraftAccount,
} from '@/lib/posts/draft-input';
import { editRefusal, updatePost, type UpdateRefusal } from '@/lib/posts/update-post';
import type { Platform } from '@/lib/platforms/common/text-validations';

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
  'This post is already published and cannot be edited here. Changes ' +
  'would not reach the live post; to post a revised version, create a ' +
  'new post.';

/** The tool's answer for each refusal `updatePost` can give, as the agent gave it. */
function mcpRefusal(refusal: Exclude<UpdateRefusal, { kind: 'schedule_failed' }>, postId: string) {
  switch (refusal.kind) {
    case 'not_found':
      return refused({ error: 'Post not found.' });
    case 'forbidden':
      return refused({ error: 'Post not found.' });
    case 'published':
      return refused({ error: 'post_already_published', message: PUBLISHED_MESSAGE, postId });
    case 'not_editable':
      return refused({
        error: 'post_not_editable',
        message: `Only a draft, scheduled or failed post can be edited; this one is ${String(refusal.status)}.`,
        postId,
      });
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
    case 'schedule_too_far':
      return refused({
        error: 'schedule_too_far',
        message:
          `Posts can be scheduled at most ${MAX_SCHEDULE_DAYS} days ahead. The draft is saved. ` +
          `Tell the user, and offer to schedule it closer or to schedule it once the date is within ${MAX_SCHEDULE_DAYS} days.`,
        maxDays: MAX_SCHEDULE_DAYS,
        postId,
      });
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
      return refused({ ...quotaRefusalPayload(refusal.error), postId });
    case 'daily_cap':
      return refused({ ...dailyCapRefusalPayload(refusal.error), postId });
    case 'posting_guard':
      return refused({ ...postingGuardRefusalPayload(refusal.error), postId });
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
 *         scheduledFor?, pinterestBoardId?, platformOptions? }
 * 200:  { success, postId, text, hashtags, pinterestBoardId, characterCount…, publishBlocker?,
 *         pinterestBoardCreated?, platformOptions?, derivedTitle?, mentions?, pinterestBoard? }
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

    const db = getAdminDb();
    const snap = await db.collection('posts').doc(postId).get();
    const post = snap.exists ? (snap.data() ?? {}) : null;
    if (!post || post.deletedAt || post.workspaceId !== workspaceId) return refused({ error: 'Post not found.' });
    // Before anything below can change Pinterest.
    const notEditable = editRefusal(post);
    if (notEditable) return mcpRefusal(notEditable, postId);

    const ctx = createDraftContext(workspaceId);
    const accountSnap = async (id: string): Promise<DraftAccount | undefined> => {
      const s = await db.collection('social_accounts').doc(id).get();
      return s.exists ? { ...s.data(), id: s.id } : undefined;
    };

    // Rebind to another account: the post's platform follows it.
    const newAccountId = typeof body.accountId === 'string' ? body.accountId : undefined;
    let newAccount: DraftAccount | undefined;
    let newPlatform: string | undefined;
    if (newAccountId !== undefined) {
      newAccount = await accountSnap(newAccountId);
      if (!newAccount || newAccount.workspaceId !== workspaceId || !newAccount.isActive) {
        return refused({
          error: `Social account '${newAccountId}' not found in this workspace, or it has been disconnected.`,
        });
      }
      newPlatform = typeof newAccount.platform === 'string' && newAccount.platform ? newAccount.platform : undefined;
      if (!newPlatform || !SUPPORTED_PLATFORMS.includes(newPlatform as Platform)) {
        return refused({ error: `Account is bound to an unknown platform: ${newPlatform ? `'${newPlatform}'` : 'None'}` });
      }
    }
    const targetAccountId = newAccountId || (post.accountId as string | undefined) || '';
    const targetPlatform = newPlatform || (post.platform as string | undefined) || '';
    const content = isObject(post.content) ? post.content : {};

    // Hashtags fold into the text (the new text, else the stored one); a tag
    // the text already carries is not added again. YouTube keeps them as tags.
    let text = typeof body.text === 'string' ? body.text : undefined;
    let tags = Array.isArray(hashtags) ? (hashtags as string[]) : undefined;
    if (tags !== undefined) {
      const base = text ?? (typeof content.text === 'string' ? content.text : '');
      const folded = foldHashtagsForPlatform(targetPlatform, base, tags);
      if (text !== undefined || folded.text !== base) text = folded.text;
      tags = folded.hashtags ?? undefined;
    }

    // The board belongs to the account the post is bound to after this call.
    let targetAccount: DraftAccount | undefined = newAccount;
    const target = async () => (targetAccount ??= targetAccountId ? await accountSnap(targetAccountId) : undefined);
    let boardId = typeof body.pinterestBoardId === 'string' ? body.pinterestBoardId.trim() || undefined : undefined;
    let patch: Record<string, Record<string, unknown>> | undefined;
    if (boardId) {
      if (targetPlatform !== 'pinterest') return refused({ error: 'pinterest_board_id only applies to a Pinterest post.' });
      const problem = await validateBoardChoice(ctx, (await target()) ?? { id: targetAccountId }, boardId);
      if (problem) return refused({ ...problem, postId });
      patch = { [targetAccountId]: { boardId } };
    }

    const settings = normalizePlatformOptions(targetPlatform, body.platformOptions, { allowActions: true, caller: 'mcp' });
    if ('error' in settings) {
      return refused({ ...settings, postId, settingsUrl: composeUrl(workspaceId, postId, 'settings') });
    }
    // A Pinterest `newBoardName`: the composer's "Create board", made after
    // every setting above passed, so a refused edit leaves no board behind.
    let createdBoard: { id: string; name: string } | undefined;
    if (settings.newBoardName) {
      if (boardId) {
        return refused({
          error: 'pinterest_board_id and platform_options.newBoardName both name a board. Pass one of them.',
          postId,
        });
      }
      const created = await createBoardForAccount(ctx, await target(), settings.newBoardName);
      if ('error' in created) return refused({ ...created, postId });
      createdBoard = created.board;
      boardId = createdBoard.id;
      patch = { [targetAccountId]: { boardId } };
    }
    if (Object.keys(settings.patch).length) {
      patch ??= { [targetAccountId]: {} };
      Object.assign(patch[targetAccountId], settings.patch);
    }

    const outcome = await updatePost({
      postId,
      actorId,
      workspaceId,
      post,
      ...(text !== undefined || tags !== undefined
        ? { content: { set: { ...(text !== undefined ? { text } : {}), ...(tags !== undefined ? { hashtags: tags } : {}) } } }
        : {}),
      ...(patch ? { platformMetadata: { merge: patch } } : {}),
      ...(newAccountId !== undefined && newPlatform ? { account: { id: newAccountId, platform: newPlatform } } : {}),
      ...(typeof body.campaignId === 'string' ? { campaignId: body.campaignId } : {}),
      ...(typeof body.goal === 'string' ? { goal: body.goal } : {}),
      ...(body.status === 'draft' || body.status === 'scheduled' ? { status: body.status } : {}),
      ...(scheduledFor ? { scheduledFor } : {}),
      surface: 'mcp',
      dispatchGuards: true,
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
      return mcpRefusal(outcome.refusal, postId);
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
      ...charLimitInfo(platform, freshText),
    };
    const blocker = await publishBlockers(readiness);
    if (blocker) response.publishBlocker = blocker;
    if (createdBoard) response.pinterestBoardCreated = createdBoard;
    const options = describePlatformOptions(readiness);
    if (options) response.platformOptions = options;
    const title = derivedTitleNotice(platform, freshText, hasExplicitYoutubeTitle(readiness));
    if (title) response.derivedTitle = title;
    const mentions = draftMentionNotice(platform, freshText, freshContent.userTags || []);
    if (mentions) response.mentions = mentions;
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
