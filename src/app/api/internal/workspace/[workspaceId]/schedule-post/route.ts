import { NextRequest, NextResponse } from 'next/server';
import { xUsageNotice } from '@/lib/posts/x-allowance';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { scheduleStoredPost } from '@/lib/posts/publish-post';
import { agentPendingApprovalBody, agentSendRefusal } from '@/lib/posts/send-refusal-payload';
import { accountDispatchRefusal, postAccountId } from '@/lib/posts/account-guard';
import { isBeyondOwnerHorizon, scheduleTooFarDetails } from '@/lib/posts/schedule-horizon';
import { inPastWindow, refusalTimeZone, tooFarWindow } from '@/lib/posts/schedule-refusal-window';
import { internalActorRefusal } from '@/lib/mcp/internal-actor';
import { recordRoutinePosts, routineGate } from '@/lib/routines/routines';
import { routineAgentRefusal } from '@/lib/routines/http';
import { isNextSlot, resolveNextSlot, type NextSlotFallback, type UsedSlot } from '@/lib/posts/next-slot';
import { movingPostIdsFrom } from '@/lib/posts/posting-guards';
import { firstCommentCheck } from '@/lib/comments/first-comment-plan';
import { youtubeExtrasCheck } from '@/lib/platforms/youtube/extras-notice';
import { holdBeforeSend, holdOnRefusal } from '@/lib/posts/awaiting-media';
import { agentYouTubeOptions } from '@/lib/platforms/youtube/consent-input';

const adminDb = getAdminDb();

const PUBLISHED_MESSAGE =
  'This post is already published, so it cannot be scheduled. To publish this content again, create a new post.';

/**
 * POST /api/internal/workspace/[workspaceId]/schedule-post
 *
 * Internal endpoint called by the agent service (OIDC auth) to schedule a post.
 * Creates Cloud Tasks that execute publishing at the scheduled time.
 *
 * Body: { postId: string, scheduledFor: string (ISO 8601, or "next_slot"), actorId: string, tiktokSettings?: object,
 *         movingPostIds?: string[], routineId?: string, client?: string, youtubeConsent?: object }
 * `youtubeConsent`: the user's yes to a YouTube post's summary, as on
 * `publish-post` (`agentYouTubeOptions`).
 * `movingPostIds`: posts of the same `schedule_post(schedules)` call that move
 * after this one; their current times do not count against it (`commitPost`).
 * `routineId`: a routine run's schedule, held to the routine's mode and accounts
 * (`routineGate`, 409 `routine_*`) and recorded on its run.
 * `awaitMedia: true`: the caller is ChatGPT; a post refused for its missing
 * media, or whose upload never arrived, is held at this time and goes out once
 * the image is added (`awaiting-media.ts`, #3555), answered with `awaitingMedia`.
 * `"next_slot"`: the account's next free weekly posting slot (`resolveNextSlot`);
 * the answer names it in `slot`. An account with no slots falls back to the
 * workspace's preferred times, else the soonest time its limits allow, and the
 * answer says which in `slotFallback`. None free: 409 `no_free_slot` (or
 * `no_posting_slots` with nothing to fall back to), nothing written.
 * The actor must be a member allowed to send posts (`internalActorRefusal`:
 * 403 `not_a_member`); then the account check (`accountDispatchRefusal`) runs
 * before the time is checked, its reconnect links signed for the actor.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const params = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { postId, scheduledFor, actorId, tiktokSettings, movingPostIds, routineId, client, awaitMedia, youtubeConsent } = await request.json();
    if (!postId || !scheduledFor) {
      return NextResponse.json({ error: 'postId and scheduledFor are required' }, { status: 400 });
    }
    const actorRefusal = await internalActorRefusal(actorId, params.workspaceId, 'send_post');
    if (actorRefusal) return actorRefusal;

    const postDoc = await adminDb.collection('posts').doc(postId).get();
    if (!postDoc.exists) {
      return NextResponse.json({ error: 'Post not found' }, { status: 404 });
    }

    const postData = postDoc.data()!;
    if (postData.workspaceId !== params.workspaceId) {
      return NextResponse.json({ error: 'Post does not belong to this workspace' }, { status: 403 });
    }

    if (routineId != null && (typeof routineId !== 'string' || !routineId)) {
      return NextResponse.json({ error: 'invalid_arguments', message: 'routineId must be a string.' }, { status: 400 });
    }
    if (routineId) {
      const gate = await routineGate({
        routineId,
        workspaceId: params.workspaceId,
        action: 'schedule',
        accountIds: [String(postAccountId(postData) ?? '')],
      });
      // error-reporting: log-only — the routine's own mode, a refusal the model relays.
      if (!gate.ok) return routineAgentRefusal(gate);
    }

    // First, as the agent checked it before calling here: an account that
    // cannot post makes every other answer moot.
    if (typeof actorId === 'string' && actorId) {
      const accountRefusal = await accountDispatchRefusal(params.workspaceId, postAccountId(postData), actorId, 'schedule');
      // error-reporting: log-only — the account cannot post: a product refusal the model relays with its link.
      if (accountRefusal) return NextResponse.json(accountRefusal, { status: 409 });
    }

    // Both date refusals carry a machine code, like `schedule_too_far` below.
    // As prose they reached the agent as a bare RuntimeError: `schedule_campaign`
    // filed a $exception per post and told the model only "Failed to schedule.",
    // so it retried six times and then published the posts immediately instead
    // (prd, 2026-10-13: five posts, one past timestamp). `serverTime` is there so
    // the model can see how far off its clock or timezone was.
    let slot: UsedSlot | undefined;
    let slotFallback: NextSlotFallback | undefined;
    let scheduleDate: Date;
    if (isNextSlot(scheduledFor)) {
      const next = await resolveNextSlot({
        workspaceId: params.workspaceId,
        accountId: postAccountId(postData) ?? undefined,
        platform: typeof postData.platform === 'string' ? postData.platform : undefined,
        postId,
        fallback: true,
      });
      // error-reporting: log-only — no slot set or none free: the user's settings, refused with a code.
      if (!next.ok) {
        return NextResponse.json(
          { error: next.code, message: next.message, postId, ...('soonestAt' in next && next.soonestAt ? { soonestAt: next.soonestAt } : {}) },
          { status: 409 }
        );
      }
      scheduleDate = next.at;
      slot = next.slot;
      slotFallback = next.fallback;
    } else {
      scheduleDate = new Date(scheduledFor);
    }
    if (isNaN(scheduleDate.getTime())) {
      // error-reporting: log-only — a malformed date from the caller, refused as a product outcome
      return NextResponse.json(
        {
          error: 'invalid_scheduled_for',
          message: `"${String(scheduledFor).slice(0, 64)}" is not a valid ISO 8601 date and time. The draft is saved and was not scheduled.`,
          postId,
        },
        { status: 400 }
      );
    }

    const now = new Date();
    if (scheduleDate <= now) {
      // error-reporting: log-only — a time that has already passed, refused as a product outcome
      return NextResponse.json(
        {
          error: 'schedule_in_past',
          message:
            `${scheduleDate.toISOString()} has already passed (server time ${now.toISOString()}). ` +
            'The draft is saved and was not scheduled. Pick a later time, or publish it now if that is what the user wants.',
          serverTime: now.toISOString(),
          ...inPastWindow(now, await refusalTimeZone(params.workspaceId, postAccountId(postData))),
          postId,
        },
        { status: 400 }
      );
    }

    // Past the owner's window (Free: 30 days; paid plans schedule any time,
    // with the Cloud Task minted later by the hourly cron when the post is
    // further out than Cloud Tasks accepts). Refused here, before anything is
    // written, as a machine code the agent hands the model verbatim.
    if (await isBeyondOwnerHorizon(scheduleDate, postData.ownerId as string | undefined)) {
      // error-reporting: log-only — a request outside the plan's scheduling
      // window, refused as a product outcome, not a defect
      const tooFar = scheduleTooFarDetails(now, params.workspaceId);
      return NextResponse.json(
        {
          error: 'schedule_too_far',
          message:
            `${tooFar.message} The draft is saved. Tell the user: they can pick a time within ${tooFar.maxDays} days, ` +
            `or upgrade to schedule any time (${tooFar.upgradeUrl}).`,
          maxDays: tooFar.maxDays,
          latestAt: tooFar.latestAt,
          upgradeUrl: tooFar.upgradeUrl,
          ...tooFarWindow(now, await refusalTimeZone(params.workspaceId, postAccountId(postData))),
          postId,
        },
        { status: 400 }
      );
    }

    // ChatGPT (`awaitMedia`, #3555): a post whose image never arrived is held
    // at this time until it does, not sent without it (`awaiting-media.ts`).
    const hold =
      awaitMedia === true
        ? { postId, post: postData, workspaceId: params.workspaceId, action: 'schedule' as const, at: scheduleDate, actorId, tiktokSettings }
        : null;
    if (hold) {
      const held = await holdBeforeSend(hold);
      // error-reporting: log-only — held for its image: a product outcome the model relays with its link.
      if (held) return NextResponse.json(held, { status: 409 });
    }

    // The checks every dispatch shares, then commit, mint the task, replace
    // the old one and emit `post_scheduled` (`scheduleStoredPost`).
    const outcome = await scheduleStoredPost({
      postId,
      post: postData,
      workspaceId: params.workspaceId,
      surface: 'internal_schedule',
      tiktokSettings,
      at: scheduleDate,
      actorId: typeof actorId === 'string' && actorId ? actorId : undefined,
      movingPostIds: movingPostIdsFrom(movingPostIds),
      youtube: agentYouTubeOptions({ youtubeConsent, routineId, actorId, client }),
    });
    if (!outcome.ok) {
      const held = hold ? await holdOnRefusal(outcome.refusal, hold) : null;
      // error-reporting: log-only — media missing, held for it: a product refusal the model relays with its link.
      if (held) return NextResponse.json(held, { status: 400 });
      return agentSendRefusal(outcome.refusal, postId, PUBLISHED_MESSAGE, params.workspaceId);
    }
    const { platform } = outcome;
    if (outcome.pendingApproval) {
      return NextResponse.json(
        agentPendingApprovalBody(postId, platform, scheduleDate, outcome.youtubeConsent ? { workspaceId: params.workspaceId } : undefined),
      );
    }

    if (routineId) {
      await recordRoutinePosts({ routineId, kind: 'scheduled', postIds: [postId], client: typeof client === 'string' ? client : null });
    }

    return NextResponse.json({
      success: true,
      postId,
      scheduledFor: scheduleDate.toISOString(),
      platform,
      ...(slot ? { slot } : {}),
      ...(slotFallback ? { slotFallback } : {}),
      // At 80% of the X fair-use ceiling or past it (#2725).
      ...(platform === 'x' ? await xUsageNotice(postData.ownerId as string | undefined) : {}),
      // A first comment that will not post (Free, or an account without the
      // comment permission, #3371): said now, not after the post is live.
      ...((await firstCommentCheck(params.workspaceId, {
        actorId: typeof actorId === 'string' && actorId ? actorId : null,
      })(postData.platformMetadata, postAccountId(postData))) ?? {}),
      // A playlist or captions the publisher will skip (no youtube.force-ssl yet, #3460).
      ...((await youtubeExtrasCheck(params.workspaceId)(platform, postData.platformMetadata, postAccountId(postData))) ?? {}),
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.schedule_post', {
      body: { error: 'Failed to schedule post' },
      workspaceId: params.workspaceId,
    });
  }
}
