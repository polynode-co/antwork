import { NextRequest, NextResponse } from 'next/server';
import { reportServerError } from '@/lib/server-error-reporting';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { dailyCapCode, dailyCapMessage } from '@/lib/posts/daily-cap';
import { postQuotaRefusalText } from '@/lib/posts/post-quota-wording';
import { postingGuardMessage } from '@/lib/posts/posting-guards';
import { scheduleTooFarDetails } from '@/lib/posts/schedule-horizon';
import { billingHref } from '@/lib/billing/billing-link';
import { PINTEREST_BOARD_REQUIRED } from '@/lib/posts/pinterest-board-gate';
import { POST_ALREADY_PUBLISHED } from '@/lib/posts/already-published';
import { sendTokenRefusal } from '@/lib/posts/send-token-gate';
import { updatePost, type ContentChange, type MetadataChange, type UpdateRefusal } from '@/lib/posts/update-post';
import { releaseAwaitingMedia } from '@/lib/posts/awaiting-media';

const adminDb = getAdminDb();

type Json = Record<string, unknown>;

/** Posts one `postIds` call moves, as one campaign send on MCP and the API (`MAX_CAMPAIGN_POSTS`). */
const MAX_BATCH_POSTS = 10;

/**
 * Publish now's lead: a minute out on the server's clock, not the device's. The
 * publish path is a Cloud Task, and a time already past races the scheduler.
 * The browser used to send its own clock plus a minute, which a device running
 * more than a minute slow made a past time, refused as `schedule_in_past` (#3526).
 */
const PUBLISH_NOW_LEAD_MS = 60_000;

/** Fields the `postIds` form refuses: it moves posts in time, it does not edit them. */
const SINGLE_POST_FIELDS = ['postId', 'content', 'platformMetadata', 'accountId', 'platforms', 'campaignId'] as const;

/**
 * PUT /api/posts/update — the composer's, calendar's and Posts list's edits.
 *
 * Parses the browser's body and renders the answer; the edit itself is
 * `updatePost` (`src/lib/posts/update-post.ts`), shared with MCP `update_post`.
 * `error` stays a human sentence: compose and the calendar show it as the toast.
 *
 * `postIds` in place of `postId` schedules or reschedules several posts at one
 * `scheduledFor` (every version of one post, from its details page), as MCP
 * `schedule_post(post_ids=…)` does: each post through the same one-post edit
 * and answered alone, so a version refused for its own reason does not stop
 * the others. Only `scheduledFor`, `publishNow` and `status` go with `postIds`. The answer is
 * `{success, results: [{postId, success, error?, code?, status?}]}`: 200 when
 * any post moved, otherwise the first refusal's HTTP status and `error`.
 *
 * `publishNow: true` (either form) is Publish now: the server picks the time,
 * a minute out on its own clock, and any `scheduledFor` sent with it is ignored.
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

    const body = ((await request.json()) ?? {}) as Json;
    // If userId is provided in body, verify it matches authenticated user
    if (body.userId && authenticatedUserId !== body.userId) {
      return NextResponse.json({ error: 'Unauthorized - User ID mismatch' }, { status: 403 });
    }
    if (body.postIds !== undefined) return await updateMany(body, authenticatedUserId);
    return await updateOne(body, authenticatedUserId);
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

type BatchRow = { postId: string; success: boolean; error?: string; code?: string; status?: 'pending_approval' };

/** The `postIds` form: one time for several posts, each its own `updateOne`. */
async function updateMany(body: Json, actorId: string): Promise<NextResponse> {
  const raw = body.postIds;
  const ids = Array.isArray(raw) ? [...new Set(raw)] : [];
  if (!ids.length || !ids.every((id): id is string => typeof id === 'string' && id.length > 0)) {
    return NextResponse.json({ error: 'postIds must be a non-empty array of post ids' }, { status: 400 });
  }
  if (ids.length > MAX_BATCH_POSTS) {
    return NextResponse.json({ error: `At most ${MAX_BATCH_POSTS} posts can be moved in one call` }, { status: 400 });
  }
  const extra = SINGLE_POST_FIELDS.filter((key) => body[key] !== undefined);
  if (extra.length) {
    return NextResponse.json({ error: `postIds takes only scheduledFor, publishNow and status, not ${extra.join(', ')}` }, { status: 400 });
  }

  // Publish now: one server time for every version, picked once.
  const scheduledFor = body.publishNow === true ? publishNowAt() : body.scheduledFor;
  const results: BatchRow[] = [];
  // Each post's HTTP status, for the answer when none moved.
  const statuses: number[] = [];
  for (const [i, postId] of ids.entries()) {
    try {
      // The posts still to move after this one: their current times do not
      // count against its gap and cap checks (`movingPostIds`, as MCP batches).
      const res = await updateOne({ postId, scheduledFor, status: body.status }, actorId, ids.slice(i + 1));
      const data = (await res.json()) as Json;
      const ok = res.ok && data.success === true;
      statuses.push(res.status);
      results.push({
        postId,
        success: ok,
        ...(!ok && typeof data.error === 'string' ? { error: data.error } : {}),
        ...(!ok && typeof data.code === 'string' ? { code: data.code } : {}),
        ...(ok && data.status === 'pending_approval' ? { status: 'pending_approval' as const } : {}),
      });
    } catch (error) {
      // One post's unexpected failure is ours to look at, and must not stop
      // the others (a campaign send's rule).
      await reportServerError(error, 'api.posts.update_batch', { distinctId: actorId });
      statuses.push(500);
      results.push({ postId, success: false, error: 'Failed to update post' });
    }
  }

  if (results.some((r) => r.success)) return NextResponse.json({ success: true, results });
  // The first refusal's `code` too, as a one-post answer carries it: the
  // browser reads `post_quota_exceeded` from it to offer the upgrade (#3484).
  const first = results[0];
  return NextResponse.json(
    { success: false, error: first?.error ?? 'Failed to update post', ...(first?.code ? { code: first.code } : {}), results },
    { status: statuses[0] ?? 400 }
  );
}

/** Publish now's time, on this server's clock (`PUBLISH_NOW_LEAD_MS`). */
function publishNowAt(): string {
  return new Date(Date.now() + PUBLISH_NOW_LEAD_MS).toISOString();
}

/** One post's edit: the body `PUT` has always taken. */
async function updateOne(body: Json, authenticatedUserId: string, movingPostIds?: readonly string[]): Promise<NextResponse> {
  const { postId, content, platformMetadata, status, campaignId } = body;
  const scheduledFor = body.publishNow === true ? publishNowAt() : body.scheduledFor;

  if (!postId || typeof postId !== 'string') {
    return NextResponse.json({ error: 'Post ID is required' }, { status: 400 });
  }

  let scheduledDate: Date | undefined;
  if (scheduledFor !== undefined) {
    scheduledDate = new Date(scheduledFor as string);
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
    ...(content !== undefined ? { content: { replace: content } as ContentChange } : {}),
    ...(platformMetadata !== undefined ? { platformMetadata: { replace: platformMetadata } as MetadataChange } : {}),
    ...(account ? { account } : {}),
    ...(campaignId === null || typeof campaignId === 'string' ? { campaignId } : {}),
    ...(status !== undefined ? { status: status as string } : {}),
    ...(scheduledDate ? { scheduledFor: scheduledDate } : {}),
    ...(movingPostIds?.length ? { movingPostIds } : {}),
    surface: 'web',
    // A schedule is refused for what the platform would reject, as every
    // other dispatch is (`dispatch-guards.ts`).
    dispatchGuards: true,
    // A draft being scheduled (the composer's Schedule / Post now on a saved
    // draft, the Posts list's Schedule) has its connection checked as a fresh
    // schedule's is in `createPosts`: a dead token is refused now, not at its time.
    draftAccountCheck: async (accountId, at) =>
      (await sendTokenRefusal(accountId, at)) as Record<string, unknown> | null,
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

  // A held ChatGPT send waiting for its image (#3555): a draft that now has
  // media goes out, with every check a send runs (the Media page's "attach to
  // post" lands here). A post this edit scheduled itself just drops the hold.
  const awaitingSend =
    post.awaitingMedia && typeof post.workspaceId === 'string'
      ? await releaseAwaitingMedia({ postId, workspaceId: post.workspaceId })
      : null;

  return NextResponse.json({
    success: true,
    postId,
    cloudTaskName: outcome.cloudTaskName,
    // Held for approval: the post reads `pending_approval`, nothing is queued.
    ...(outcome.pendingApproval ? { status: 'pending_approval' } : {}),
    ...(awaitingSend ? { awaitingSend } : {}),
  });
}


// error-reporting: log-only — every refusal here is a product outcome (a
// read-only post, a time outside the window, a plan or platform limit),
// answered with a 4xx the composer shows as a toast.
function webRefusal(refusal: Exclude<UpdateRefusal, { kind: 'schedule_failed' }>, workspaceId: string | null) {
  switch (refusal.kind) {
    case 'account':
      return NextResponse.json(refusal.refusal, { status: 400 });
    case 'not_found':
      return NextResponse.json({ error: 'Post not found' }, { status: 404 });
    case 'forbidden':
      return NextResponse.json({ error: "Forbidden - not a member of this post's workspace" }, { status: 403 });
    case 'published':
      // The code lets the page that sent it read the post again: it was
      // showing a stale copy, published since (#3613).
      return NextResponse.json({ error: 'Cannot edit posts that have been published', code: POST_ALREADY_PUBLISHED }, { status: 403 });
    case 'not_editable':
      return NextResponse.json({ error: 'Can only update draft, scheduled, failed or pending-approval posts' }, { status: 400 });
    case 'invalid_status':
      return NextResponse.json(
        { error: 'A post can only be set to draft, scheduled or published.', code: 'invalid_status' },
        { status: 400 }
      );
    case 'schedule_in_past':
      return NextResponse.json(
        { error: 'Scheduled time must be in the future', code: 'schedule_in_past' },
        { status: 400 }
      );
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
          error: postQuotaRefusalText(quota),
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
