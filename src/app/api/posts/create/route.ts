import { NextRequest, NextResponse } from 'next/server';
import { dailyCapCode, dailyCapMessage, dailyCapRefusalPayload } from '@/lib/posts/daily-cap';
import { PINTEREST_BOARD_REQUIRED } from '@/lib/posts/pinterest-board-gate';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { serverErrorResponse } from '@/lib/api-error';
import { billingHref } from '@/lib/billing/billing-link';
import { isBeyondWorkspaceHorizon, scheduleTooFarDetails } from '@/lib/posts/schedule-horizon';
import {
  createPosts,
  type CreatePostsResult,
} from '@/lib/posts/create-posts';

/**
 * The composer's door onto `createPosts`.
 *
 * The fan-out rules, the per-target validation and the write loop all live in
 * `src/lib/posts/create-posts.ts` now, because the MCP tools and the public API
 * need them too and none of those should own a copy. What stays here is what is
 * genuinely this surface's: Firebase auth, the three request body shapes this
 * endpoint has accumulated, and the legacy response mapping.
 *
 * That mapping is the reason this file is not thinner. Single-target requests
 * must keep their exact previous contract — same status codes, same error
 * copy, same top-level `postId` — because the compose page reads specific
 * fields out of those bodies (`failedAccounts`, `code: 'post_quota_exceeded'`)
 * and the MCP `create_post` tool dispatches on them. `createPosts` never
 * collapses a total failure into one status code; it reports per target and
 * hands back `emptiedAt` and `diagnostics`, and the collapsing happens below.
 * A new surface gets to choose differently, which is the whole point.
 */

export async function POST(request: NextRequest) {
  try {
    // Verify authentication and subscription
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult; // Return error response
    }
    const authenticatedUserId = authResult.userId;

    const body = await request.json();
    const { userId, workspaceId, content, scheduledFor, status, platformMetadata, publishNow } = body;

    // Targets. `accountIds` is the fan-out shape; `accountId` and a
    // single-element `platforms` array are the single-account shapes the
    // compose page and the MCP `create_post` tool still send.
    const targets: string[] = (() => {
      if (Array.isArray(body.accountIds)) {
        return body.accountIds.filter((id: unknown): id is string => typeof id === 'string' && id.length > 0);
      }
      if (typeof body.accountId === 'string' && body.accountId) return [body.accountId];
      if (Array.isArray(body.platforms) && typeof body.platforms[0] === 'string') return [body.platforms[0]];
      return [];
    })();

    // Per-account copy, keyed by the same ref as `targets`. A target with no
    // entry here uses the shared body — that is the "same post everywhere"
    // case, and the map only carries the accounts the user actually tailored.
    const texts: Record<string, string> =
      body.texts && typeof body.texts === 'object' && !Array.isArray(body.texts) ? body.texts : {};

    // Validate required fields (content can be empty for drafts)
    // NOTE: Both "Post Now" and "Schedule" buttons use status: 'scheduled' (not 'draft')
    // So all validations below apply to both actions equally
    const isDraft = status === 'draft';

    // Quota is enforced inside commitPost at the moment of the write, not here:
    // a pre-flight check cannot see the write it is guarding.
    if (!userId || !workspaceId || !scheduledFor) {
      return NextResponse.json(
        { error: 'Missing required fields', code: 'invalid_body' },
        { status: 400 }
      );
    }

    // Verify the authenticated user matches the userId in the body
    if (authenticatedUserId !== userId) {
      return NextResponse.json(
        { error: 'Unauthorized - User ID mismatch' },
        { status: 403 }
      );
    }

    // The token proves who the caller is, not that the workspace is theirs:
    // without this, any signed-in user could write posts into another workspace, bound to its
    // accounts.
    if (!(await isWorkspaceMember(authenticatedUserId, workspaceId))) {
      return NextResponse.json(
        { error: 'Forbidden - not a member of this workspace' },
        { status: 403 }
      );
    }

    // For non-draft posts, at least one target is required
    if (!isDraft && targets.length === 0) {
      return NextResponse.json(
        { error: 'Platforms are required for scheduled posts', code: 'accounts_required' },
        { status: 400 }
      );
    }

    // For non-draft posts, content is required
    if (!isDraft && !content) {
      return NextResponse.json(
        { error: 'Content is required for scheduled posts', code: 'text_empty' },
        { status: 400 }
      );
    }

    // Parse the scheduledFor date
    const scheduledDate = new Date(scheduledFor);
    if (isNaN(scheduledDate.getTime())) {
      return NextResponse.json(
        { error: 'Invalid scheduledFor date', code: 'invalid_scheduled_for' },
        { status: 400 }
      );
    }

    // For scheduled posts (not publishNow), check if scheduled time is in the future
    // When publishNow is true, we skip this check as the task will execute immediately
    if (!isDraft && !publishNow && scheduledDate <= new Date()) {
      return NextResponse.json(
        { error: 'Scheduled time must be in the future', code: 'scheduled_for_in_past' },
        { status: 400 }
      );
    }

    if (!isDraft && (await isBeyondWorkspaceHorizon(scheduledDate, workspaceId, authenticatedUserId))) {
      const tooFar = scheduleTooFarDetails(new Date(), workspaceId);
      return NextResponse.json(
        {
          error: `On Free, posts can be scheduled up to ${tooFar.maxDays} days ahead. Upgrade to schedule any time.`,
          code: 'scheduled_for_too_far',
          maxDays: tooFar.maxDays,
          latestAt: tooFar.latestAt,
          upgradeHref: billingHref({ plan: 'builder', reason: 'schedule_ahead', workspaceId }),
        },
        { status: 400 }
      );
    }

    // The drafts the composer is sending as fresh posts (it deletes them once
    // this answers).
    const replacesPostIds: string[] | undefined = Array.isArray(body.replacesPostIds)
      ? body.replacesPostIds.filter((id: unknown): id is string => typeof id === 'string' && id.length > 0).slice(0, 50)
      : undefined;
    const result = await createPosts({
      ownerId: authenticatedUserId,
      workspaceId,
      targets,
      content,
      texts,
      scheduledDate,
      isDraft,
      publishNow: !!publishNow,
      status,
      platformMetadata,
      campaignId: typeof body.campaignId === 'string' && body.campaignId ? body.campaignId : undefined,
      createdVia: 'web',
      surface: 'web_create',
      checkSimilar: true,
      // The drafts the composer is sending: they still exist until this
      // answers, and would otherwise read as near-duplicates of themselves.
      similarExcludeIds: replacesPostIds,
      replacesPostIds,
    });

    // Every target failed validation. Answer in the shape the single-account
    // path always used, so existing callers keep parsing it.
    const validationRefusal = refusalForEmptiedStage(result);
    if (validationRefusal) return validationRefusal;

    // Mid-write failures. These only collapse into their old status codes when
    // the request had one target to begin with; with more, the survivors are
    // already queued and the caller reads `posts` to see who missed out.
    if (targets.length === 1) {
      const writeRefusal = refusalForWriteFailure(result, workspaceId);
      if (writeRefusal) return writeRefusal;
    }

    // Several targets and none went out: still 200 with per-target `posts`
    // (callers read those), but say why at the top as well. Without it the
    // composer had nothing to show but "Failed to create post" and filed that
    // as a defect of ours (2026-10-17: X + Threads, both refused).
    const refusals = result.queued.length === 0
      ? Array.from(new Set(result.posts.map((p) => p.error).filter((e): e is string => Boolean(e))))
      : [];
    // The machine reason too, so the composer's `client_flow_failed` can say
    // which refusal it was: one shared reason, else `no_targets_accepted`.
    const reasons = result.queued.length === 0
      ? Array.from(new Set(result.posts.map((p) => p.reason).filter((r): r is NonNullable<typeof r> => Boolean(r))))
      : [];

    return NextResponse.json({
      success: result.queued.length > 0,
      ...(refusals.length > 0 ? { error: refusals.join(' ') } : {}),
      ...(result.queued.length === 0 ? { code: reasons.length === 1 ? reasons[0] : 'no_targets_accepted' } : {}),
      // Kept for the single-account callers that read it directly.
      postId: result.queued[0]?.postId,
      scheduledFor: scheduledDate.toISOString(),
      ...(result.campaignId ? { campaignId: result.campaignId } : {}),
      posts: result.posts,
    });

  } catch (error) {
    return serverErrorResponse(error, 'api.posts.create', {
      body: {
        error: 'Failed to create post',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
    });
  }
}

/**
 * The 400 the route used to return the moment a validation stage left nothing
 * standing.
 *
 * Keyed on `emptiedAt` rather than on which diagnostics are populated, because
 * those are not the same question. Two targets, one failing on media and one on
 * text, leave both arrays non-empty — and the original answered with the text
 * error, because the media stage still had a survivor when it finished.
 */
function refusalForEmptiedStage(result: CreatePostsResult): NextResponse | null {
  const d = result.diagnostics;

  switch (result.emptiedAt) {
    case 'media': {
      if (d.platformsMissingMedia.length > 0) {
        const platformList = d.platformsMissingMedia.join(', ');
        console.error(`❌ Validation failed: Platforms requiring media have no media attached: ${platformList}`);
        return NextResponse.json(
          {
            error: `${platformList} requires an image or video to be attached`,
            code: 'media_required',
            details: `The following platform(s) require media: ${platformList}. Please add media to your post before publishing.`,
          },
          { status: 400 }
        );
      }
      if (d.unsupportedMediaErrors.length > 0) {
        console.error('❌ Validation failed: unsupported media type for target platform(s):', d.unsupportedMediaErrors);
        return NextResponse.json(
          {
            error: d.unsupportedMediaErrors.length === 1 ? d.unsupportedMediaErrors[0] : d.unsupportedMediaErrors.join('; '),
            code: 'unsupported_media',
            details: 'Remove the attachment or unselect the platform(s) that do not support this file type.',
          },
          { status: 400 }
        );
      }
      if (d.overLengthVideoErrors.length > 0) {
        // Distinct messages only: the same clip over the same cap on two
        // accounts is one thing to fix, not two.
        const messages = Array.from(new Set(d.overLengthVideoErrors));
        console.error('❌ Validation failed: video too long for target platform(s):', messages);
        return NextResponse.json(
          { error: messages[0], code: 'video_too_long', details: messages.join(' ') },
          { status: 400 }
        );
      }
      if (d.shortVideoErrors.length > 0) {
        const messages = Array.from(new Set(d.shortVideoErrors));
        console.error('❌ Validation failed: video too short for target platform(s):', messages);
        return NextResponse.json(
          { error: messages[0], code: 'video_too_short', details: messages.join(' ') },
          { status: 400 }
        );
      }
      return NextResponse.json(
        {
          error: 'None of the selected accounts are connected to this workspace',
          code: 'account_unresolved',
          details: 'Reconnect the account, or pick a different one.',
        },
        { status: 400 }
      );
    }

    case 'text': {
      if (d.emptyTextTargets.length > 0 && d.textValidationErrors.length === 0) {
        console.error('❌ Validation failed: Post text is required for all social platforms');
        return NextResponse.json(
          {
            error: 'Post text is required for all social platforms',
            code: 'text_empty',
            details: 'Please enter some text content before publishing.',
          },
          { status: 400 }
        );
      }
      console.error('❌ Text validation failed:', d.textValidationErrors);
      return NextResponse.json(
        {
          error: d.textValidationErrors.length === 1
            ? d.textValidationErrors[0]
            : `Text validation failed for ${d.textValidationErrors.length} platform(s): ${d.textValidationErrors.join('; ')}`,
          code: textRefusalCode(result),
          details: d.textValidationErrors.join('; '),
        },
        { status: 400 }
      );
    }

    case 'token': {
      console.error('❌ Token validation failed:', d.tokenErrors);
      return NextResponse.json(
        {
          error: 'One or more social accounts need to be reconnected',
          code: 'token_invalid',
          details: d.tokenErrors.join('; '),
          tokenErrors: d.tokenErrors,
          failedAccounts: d.failedAccounts, // Include structured account information
        },
        { status: 400 }
      );
    }

    case 'token_refresh': {
      return NextResponse.json(
        {
          error: 'Failed to refresh tokens for some accounts',
          code: 'token_refresh_failed',
          details: `Unable to refresh tokens for ${d.refreshFailedAccounts.length} account(s). Please reconnect these accounts.`,
          failedAccounts: d.refreshFailedAccounts,
        },
        { status: 400 }
      );
    }

    case 'pinterest_board': {
      return NextResponse.json(
        {
          error: d.pinterestBoardErrors[0],
          code: PINTEREST_BOARD_REQUIRED,
          details: 'Pick or create a Pinterest board for this post, then schedule it again.',
        },
        { status: 400 }
      );
    }

    default:
      return null;
  }
}

/** The text stage's reason when every target shares one (`text_too_long`, `too_many_mentions`…), else `invalid_text`. */
function textRefusalCode(result: CreatePostsResult): string {
  const reasons = new Set(result.posts.map((p) => p.reason).filter(Boolean));
  return reasons.size === 1 ? String([...reasons][0]) : 'invalid_text';
}

/** The three ways a single-target request dies after validation passed. */
function refusalForWriteFailure(result: CreatePostsResult, workspaceId: string): NextResponse | null {
  const { quota, dailyCap, notBound, scheduleFailure } = result.diagnostics;

  if (dailyCap) {
    // error-reporting: log-only — the account's daily cap, a product outcome
    return NextResponse.json(
      { ...dailyCapRefusalPayload(dailyCap, workspaceId), error: dailyCapMessage(dailyCap), code: dailyCapCode(dailyCap) },
      { status: 429 }
    );
  }

  if (quota) {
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

  if (notBound) {
    return NextResponse.json(
      { error: 'Cannot schedule: post is not bound to a connected social account.', code: 'account_unresolved' },
      { status: 400 },
    );
  }

  if (scheduleFailure) {
    return NextResponse.json(
      {
        error: 'Post created but failed to schedule task',
        postId: scheduleFailure.postId,
        details: scheduleFailure.message,
      },
      { status: 500 }
    );
  }

  return null;
}
