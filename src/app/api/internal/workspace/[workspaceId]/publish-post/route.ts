import { NextRequest, NextResponse } from 'next/server';
import { pinterestBoardBlocker, PINTEREST_BOARD_REQUIRED } from '@/lib/posts/pinterest-board-gate';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { serverErrorResponse } from '@/lib/api-error';
import { dispatchRefusal } from '@/lib/posts/dispatch-guards';
import { commitPost, PostQuotaExceededError, quotaRefusalPayload } from '@/lib/posts/commit-post';
import { dailyCapRefusalPayload, isDailyCapRefusal } from '@/lib/posts/daily-cap';
import { isPostingGuardRefusal, postingGuardRefusalPayload } from '@/lib/posts/posting-guards';

const adminDb = getAdminDb();

/**
 * POST /api/internal/workspace/[workspaceId]/publish-post
 *
 * Internal endpoint called by the agent service (OIDC auth) to publish a post immediately.
 * Creates Cloud Tasks that execute publishing to each platform.
 *
 * Body: { postId: string }
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const params = await props.params;
  // Basic auth check (OIDC token from agent service)
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { postId } = await request.json();
    if (!postId) {
      return NextResponse.json({ error: 'postId is required' }, { status: 400 });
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
        { error: 'post_already_published', message: 'This post is already published. Edits made after publishing do not change the live post; to publish again, create a new post.' },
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

    // Commit before minting the task, so a refused post never gets a live
    // publish queued behind it.
    const deliverAt = new Date();
    try {
      await commitPost({
        postId,
        ownerId: postData.ownerId as string,
        workspaceId: params.workspaceId,
        toStatus: 'scheduled',
        deliverAt,
        surface: 'internal_publish',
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

    // Clear the last attempt's outcome before queuing this one. `publish_post`
    // in the agent waits on `platformStatus.<platform>`, and a failure left
    // over from an earlier attempt read as this attempt's answer: on
    // 2026-10-08 the MCP reported "account needs to be reconnected" for a
    // publish that went out a minute later. Before the task, so the publish
    // route's own write cannot land first and be erased.
    await adminDb.collection('posts').doc(postId).update({
      [`platformStatus.${platform}`]: FieldValue.delete(),
      errorMessage: FieldValue.delete(),
    });

    // The funnel's middle step for `publish_post`. This route commits an
    // existing draft with a delivery time of now — a publish, but a scheduled
    // one with a zero delay, since everything goes through Cloud Tasks. It is
    // the MCP twin of scheduling from the web, and neither emitted anything, so
    // a post drafted by an agent and published by it left `post_created` and
    // `post_published` with no middle.
    //
    // Same property set as the other three emitters. `publish_now` is true by
    // construction here: `deliverAt` is `new Date()`.
    await captureServer(postData.ownerId as string, EVENTS.POST_SCHEDULED, {
      post_id: postId,
      workspace_id: params.workspaceId,
      platform,
      publish_now: true,
      campaign_id: (postData.campaignId as string | undefined) ?? null,
      scheduled_for: deliverAt.toISOString(),
    });

    // Schedule immediate publish via Cloud Tasks (single-account: one task).
    const cloudTaskName = await CloudTasksService.schedulePost(
      postId,
      deliverAt,
      platform,
      true, // publishNow
    );

    await adminDb.collection('posts').doc(postId).update({
      cloudTaskName,
      updatedAt: new Date(),
    });

    return NextResponse.json({
      success: true,
      postId,
      platform,
      message: 'Post queued for immediate publishing',
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.publish_post', {
      body: { error: 'Failed to publish post' },
      workspaceId: params.workspaceId,
    });
  }
}
