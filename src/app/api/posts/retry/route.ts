import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { serverErrorResponse } from '@/lib/api-error';
import { PostQuotaExceededError } from '@/lib/posts/commit-post';
import { dailyCapCode, dailyCapMessage, isDailyCapRefusal } from '@/lib/posts/daily-cap';
import { isPostingGuardRefusal, postingGuardMessage } from '@/lib/posts/posting-guards';
import { requeueFailedPost } from '@/lib/posts/retry-post';
import { dispatchRefusal } from '@/lib/posts/dispatch-guards';
import { YOUTUBE_UPLOAD_LIMIT_CODE, youtubeUploadLimitHold, youtubeUploadLimitMessage } from '@/lib/posts/youtube-upload-limit';

const adminDb = getAdminDb();

/**
 * POST /api/posts/retry — the Posts list's Retry button.
 *
 * Same transition as the agent's `publish_post` on a failed post (see `requeueFailedPost`).
 * Before this route the web could only "retry" by opening the composer, so a
 * post that failed on a transient error took an edit-and-save to resend.
 *
 * Body: { postId: string }
 */
export async function POST(request: NextRequest) {
  let userId: string | undefined;
  try {
    const auth = await verifyAuthAndSubscription(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;

    const { postId } = await request.json();
    if (!postId || typeof postId !== 'string') {
      return NextResponse.json({ error: 'postId is required' }, { status: 400 });
    }

    const postDoc = await adminDb.collection('posts').doc(postId).get();
    const postData = postDoc.data();
    // One answer for "missing" and "not yours", so the route cannot be used to
    // probe which post ids exist.
    if (!postDoc.exists || !postData || !(await isWorkspaceMember(userId, postData.workspaceId))) {
      return NextResponse.json({ error: 'Post not found' }, { status: 404 });
    }

    if (postData.status !== 'failed') {
      return NextResponse.json(
        { error: 'Only a post whose publish failed can be retried.', code: 'post_not_failed' },
        { status: 409 },
      );
    }
    if (!postData.platform) {
      return NextResponse.json({ error: 'Post is not bound to an account.' }, { status: 400 });
    }

    // A YouTube channel at its daily upload limit fails the same way for 24
    // hours: refused with the advice and the earliest time to schedule it for.
    const uploadLimit = youtubeUploadLimitHold(postData);
    if (uploadLimit) {
      // error-reporting: log-only — the channel's own limit, a product outcome shown as the toast.
      return NextResponse.json(
        {
          error: youtubeUploadLimitMessage(uploadLimit),
          code: YOUTUBE_UPLOAD_LIMIT_CODE,
          earliestScheduledFor: uploadLimit.earliestAt.toISOString(),
        },
        { status: 409 },
      );
    }

    // A retry of a post the platform will reject again (over the limit, the
    // media wrong) is refused here with what to fix, not queued to fail.
    const guardRefusal = await dispatchRefusal(postId, postData, postData.workspaceId as string);
    if (guardRefusal) {
      // error-reporting: log-only — a platform rule the post breaks, shown as the toast.
      return NextResponse.json({ error: String(guardRefusal.message), code: guardRefusal.error }, { status: 400 });
    }

    try {
      const { scheduledFor, pendingApproval } = await requeueFailedPost(postDoc, postData.workspaceId as string, 'web_retry', 'web');
      // `status: 'pending_approval'`: held for approval (never approved, in a
      // workspace that now requires it), not requeued.
      return NextResponse.json({
        success: true,
        postId,
        scheduledFor: scheduledFor.toISOString(),
        ...(pendingApproval ? { status: 'pending_approval' } : {}),
      });
    } catch (error) {
      if (isDailyCapRefusal(error)) {
        // error-reporting: log-only — the account's daily cap, a product outcome
        return NextResponse.json(
          { error: dailyCapCode(error), message: dailyCapMessage(error), dailyCap: error.cap, postId },
          { status: 429 },
        );
      }
      if (error instanceof PostQuotaExceededError) {
        // error-reporting: log-only — a plan limit refusal, answered with a 429 —
        // a product outcome, not a defect
        // The client words this itself; `quotaRefusalPayload` is phrased for a model.
        return NextResponse.json(
          { error: 'post_quota_exceeded', used: error.quota.used, limit: error.quota.limit, postId },
          { status: 429 },
        );
      }
      if (isPostingGuardRefusal(error)) {
        // error-reporting: log-only — a platform-standing refusal: a product outcome.
        return NextResponse.json(
          { error: error.code, message: postingGuardMessage(error), postId },
          { status: 409 },
        );
      }
      throw error;
    }
  } catch (error) {
    return serverErrorResponse(error, 'api.posts.retry', {
      body: { error: 'Failed to retry post' },
      distinctId: userId,
    });
  }
}
