import { NextRequest, NextResponse } from 'next/server';
import { pinterestBoardBlocker, PINTEREST_BOARD_REQUIRED } from '@/lib/posts/pinterest-board-gate';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { dispatchRefusal } from '@/lib/posts/dispatch-guards';
import { PostQuotaExceededError, quotaRefusalPayload } from '@/lib/posts/commit-post';
import { schedulePostById } from '@/lib/posts/schedule-post';
import { dailyCapRefusalPayload, isDailyCapRefusal } from '@/lib/posts/daily-cap';
import { isPostingGuardRefusal, postingGuardRefusalPayload } from '@/lib/posts/posting-guards';
import { isBeyondScheduleHorizon, MAX_SCHEDULE_DAYS } from '@/lib/posts/create-posts';

const adminDb = getAdminDb();

/**
 * POST /api/internal/workspace/[workspaceId]/schedule-post
 *
 * Internal endpoint called by the agent service (OIDC auth) to schedule a post.
 * Creates Cloud Tasks that execute publishing at the scheduled time.
 *
 * Body: { postId: string, scheduledFor: string (ISO 8601) }
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const params = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { postId, scheduledFor } = await request.json();
    if (!postId || !scheduledFor) {
      return NextResponse.json({ error: 'postId and scheduledFor are required' }, { status: 400 });
    }

    // Both date refusals carry a machine code, like `schedule_too_far` below.
    // As prose they reached the agent as a bare RuntimeError: `schedule_campaign`
    // filed a $exception per post and told the model only "Failed to schedule.",
    // so it retried six times and then published the posts immediately instead
    // (prd, 2026-10-13: five posts, one past timestamp). `serverTime` is there so
    // the model can see how far off its clock or timezone was.
    const scheduleDate = new Date(scheduledFor);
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

    const postDoc = await adminDb.collection('posts').doc(postId).get();
    if (!postDoc.exists) {
      return NextResponse.json({ error: 'Post not found' }, { status: 404 });
    }

    const postData = postDoc.data()!;
    if (postData.workspaceId !== params.workspaceId) {
      return NextResponse.json({ error: 'Post does not belong to this workspace' }, { status: 403 });
    }

    if (postData.status === 'published') {
      // A machine code, not prose: `nextjs_client` only treats a coded 4xx as a
      // refusal. As prose it became "Failed to publish post <id>" and an
      // `$exception`, and ChatGPT retried an edited, already-live post three
      // times (prd, 2026-10-12).
      return NextResponse.json(
        { error: 'post_already_published', message: 'This post is already published, so it cannot be scheduled. To publish this content again, create a new post.' },
        { status: 409 },
      );
    }

    const platform = postData.platform as string | undefined;
    if (!platform) {
      return NextResponse.json({ error: 'Post is not bound to a platform' }, { status: 400 });
    }

    // The dispatch guards (`dispatchRefusal`): refuse what the platform would
    // reject, before quota or Cloud Tasks, with the composer link that fixes it.
    const guardRefusal = await dispatchRefusal(postId, postData, params.workspaceId);
    if (guardRefusal) {
      // error-reporting: log-only — the post breaks a platform rule (over the
      // limit, media missing or wrong): a product refusal the model relays.
      return NextResponse.json({ ...guardRefusal, postId }, { status: 400 });
    }

    // Refused here, before quota or Cloud Tasks, for the same reason as
    // /api/posts/update: an MCP draft never passed the composer's board picker.
    if (platform === 'pinterest' && typeof postData.accountId === 'string') {
      const boardBlocker = await pinterestBoardBlocker(postData.accountId, postData.platformMetadata);
      if (boardBlocker) {
        return NextResponse.json({ error: boardBlocker, code: PINTEREST_BOARD_REQUIRED, postId }, { status: 400 });
      }
    }

    // Commit, mint the task, replace the old one and emit `post_scheduled`:
    // the sequence every schedule shares (`schedulePostById`).
    try {
      await schedulePostById({
        postId,
        workspaceId: params.workspaceId,
        ownerId: postData.ownerId as string,
        at: scheduleDate,
        platform,
        surface: 'internal_schedule',
        previous: postData,
      });
    } catch (error) {
      if (isDailyCapRefusal(error)) {
        // error-reporting: log-only — the account's daily cap, a product outcome
        return NextResponse.json({ ...dailyCapRefusalPayload(error), postId }, { status: 429 });
      }
      if (error instanceof PostQuotaExceededError) {
        // error-reporting: log-only — a plan limit refusal, answered with a 429 —
        // a product outcome, not a defect
        return NextResponse.json({ ...quotaRefusalPayload(error), postId }, { status: 429 });
      }
      if (isPostingGuardRefusal(error)) {
        // error-reporting: log-only — a platform-standing refusal (duplicate or
        // burst on one account): a product outcome. Coded, so the agent's
        // nextjs_client raises InternalRefusal and the tool re-emits it.
        return NextResponse.json({ ...postingGuardRefusalPayload(error), postId }, { status: 409 });
      }
      throw error;
    }

    return NextResponse.json({
      success: true,
      postId,
      scheduledFor: scheduleDate.toISOString(),
      platform,
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.schedule_post', {
      body: { error: 'Failed to schedule post' },
      workspaceId: params.workspaceId,
    });
  }
}
