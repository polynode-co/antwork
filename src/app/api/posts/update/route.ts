import { NextRequest, NextResponse } from 'next/server';
import { pinterestBoardBlocker, PINTEREST_BOARD_REQUIRED } from '@/lib/posts/pinterest-board-gate';
import { reportServerError } from '@/lib/server-error-reporting';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp, FieldValue } from 'firebase-admin/firestore';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import {
  isMediaRequired,
  findUnsupportedMediaForPlatform,
  findMediaMixProblemForUrls,
  mediaMixMessage,
} from '@/lib/platforms/common/media-specs';
import { validateTextForPlatform, type Platform } from '@/lib/platforms/common/text-validations';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { serverErrorResponse } from '@/lib/api-error';
import { commitPost, PostQuotaExceededError } from '@/lib/posts/commit-post';
import { dailyCapCode, dailyCapMessage, isDailyCapRefusal } from '@/lib/posts/daily-cap';
import { isPostingGuardRefusal, postingGuardMessage } from '@/lib/posts/posting-guards';
import { isBeyondScheduleHorizon, MAX_SCHEDULE_DAYS } from '@/lib/posts/create-posts';

const adminDb = getAdminDb();

export async function PUT(request: NextRequest) {
  // Hoisted above the try so the catch can attribute the failure to a
  // person. An `$exception` with no distinctId cannot be joined to the
  // user, their plan, or the session replay that produced it.
  let authenticatedUserId: string | undefined;
  try {
    // Verify authentication and subscription
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult; // Return error response
    }
    authenticatedUserId = authResult.userId;

    const body = await request.json();
    const { postId, content, scheduledFor, userId, platformMetadata, status, campaignId } = body;
    // The compose UI still tracks targets in an array-shaped state; accept
    // either an explicit `accountId` or a single-element `platforms` array.
    let platforms: string[] | undefined;
    if (typeof body.accountId === 'string' && body.accountId) {
      platforms = [body.accountId];
    } else if (Array.isArray(body.platforms)) {
      platforms = body.platforms.filter((x: unknown): x is string => typeof x === 'string');
    }

    if (!postId) {
      return NextResponse.json(
        { error: 'Post ID is required' },
        { status: 400 }
      );
    }

    // If userId is provided in body, verify it matches authenticated user
    if (userId && authenticatedUserId !== userId) {
      return NextResponse.json(
        { error: 'Unauthorized - User ID mismatch' },
        { status: 403 }
      );
    }

    // Get the existing post
    const postRef = adminDb.collection('posts').doc(postId);
    const postDoc = await postRef.get();

    if (!postDoc.exists) {
      return NextResponse.json(
        { error: 'Post not found' },
        { status: 404 }
      );
    }

    const postData = postDoc.data();

    // Authorization: the caller must belong to the post's workspace. Without
    // this, any authenticated user could edit/retarget/reschedule any post.
    if (!(await isWorkspaceMember(authenticatedUserId, postData?.workspaceId))) {
      return NextResponse.json(
        { error: 'Forbidden - not a member of this post\'s workspace' },
        { status: 403 }
      );
    }

    // Prevent editing of published posts
    const postStatus = postData?.status;
    if (postStatus === 'published') {
      return NextResponse.json(
        { error: 'Cannot edit posts that have been published' },
        { status: 403 }
      );
    }
    
    // Failed posts CAN be edited (to fix and retry)
    // Draft and scheduled posts can be edited, but check if any platform has been published
    if (postStatus === 'draft' || postStatus === 'scheduled' || postStatus === 'failed') {
      // Check if any platform has been published
      const platformStatus = postData?.platformStatus;
      if (platformStatus) {
        const platformStatuses = Object.values(platformStatus);
        const hasPublished = platformStatuses.some((status: unknown) => {
          if (status === 'success') return true;
          if (typeof status === 'object' && status !== null && 'status' in status) {
            return status.status === 'success';
          }
          return false;
        });
        
        // If any platform published, cannot edit/delete
        if (hasPublished) {
          return NextResponse.json(
            { error: 'Cannot edit posts that have been published' },
            { status: 403 }
          );
        }
      }
    } else {
      // Only allow updating draft, scheduled, or failed posts
      return NextResponse.json(
        { error: 'Can only update draft, scheduled, or failed posts' },
        { status: 400 }
      );
    }

    // Prepare update data
    const updateData: Record<string, unknown> = {
      updatedAt: Timestamp.now(),
      updatedBy: userId,
    };

    if (content !== undefined) {
      updateData.content = content;
    }

    // Single-account rebind: the compose UI sends one entry in `platforms[]`
    // (the picked social_account doc ID). We resolve it to flat
    // `accountId`/`platform` and don't keep the array.
    if (platforms !== undefined) {
      if (Array.isArray(platforms) && platforms.length === 1 && typeof platforms[0] === 'string') {
        const onlyEntry = platforms[0];
        try {
          const accountSnap = await adminDb.collection('social_accounts').doc(onlyEntry).get();
          if (accountSnap.exists) {
            const accountData = accountSnap.data();
            if (accountData?.workspaceId === postData?.workspaceId && accountData?.platform) {
              updateData.accountId = onlyEntry;
              updateData.platform = accountData.platform;
            }
          }
        } catch (err) {
          // error-reporting: log-only — falls back to treating the value as a
          // platform name
          console.warn('[posts/update] flat-account lookup failed:', err);
        }
      }
    }

    if (campaignId !== undefined) {
      if (campaignId === null || campaignId === '') {
        updateData.campaignId = FieldValue.delete();
      } else if (typeof campaignId === 'string') {
        updateData.campaignId = campaignId;
      }
    }

    // Single-account validation. Resolve the bound account: prefer the
    // incoming `platforms[0]` (compose UI's picker output), fall back to the
    // post's persisted `accountId`. Run media + text checks for that one
    // target.
    const isUpdatingContent = content !== undefined;
    const isUpdatingPlatforms = platforms !== undefined;
    const contentToValidate = content !== undefined ? content : postData?.content;
    const validationWarnings: string[] = [];

    let targetAccountId: string | null = null;
    if (Array.isArray(platforms) && typeof platforms[0] === 'string') {
      targetAccountId = platforms[0];
    } else if (typeof postData?.accountId === 'string') {
      targetAccountId = postData.accountId;
    }

    if ((isUpdatingContent || isUpdatingPlatforms) && targetAccountId) {
      const mediaUrls = contentToValidate?.mediaUrls || [];
      const hasMedia = mediaUrls.length > 0;

      let platformName: Platform | null = null;
      let accountName: string | null = null;
      try {
        const accountSnap = await adminDb.collection('social_accounts').doc(targetAccountId).get();
        if (accountSnap.exists) {
          const accountData = accountSnap.data();
          if (accountData?.platform) {
            platformName = (accountData.platform as string).toLowerCase() as Platform;
            accountName = accountData.accountName || platformName;
          }
        }
      } catch {
        // error-reporting: log-only — validation is skipped rather than failed
        // when the platform cannot be resolved
        // ignore — leaves platformName null and skips validation
      }

      if (platformName) {
        if (isMediaRequired(platformName) && !hasMedia) {
          validationWarnings.push(`${accountName || platformName} requires an image or video to be attached`);
        }
        if (hasMedia) {
          const unsupported = findUnsupportedMediaForPlatform(platformName, mediaUrls);
          if (unsupported.length > 0) {
            const types = Array.from(new Set(unsupported.map(u => u.mediaType))).join(', ');
            validationWarnings.push(`${accountName || platformName} does not support ${types} files`);
          }
          const mix = findMediaMixProblemForUrls(platformName, mediaUrls);
          if (mix) validationWarnings.push(mediaMixMessage(platformName, mix));
        }

        const postText = contentToValidate?.text?.trim() || '';
        const validation = validateTextForPlatform(platformName, postText);
        if (!validation.valid) {
          const displayName = accountName || platformName.charAt(0).toUpperCase() + platformName.slice(1);
          validationWarnings.push(`${displayName}: ${validation.error || `Text exceeds ${platformName} character limit`}`);
        }
      }
    }

    // Update the post in Firestore - posts are saved regardless of validation warnings
    if (platformMetadata !== undefined) {
      updateData.platformMetadata = platformMetadata;
    }

    if (status !== undefined) {
      updateData.status = status;
    }
    
    // Store validation warnings in the post document for reference
    if (validationWarnings.length > 0) {
      updateData.validationWarnings = validationWarnings;
    } else {
      // Clear validation warnings if there are none
      updateData.validationWarnings = FieldValue.delete();
    }

    // A Pinterest post with no board cannot publish, and this route is a way
    // into `scheduled` that never passes the composer's validation bar — the
    // Posts list schedules through it (2026-09-25: an MCP draft scheduled from
    // /posts failed three times a minute later). Refuse before anything is
    // written or queued. Other warnings above stay advisory; this one is the
    // only one the publisher can never recover from on its own.
    const committing =
      status === 'scheduled' ||
      status === 'published' ||
      (status === undefined && scheduledFor !== undefined && postData?.status === 'scheduled');
    const boundPlatform = (((updateData.platform ?? postData?.platform) as string | undefined) ?? '').toLowerCase();
    if (committing && boundPlatform === 'pinterest' && targetAccountId) {
      const effectiveMetadata = platformMetadata !== undefined ? platformMetadata : postData?.platformMetadata;
      const boardBlocker = await pinterestBoardBlocker(targetAccountId, effectiveMetadata);
      if (boardBlocker) {
        return NextResponse.json(
          { error: boardBlocker, code: PINTEREST_BOARD_REQUIRED },
          { status: 400 },
        );
      }
    }

    // Handle schedule time update
    let newCloudTaskName: string | undefined;
    const existingTaskName = (postData?.cloudTaskName as string | undefined) ?? null;
    const willBeScheduled = status === 'scheduled' || (status === undefined && postData?.status === 'scheduled');
    // When set, the post needs a Cloud Task for this time. A post must never
    // read `scheduled` without one: it shows in every list and never publishes.
    let taskDate: Date | null = null;
    if (scheduledFor !== undefined) {
      const newScheduledDate = new Date(scheduledFor);
      
      if (isNaN(newScheduledDate.getTime())) {
        return NextResponse.json(
          { error: 'Invalid scheduledFor date' },
          { status: 400 }
        );
      }

      if (newScheduledDate <= new Date()) {
        return NextResponse.json(
          { error: 'Scheduled time must be in the future' },
          { status: 400 }
        );
      }

      if (isBeyondScheduleHorizon(newScheduledDate)) {
        return scheduleTooFar();
      }

      updateData.scheduledFor = Timestamp.fromDate(newScheduledDate);

      // Update the Cloud Task if post is scheduled (or becoming scheduled).
      // For draft posts, don't create/update a Cloud Task yet.
      if (willBeScheduled) taskDate = newScheduledDate;
    } else if (status === 'scheduled' && !(postData?.status === 'scheduled' && existingTaskName)) {
      // Scheduling at the time already stored on the post: the Posts list
      // "Schedule" action and any client that only flips the status. This
      // branch used to be missing, so the post was marked scheduled with no
      // task at all, read "scheduled" everywhere, and never published.
      const storedDate = (postData?.scheduledFor as Timestamp | undefined)?.toDate?.() ?? null;
      if (!storedDate || isNaN(storedDate.getTime()) || storedDate <= new Date()) {
        return NextResponse.json(
          {
            error: 'Pick a future date and time to schedule this post.',
            code: 'scheduled_for_required',
          },
          { status: 400 }
        );
      }
      if (isBeyondScheduleHorizon(storedDate)) {
        return scheduleTooFar();
      }
      taskDate = storedDate;
    }

    if (taskDate) {
      let platformToUse = (updateData.platform as string | undefined) ?? (postData?.platform as string | undefined) ?? '';
      // A draft bound to an account but saved without its platform: the
      // composer's direct draft save dropped it
      // Read it off the account and write it
      // back, so the post heals instead of refusing a schedule its list row
      // says should work.
      if (!platformToUse && typeof postData?.accountId === 'string') {
        try {
          const accountSnap = await adminDb.collection('social_accounts').doc(postData.accountId).get();
          const accountData = accountSnap.exists ? accountSnap.data() : undefined;
          if (accountData?.workspaceId === postData.workspaceId && typeof accountData?.platform === 'string') {
            platformToUse = accountData.platform;
            updateData.platform = platformToUse;
          }
        } catch (err) {
          // error-reporting: log-only — falls through to the refusal below,
          // which tells the user to pick the account again
          console.warn('[posts/update] platform backfill lookup failed:', err);
        }
      }
      if (!platformToUse) {
        return NextResponse.json(
          { error: 'Cannot reschedule: post is not bound to a connected social account.' },
          { status: 400 },
        );
      }
      try {
        newCloudTaskName = await CloudTasksService.updateScheduledPost(
          existingTaskName,
          postId,
          taskDate,
          platformToUse,
        );
        updateData.cloudTaskName = newCloudTaskName;
      } catch (taskError) {
      // Reported. Cloud Tasks is ours — queue name, IAM, the OIDC audience —
      // and when enqueueing fails the post is marked failed and simply never
      // publishes at the time the user chose. Nothing else surfaces that.
        await reportServerError(taskError, 'api.posts.update_cloud_task');
        await postRef.update({
          status: 'failed',
          errorMessage: 'Failed to update task schedule',
          updatedAt: Timestamp.now(),
          updatedBy: userId,
        });
        // Same class as posts/create: the post is now dead and the user
        // believes it is scheduled.
        await captureServer(userId, EVENTS.POST_PUBLISH_FAILED, {
          post_id: postId,
          reason: 'reschedule_failed',
          retryable: false,
        });

        return NextResponse.json(
          {
            error: 'Failed to update task schedule',
            details: taskError instanceof Error ? taskError.message : 'Unknown error',
          },
          { status: 500 },
        );
      }
    }

    // Update the post. A transition into `scheduled` is a commitment and goes
    // through the quota choke point; everything else is a plain write. Without
    // this branch, saving a draft and then flipping it to scheduled here was a
    // complete bypass of the limit.
    const becomesCommitted =
      updateData.status === 'scheduled' || updateData.status === 'published';

    if (becomesCommitted) {
      const deliverAt =
        (updateData.scheduledFor as Timestamp | undefined)?.toDate?.() ??
        (postData?.scheduledFor as Timestamp | undefined)?.toDate?.() ??
        new Date();

      try {
        await commitPost({
          postId,
          ownerId: authenticatedUserId,
          workspaceId: postData?.workspaceId as string,
          toStatus: updateData.status as 'scheduled' | 'published',
          deliverAt,
          surface: 'web_update',
          fields: updateData,
        });
      } catch (error) {
        if (isDailyCapRefusal(error)) {
          // error-reporting: log-only — the account's daily cap, a product outcome
          return NextResponse.json(
            { error: dailyCapMessage(error), code: dailyCapCode(error), dailyCap: error.cap },
            { status: 429 }
          );
        }
        if (error instanceof PostQuotaExceededError) {
          // error-reporting: log-only — a plan limit refusal, answered with a 429 —
          // a product outcome, not a defect
          return NextResponse.json(
            {
              error: `You've used all ${error.quota.limit} posts on the ${error.quota.plan} plan for this cycle. Upgrade, or delete a scheduled post to free a slot.`,
              code: 'post_quota_exceeded',
              used: error.quota.used,
              limit: error.quota.limit,
              cycleEnd: error.quota.cycle.end.toISOString(),
            },
            { status: 429 }
          );
        }
        if (isPostingGuardRefusal(error)) {
          // error-reporting: log-only — a platform-standing refusal: a product
          // outcome. `error` stays a sentence: compose shows it as the toast.
          return NextResponse.json(
            {
              error: postingGuardMessage(error),
              code: error.code,
              ...(error.nextAvailableAt ? { nextAvailableAt: error.nextAvailableAt.toISOString() } : {}),
            },
            { status: 409 }
          );
        }
        throw error;
      }

      // The funnel's middle step, for the path that had neither emitter.
      //
      // `posts/create` emits when a post is created already scheduled, and
      // `internal/schedule-post` when the agent schedules one. Neither covers
      // the commonest shape there is: a draft that already exists — from
      // `create_post`, or saved in compose — being scheduled or published from
      // the web. Observed on a real user on 2026-08-31, whose journey read
      // `post_created` -> `post_published` with nothing in between, which is
      // the exact hole the other two emitters were added to close.
      //
      // Same property set as those two so the three aggregate cleanly.
      await captureServer(authenticatedUserId, EVENTS.POST_SCHEDULED, {
        post_id: postId,
        workspace_id: (postData?.workspaceId as string | undefined) ?? null,
        platform: (postData?.platform as string | undefined) ?? null,
        publish_now: updateData.status === 'published',
        campaign_id: (postData?.campaignId as string | undefined) ?? null,
        scheduled_for: deliverAt.toISOString(),
      });
    } else {
      await postRef.update(updateData);
    }

    return NextResponse.json({
      success: true,
      postId,
      cloudTaskName: newCloudTaskName,
      warnings: validationWarnings.length > 0 ? validationWarnings : undefined,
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

function scheduleTooFar() {
  // Cloud Tasks refuses a scheduleTime more than 720h out.
  return NextResponse.json(
    {
      error: `Posts cannot be scheduled more than ${MAX_SCHEDULE_DAYS} days in the future`,
      code: 'schedule_too_far',
      maxDays: MAX_SCHEDULE_DAYS,
    },
    { status: 400 }
  );
}
