import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { scheduleStoredPost } from '@/lib/posts/publish-post';
import { agentPendingApprovalBody, agentSendRefusal } from '@/lib/posts/send-refusal-payload';
import { accountDispatchRefusal, postAccountId } from '@/lib/posts/account-guard';
import { isBeyondScheduleHorizon, MAX_SCHEDULE_DAYS } from '@/lib/posts/create-posts';
import { internalActorRefusal } from '@/lib/mcp/internal-actor';
import { isNextSlot, resolveNextSlot, type UsedSlot } from '@/lib/posts/next-slot';

const adminDb = getAdminDb();

const PUBLISHED_MESSAGE =
  'This post is already published, so it cannot be scheduled. To publish this content again, create a new post.';

/**
 * POST /api/internal/workspace/[workspaceId]/schedule-post
 *
 * Internal endpoint called by the agent service (OIDC auth) to schedule a post.
 * Creates Cloud Tasks that execute publishing at the scheduled time.
 *
 * Body: { postId: string, scheduledFor: string (ISO 8601, or "next_slot"), actorId: string, tiktokSettings?: object }
 * `"next_slot"`: the account's next free weekly posting slot (`resolveNextSlot`);
 * the answer names it in `slot`. No slots, or none free: 409 `no_posting_slots` /
 * `no_free_slot`, nothing written.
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
    const { postId, scheduledFor, actorId, tiktokSettings } = await request.json();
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
    let scheduleDate: Date;
    if (isNextSlot(scheduledFor)) {
      const next = await resolveNextSlot({
        workspaceId: params.workspaceId,
        accountId: postAccountId(postData) ?? undefined,
        platform: typeof postData.platform === 'string' ? postData.platform : undefined,
        postId,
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
          postId,
        },
        { status: 400 }
      );
    }

    // Cloud Tasks refuses a scheduleTime more than 720h out. Unchecked, that
    // refusal arrived after commitPost had already marked the post scheduled,
    // so the post read "scheduled" with no task behind it and never published
    // (2026-10-03). Refused here, before anything is written, as
    // a machine code the agent hands the model verbatim.
    if (isBeyondScheduleHorizon(scheduleDate)) {
      // error-reporting: log-only — a request outside the scheduling window,
      // refused as a product outcome, not a defect
      return NextResponse.json(
        {
          error: 'schedule_too_far',
          message:
            `Posts can be scheduled at most ${MAX_SCHEDULE_DAYS} days ahead. The draft is saved. ` +
            `Tell the user, and offer to schedule it closer or to schedule it once the date is within ${MAX_SCHEDULE_DAYS} days.`,
          maxDays: MAX_SCHEDULE_DAYS,
          postId,
        },
        { status: 400 }
      );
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
    });
    if (!outcome.ok) return agentSendRefusal(outcome.refusal, postId, PUBLISHED_MESSAGE);
    const { platform } = outcome;
    if (outcome.pendingApproval) return NextResponse.json(agentPendingApprovalBody(postId, platform, scheduleDate));

    return NextResponse.json({
      success: true,
      postId,
      scheduledFor: scheduleDate.toISOString(),
      platform,
      ...(slot ? { slot } : {}),
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.schedule_post', {
      body: { error: 'Failed to schedule post' },
      workspaceId: params.workspaceId,
    });
  }
}
