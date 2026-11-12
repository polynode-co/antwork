import { NextRequest, NextResponse } from 'next/server';
import { reportServerError } from '@/lib/server-error-reporting';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { dailyCapCode, dailyCapMessage } from '@/lib/posts/daily-cap';
import { postingGuardMessage } from '@/lib/posts/posting-guards';
import { scheduleTooFarDetails } from '@/lib/posts/schedule-horizon';
import { billingHref } from '@/lib/billing/billing-link';
import { PINTEREST_BOARD_REQUIRED } from '@/lib/posts/pinterest-board-gate';
import { updatePost, type UpdateRefusal } from '@/lib/posts/update-post';

const adminDb = getAdminDb();

/**
 * PUT /api/posts/update — the composer's, calendar's and Posts list's edits.
 *
 * Parses the browser's body and renders the answer; the edit itself is
 * `updatePost` (`src/lib/posts/update-post.ts`), shared with MCP `update_post`.
 * `error` stays a human sentence: compose and the calendar show it as the toast.
 */
export async function PUT(request: NextRequest) {
  // Hoisted above the try so the catch can attribute the failure to a
  // person. An `$exception` with no distinctId cannot be joined to the
  // user, their plan, or the session replay that produced it.
  let authenticatedUserId: string | undefined;
  try {
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    authenticatedUserId = authResult.userId;

    const body = await request.json();
    const { postId, content, scheduledFor, userId, platformMetadata, status, campaignId } = body;

    if (!postId) {
      return NextResponse.json({ error: 'Post ID is required' }, { status: 400 });
    }
    // If userId is provided in body, verify it matches authenticated user
    if (userId && authenticatedUserId !== userId) {
      return NextResponse.json({ error: 'Unauthorized - User ID mismatch' }, { status: 403 });
    }

    let scheduledDate: Date | undefined;
    if (scheduledFor !== undefined) {
      scheduledDate = new Date(scheduledFor);
      if (isNaN(scheduledDate.getTime())) {
        return NextResponse.json({ error: 'Invalid scheduledFor date' }, { status: 400 });
      }
    }

    // The compose UI still tracks targets in an array-shaped state; accept
    // either an explicit `accountId` or a single-element `platforms` array,
    // resolved to the account's flat `accountId` / `platform` when it is one
    // of this workspace's accounts.
    let ref: string | undefined;
    if (typeof body.accountId === 'string' && body.accountId) {
      ref = body.accountId;
    } else if (Array.isArray(body.platforms) && body.platforms.length === 1 && typeof body.platforms[0] === 'string') {
      ref = body.platforms[0];
    }
    const postSnap = await adminDb.collection('posts').doc(postId).get();
    if (!postSnap.exists) {
      return NextResponse.json({ error: 'Post not found' }, { status: 404 });
    }
    const post = postSnap.data() ?? {};

    let account: { id: string; platform: string } | undefined;
    if (ref) {
      try {
        const accountSnap = await adminDb.collection('social_accounts').doc(ref).get();
        const accountData = accountSnap.exists ? accountSnap.data() : undefined;
        if (accountData?.platform && accountData.workspaceId === post.workspaceId) {
          account = { id: ref, platform: accountData.platform };
        }
      } catch (err) {
        // error-reporting: log-only — the edit goes ahead without the rebind
        console.warn('[posts/update] flat-account lookup failed:', err);
      }
    }

    const outcome = await updatePost({
      postId,
      actorId: authenticatedUserId,
      post,
      ...(content !== undefined ? { content: { replace: content } } : {}),
      ...(platformMetadata !== undefined ? { platformMetadata: { replace: platformMetadata } } : {}),
      ...(account ? { account } : {}),
      ...(campaignId === null || typeof campaignId === 'string' ? { campaignId } : {}),
      ...(status !== undefined ? { status } : {}),
      ...(scheduledDate ? { scheduledFor: scheduledDate } : {}),
      surface: 'web',
      // A schedule is refused for what the platform would reject, as every
      // other dispatch is (`dispatch-guards.ts`).
      dispatchGuards: true,
    });

    if (!outcome.ok) {
      if (outcome.refusal.kind === 'schedule_failed') {
        // Reported. Cloud Tasks is ours — queue name, IAM, the OIDC audience.
        // The edit is saved and the post is back on its old schedule.
        const taskError = outcome.refusal.error;
        await reportServerError(taskError, 'api.posts.update_cloud_task', { distinctId: authenticatedUserId });
        return NextResponse.json(
          {
            error: 'Failed to update task schedule',
            details: taskError instanceof Error ? taskError.message : 'Unknown error',
          },
          { status: 500 }
        );
      }
      return webRefusal(outcome.refusal, typeof post.workspaceId === 'string' ? post.workspaceId : null);
    }

    return NextResponse.json({
      success: true,
      postId,
      cloudTaskName: outcome.cloudTaskName,
      // Held for approval: the post reads `pending_approval`, nothing is queued.
      ...(outcome.pendingApproval ? { status: 'pending_approval' } : {}),
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.posts.update', {
      distinctId: authenticatedUserId,
      body: {
        error: 'Failed to update post',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
    });
  }
}

// error-reporting: log-only — every refusal here is a product outcome (a
// read-only post, a time outside the window, a plan or platform limit),
// answered with a 4xx the composer shows as a toast.
function webRefusal(refusal: Exclude<UpdateRefusal, { kind: 'schedule_failed' }>, workspaceId: string | null) {
  switch (refusal.kind) {
    case 'not_found':
      return NextResponse.json({ error: 'Post not found' }, { status: 404 });
    case 'forbidden':
      return NextResponse.json({ error: "Forbidden - not a member of this post's workspace" }, { status: 403 });
    case 'published':
      return NextResponse.json({ error: 'Cannot edit posts that have been published' }, { status: 403 });
    case 'not_editable':
      return NextResponse.json({ error: 'Can only update draft, scheduled, failed or pending-approval posts' }, { status: 400 });
    case 'invalid_status':
      return NextResponse.json(
        { error: 'A post can only be set to draft, scheduled or published.', code: 'invalid_status' },
        { status: 400 }
      );
    case 'schedule_in_past':
      return NextResponse.json({ error: 'Scheduled time must be in the future' }, { status: 400 });
    case 'schedule_too_far': {
      // Free's window; every paid plan schedules any time.
      const tooFar = scheduleTooFarDetails(new Date(), workspaceId);
      return NextResponse.json(
        {
          error: `On Free, posts can be scheduled up to ${tooFar.maxDays} days ahead. Upgrade to schedule any time.`,
          code: 'schedule_too_far',
          maxDays: tooFar.maxDays,
          latestAt: tooFar.latestAt,
          upgradeHref: billingHref({ plan: 'builder', reason: 'schedule_ahead', workspaceId }),
        },
        { status: 400 }
      );
    }
    case 'scheduled_for_required':
      return NextResponse.json(
        { error: 'Pick a future date and time to schedule this post.', code: 'scheduled_for_required' },
        { status: 400 }
      );
    case 'not_bound':
      return NextResponse.json(
        { error: 'Cannot reschedule: post is not bound to a connected social account.' },
        { status: 400 }
      );
    case 'dispatch':
      return NextResponse.json(
        { error: String(refusal.refusal.message ?? refusal.refusal.error), code: refusal.refusal.error },
        { status: 400 }
      );
    case 'pinterest_board':
      return NextResponse.json({ error: refusal.message, code: PINTEREST_BOARD_REQUIRED }, { status: 400 });
    case 'daily_cap':
      return NextResponse.json(
        { error: dailyCapMessage(refusal.error), code: dailyCapCode(refusal.error), dailyCap: refusal.error.cap },
        { status: 429 }
      );
    case 'quota': {
      const { quota } = refusal.error;
      return NextResponse.json(
        {
          error: `You've used all ${quota.limit} posts on the ${quota.plan} plan for this cycle. Upgrade, or delete a scheduled post to free a slot.`,
          code: 'post_quota_exceeded',
          used: quota.used,
          limit: quota.limit,
          cycleEnd: quota.cycle.end.toISOString(),
        },
        { status: 429 }
      );
    }
    case 'posting_guard': {
      const { error } = refusal;
      return NextResponse.json(
        {
          error: postingGuardMessage(error),
          code: error.code,
          ...(error.nextAvailableAt ? { nextAvailableAt: error.nextAvailableAt.toISOString() } : {}),
        },
        { status: 409 }
      );
    }
  }
}
