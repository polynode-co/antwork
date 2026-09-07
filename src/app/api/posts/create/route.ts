import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { reportServerError } from '@/lib/server-error-reporting';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { isMediaRequired, findUnsupportedMediaForPlatform } from '@/lib/platforms/common/media-specs';
import { checkDurationSeconds, maxDurationSecondsFor } from '@/lib/platforms/common/video-duration-check';
import { getMediaDurationsByUrl } from '@/lib/media/media-durations';
import { validateTextForPlatform, type Platform } from '@/lib/platforms/common/text-validations';
import { validateTokensForScheduledDate, ensureTokensValidForScheduledDate } from '@/lib/services/token-validation-service';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { commitPost, PostQuotaExceededError } from '@/lib/posts/commit-post';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { serverErrorResponse } from '@/lib/api-error';

const adminDb = getAdminDb();

const SUPPORTED_PLATFORMS: Platform[] = ['x', 'linkedin', 'facebook', 'threads', 'instagram', 'youtube', 'tiktok', 'pinterest'];

/**
 * Fan-out, at the action layer only.
 *
 * One request can target N social accounts and writes N INDEPENDENT post
 * documents, each with its own flat `accountId` + `platform`, its own Cloud
 * Task and its own `platformStatus`, grouped by a shared `campaignId`. That
 * grouping is the only thing the N posts have in common.
 *
 * This is deliberately NOT the pre-2026-05-20 model, which put `platforms[]`,
 * `platformTexts` and `platformStatus[...].accountResults` inside a single
 * document. Those fields stay deleted. A post is still bound to exactly one
 * account; what changed is that one user action can create several of them.
 *
 * The consequence that shapes the whole route: a target can fail on its own
 * without taking the others down. X refusing a 500-character body must not
 * stop the LinkedIn post, and one expired token must not block the three
 * healthy accounts next to it. So validation rejects TARGETS rather than
 * requests, and the response is a per-target result array.
 *
 * Single-target requests keep their exact previous contract — same status
 * codes, same error bodies, same top-level `postId`. Two rules hold that line:
 * a validation stage that empties the target list answers in the shape it
 * always did, and the failures that happen mid-write (quota, Cloud Tasks) only
 * collapse into their old status codes when the request had one target to
 * begin with. Everything else reports per target and keeps going.
 */

/** Why a target didn't make it. */
type RejectionReason =
  | 'account_unresolved'
  | 'media_required'
  | 'unsupported_media'
  | 'video_too_long'
  | 'text_empty'
  | 'text_too_long'
  | 'token_invalid'
  | 'token_refresh_failed'
  | 'quota_exceeded'
  | 'not_bound'
  | 'schedule_failed';

interface ResolvedTarget {
  /** The value the caller sent: a social_account doc ID, or a bare platform name on the legacy path. */
  ref: string;
  /** Set only when a real social_accounts doc was found in this workspace. */
  accountId: string | null;
  platform: Platform | null;
  /** Display name for error copy: the account's name, else the platform. */
  label: string | null;
}

interface TargetResult {
  ref: string;
  accountId: string | null;
  platform: Platform | null;
  postId?: string;
  status: 'queued' | 'rejected' | 'failed';
  reason?: RejectionReason;
  error?: string;
}

/**
 * Resolve every target in one batched read.
 *
 * This used to be up to three separate `social_accounts.doc(id).get()` calls
 * per target — once for the media rules, once for the character limit, once to
 * write the flat fields. At N targets that was 3N round trips for data that
 * cannot change mid-request.
 */
async function resolveTargets(refs: string[], workspaceId: string): Promise<Map<string, ResolvedTarget>> {
  const resolved = new Map<string, ResolvedTarget>();
  const unique = Array.from(new Set(refs.filter((r): r is string => typeof r === 'string' && r.length > 0)));
  if (unique.length === 0) return resolved;

  let snapshots: Awaited<ReturnType<typeof adminDb.getAll>> = [];
  try {
    snapshots = await adminDb.getAll(...unique.map(ref => adminDb.collection('social_accounts').doc(ref)));
  } catch (err) {
    // error-reporting: log-only — falls back to treating each value as a
    // platform name, exactly as the per-target lookup used to on a throw.
    console.warn('[posts/create] batched account lookup failed:', err);
  }

  const byRef = new Map(snapshots.map(snap => [snap.id, snap]));

  for (const ref of unique) {
    const snap = byRef.get(ref);
    const data = snap?.exists ? snap.data() : undefined;

    if (data?.platform && data.workspaceId === workspaceId) {
      const platform = String(data.platform).toLowerCase() as Platform;
      resolved.set(ref, {
        ref,
        accountId: ref,
        platform: SUPPORTED_PLATFORMS.includes(platform) ? platform : null,
        label: data.accountName || platform,
      });
      continue;
    }

    // Legacy path: the caller sent a bare platform name rather than an account
    // doc ID. Validation still applies; the flat fields just don't get written,
    // which is what the publish worker keys off to refuse the post.
    const asPlatform = ref.toLowerCase() as Platform;
    if (SUPPORTED_PLATFORMS.includes(asPlatform)) {
      resolved.set(ref, { ref, accountId: null, platform: asPlatform, label: asPlatform });
      continue;
    }

    resolved.set(ref, { ref, accountId: null, platform: null, label: null });
  }

  return resolved;
}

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
    const textFor = (ref: string): string => {
      const override = texts[ref];
      return typeof override === 'string' ? override : (content?.text ?? '');
    };

    // Validate required fields (content can be empty for drafts)
    // NOTE: Both "Post Now" and "Schedule" buttons use status: 'scheduled' (not 'draft')
    // So all validations below apply to both actions equally
    const isDraft = status === 'draft';

    // Quota is enforced inside commitPost at the moment of the write, not here:
    // a pre-flight check cannot see the write it is guarding.
    if (!userId || !workspaceId || !scheduledFor) {
      return NextResponse.json(
        { error: 'Missing required fields' },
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

    // For non-draft posts, at least one target is required
    if (!isDraft && targets.length === 0) {
      return NextResponse.json(
        { error: 'Platforms are required for scheduled posts' },
        { status: 400 }
      );
    }

    // For non-draft posts, content is required
    if (!isDraft && !content) {
      return NextResponse.json(
        { error: 'Content is required for scheduled posts' },
        { status: 400 }
      );
    }

    // Parse the scheduledFor date
    const scheduledDate = new Date(scheduledFor);
    if (isNaN(scheduledDate.getTime())) {
      return NextResponse.json(
        { error: 'Invalid scheduledFor date' },
        { status: 400 }
      );
    }

    // For scheduled posts (not publishNow), check if scheduled time is in the future
    // When publishNow is true, we skip this check as the task will execute immediately
    if (!isDraft && !publishNow && scheduledDate <= new Date()) {
      return NextResponse.json(
        { error: 'Scheduled time must be in the future' },
        { status: 400 }
      );
    }

    // Cloud Tasks does not permit creating tasks more than 30 days from today
    // Validate that scheduled date is not more than 30 days in the future
    const maxDate = new Date();
    maxDate.setDate(maxDate.getDate() + 30);
    if (!isDraft && scheduledDate > maxDate) {
      return NextResponse.json(
        {
          error: 'Posts cannot be scheduled more than 30 days in the future',
          details: 'Cloud Tasks limitation: Maximum scheduling window is 30 days'
        },
        { status: 400 }
      );
    }

    const resolved = await resolveTargets(targets, workspaceId);

    // Targets still in the running, in the order the caller sent them.
    let viable: ResolvedTarget[] = targets
      .map(ref => resolved.get(ref))
      .filter((t): t is ResolvedTarget => !!t);

    const rejections = new Map<string, TargetResult>();
    const reject = (target: ResolvedTarget, reason: RejectionReason, error: string) => {
      rejections.set(target.ref, {
        ref: target.ref,
        accountId: target.accountId,
        platform: target.platform,
        status: 'rejected',
        reason,
        error,
      });
      viable = viable.filter(t => t.ref !== target.ref);

      // Recorded at the point of refusal, because nothing downstream can.
      // A rejected target never becomes a post document, so it leaves no trace
      // in Firestore, and the publish worker it never reaches emits nothing
      // either. Without this, "the post only went to one of my two accounts"
      // is unanswerable after the fact — which is exactly what happened on
      // 2026-09-07.
      //
      // Deliberately not awaited: a target was already refused for a reason the
      // caller is about to be told, and blocking that response on an analytics
      // round trip would make the refusal slower than the success.
      void captureServer(userId, EVENTS.POST_TARGET_REJECTED, {
        workspace_id: workspaceId,
        platform: target.platform,
        // No account id and no message: the reason is the countable thing, and
        // an error string carries user copy into a property breakdown.
        reason,
        target_count: targets.length,
        created_via: 'web',
      });
    };

    // CRITICAL: Validate media and text requirements BEFORE creating anything in
    // Firestore. A target that fails here is dropped from the batch and never
    // written; when every target fails, the stage that emptied the list answers
    // with the response shape it always did.
    if (!isDraft && viable.length > 0) {
      const mediaUrls = content?.mediaUrls || [];
      const hasMedia = mediaUrls.length > 0;

      console.log('Validating media requirements:', {
        targetCount: viable.length,
        targets: viable.map(t => t.ref),
        mediaUrlsCount: mediaUrls.length,
        hasMedia,
      });

      // Video lengths, for the platform duration caps. Read once for the whole
      // request and only when a target platform actually has a cap we enforce
      // and there is media to measure — LinkedIn's 30-minute ceiling is not
      // worth a Firestore query.
      let mediaDurations: Map<string, number> | null = null;
      const durationsFor = async (): Promise<Map<string, number>> => {
        if (!mediaDurations) {
          mediaDurations = await getMediaDurationsByUrl(workspaceId, mediaUrls);
        }
        return mediaDurations;
      };

      const platformsMissingMedia: string[] = [];
      const unsupportedMediaErrors: string[] = [];
      const overLengthVideoErrors: string[] = [];

      for (const target of [...viable]) {
        const { platform, label, ref } = target;

        // Couldn't determine the platform — an account ID that doesn't exist,
        // or belongs to another workspace. Previously this was silently skipped
        // and left for the publish endpoint to reject hours later, from a Cloud
        // Task, with nobody watching.
        if (!platform) {
          console.log(`Rejecting unresolved target: ${ref}`);
          reject(target, 'account_unresolved', 'This account is not connected to this workspace');
          continue;
        }

        const displayName = label || platform;
        const requiresMedia = isMediaRequired(platform);
        console.log(`Platform ${platform} (${displayName}): requiresMedia=${requiresMedia}, hasMedia=${hasMedia}`);

        if (requiresMedia && !hasMedia) {
          platformsMissingMedia.push(displayName);
          reject(target, 'media_required', `${displayName} requires an image or video to be attached`);
          continue;
        }

        // Reject attached media whose type the platform doesn't accept at all
        // (e.g. a PDF attached to an X post). X silently drops the upload otherwise.
        if (hasMedia) {
          const unsupported = findUnsupportedMediaForPlatform(platform, mediaUrls);
          if (unsupported.length > 0) {
            const types = Array.from(new Set(unsupported.map(u => u.mediaType))).join(', ');
            const message = `${displayName} does not support ${types} files`;
            unsupportedMediaErrors.push(message);
            reject(target, 'unsupported_media', message);
            continue;
          }
        }

        // Reject a video the platform will refuse for its length. Until now
        // this was measured inside the publisher, which meant the post was
        // written, scheduled, dispatched and downloaded before anyone learned
        // it could never publish — and by then the user had left.
        //
        // Only ever refuses on a duration we recorded at upload. An unknown
        // length falls through to the publisher's own check, exactly as before.
        if (hasMedia && maxDurationSecondsFor(platform)) {
          const durations = await durationsFor();
          let tooLong: string | null = null;
          for (const url of mediaUrls) {
            // Deliberately the platform's display name rather than the
            // account's: "YouTube Shorts accepts up to 3:00" names the rule,
            // and with two accounts on different platforms it is the only way
            // to tell which one refused.
            const problem = checkDurationSeconds(platform, durations.get(url));
            if (problem) { tooLong = problem; break; }
          }
          if (tooLong) {
            overLengthVideoErrors.push(tooLong);
            reject(target, 'video_too_long', tooLong);
            continue;
          }
        }
      }

      if (viable.length === 0) {
        // Every target failed on media. Answer in the shape the single-account
        // path always used, so existing callers keep parsing it.
        if (platformsMissingMedia.length > 0) {
          const platformList = platformsMissingMedia.join(', ');
          console.error(`❌ Validation failed: Platforms requiring media have no media attached: ${platformList}`);
          return NextResponse.json(
            {
              error: `${platformList} requires an image or video to be attached`,
              details: `The following platform(s) require media: ${platformList}. Please add media to your post before publishing.`,
            },
            { status: 400 }
          );
        }
        if (unsupportedMediaErrors.length > 0) {
          console.error('❌ Validation failed: unsupported media type for target platform(s):', unsupportedMediaErrors);
          return NextResponse.json(
            {
              error: unsupportedMediaErrors.length === 1 ? unsupportedMediaErrors[0] : unsupportedMediaErrors.join('; '),
              details: 'Remove the attachment or unselect the platform(s) that do not support this file type.',
            },
            { status: 400 }
          );
        }
        if (overLengthVideoErrors.length > 0) {
          // Distinct messages only: the same clip over the same cap on two
          // accounts is one thing to fix, not two.
          const messages = Array.from(new Set(overLengthVideoErrors));
          console.error('❌ Validation failed: video too long for target platform(s):', messages);
          return NextResponse.json(
            { error: messages[0], details: messages.join(' ') },
            { status: 400 }
          );
        }
        return NextResponse.json(
          {
            error: 'None of the selected accounts are connected to this workspace',
            details: 'Reconnect the account, or pick a different one.',
          },
          { status: 400 }
        );
      }

      console.log('✓ Media requirements validation passed');

      // Text, per target. With per-account copy this is genuinely a per-target
      // check: a body forked down to 250 characters passes on X while the
      // shared 1,500-character version passes on LinkedIn.
      const textValidationErrors: string[] = [];
      const emptyTextTargets: string[] = [];

      for (const target of [...viable]) {
        const platform = target.platform!;
        const displayName = target.label || platform;
        const postText = textFor(target.ref).trim();

        if (!postText) {
          emptyTextTargets.push(displayName);
          reject(target, 'text_empty', 'Post text is required for all social platforms');
          continue;
        }

        const validation = validateTextForPlatform(platform, postText);
        if (!validation.valid) {
          const message = `${displayName}: ${validation.error || `Text exceeds ${platform} character limit`}`;
          textValidationErrors.push(message);
          reject(target, 'text_too_long', message);
        }
      }

      if (viable.length === 0) {
        if (emptyTextTargets.length > 0 && textValidationErrors.length === 0) {
          console.error('❌ Validation failed: Post text is required for all social platforms');
          return NextResponse.json(
            {
              error: 'Post text is required for all social platforms',
              details: 'Please enter some text content before publishing.',
            },
            { status: 400 }
          );
        }
        console.error('❌ Text validation failed:', textValidationErrors);
        return NextResponse.json(
          {
            error: textValidationErrors.length === 1
              ? textValidationErrors[0]
              : `Text validation failed for ${textValidationErrors.length} platform(s): ${textValidationErrors.join('; ')}`,
            details: textValidationErrors.join('; '),
          },
          { status: 400 }
        );
      }

      console.log('✓ Text validation passed for all targets');

      // Token health, per target. This used to 400 the whole request if any one
      // account was dead, which for a fan-out means a single stale LinkedIn
      // connection silently cancels the X and Threads posts next to it.
      const accountIds = viable.map(t => t.accountId).filter((id): id is string => !!id);

      if (accountIds.length > 0) {
        console.log(`Validating tokens for ${accountIds.length} account(s) before scheduling post...`);

        const tokenValidation = await validateTokensForScheduledDate(accountIds, scheduledDate);
        const failedAccounts = tokenValidation.results
          .filter(r => !r.isValid)
          .map(r => ({
            accountId: r.accountId,
            accountName: r.accountName,
            platform: r.platform,
            error: r.error || 'Token is invalid',
          }));

        for (const failure of failedAccounts) {
          const target = viable.find(t => t.accountId === failure.accountId);
          if (target) reject(target, 'token_invalid', failure.error);
        }

        if (viable.length === 0) {
          console.error('❌ Token validation failed:', tokenValidation.errors);
          return NextResponse.json(
            {
              error: 'One or more social accounts need to be reconnected',
              details: tokenValidation.errors.join('; '),
              tokenErrors: tokenValidation.errors,
              failedAccounts, // Include structured account information
            },
            { status: 400 }
          );
        }

        // Warnings mean the token is refreshable. Only refresh what's still in
        // the batch — an account already rejected above is nobody's problem.
        const survivingIds = viable.map(t => t.accountId).filter((id): id is string => !!id);
        if (tokenValidation.warnings.length > 0 && survivingIds.length > 0) {
          console.log(`Token warnings detected, attempting auto-refresh:`, tokenValidation.warnings);

          const refreshResult = await ensureTokensValidForScheduledDate(survivingIds, scheduledDate);

          if (refreshResult.failed > 0) {
            const refreshFailed = refreshResult.results.filter(r => !r.success).map(r => r.accountId);
            console.error(`❌ Failed to refresh ${refreshResult.failed} token(s):`, refreshFailed);

            for (const accountId of refreshFailed) {
              const target = viable.find(t => t.accountId === accountId);
              if (target) reject(target, 'token_refresh_failed', 'Unable to refresh this account. Please reconnect it.');
            }

            if (viable.length === 0) {
              return NextResponse.json(
                {
                  error: 'Failed to refresh tokens for some accounts',
                  details: `Unable to refresh tokens for ${refreshResult.failed} account(s). Please reconnect these accounts.`,
                  failedAccounts: refreshFailed,
                },
                { status: 400 }
              );
            }
          }

          if (refreshResult.refreshed > 0) {
            console.log(`✓ Successfully refreshed ${refreshResult.refreshed} token(s) before scheduling`);
          }
        } else if (tokenValidation.warnings.length === 0) {
          console.log('✓ All tokens are valid for scheduled date');
        }
      }
    }

    // Group the fan-out. A single-target request gets no campaign — there is
    // nothing to group it with, and writing one would put a meaningless
    // utm_campaign on every link the post carries.
    const campaignId: string | undefined =
      typeof body.campaignId === 'string' && body.campaignId
        ? body.campaignId
        : (viable.length > 1 ? randomUUID() : undefined);

    const results = new Map<string, TargetResult>(rejections);

    // The write loop is deliberately sequential. On a capped plan every
    // `commitPost` transaction shares one read set — the same owner and cycle
    // range — so running them concurrently makes Firestore contend and retry
    // them serially anyway, with a real chance of exhausting the retries.
    //
    // A failure on one target records that target and CONTINUES. Returning
    // early here would strand the remaining targets as uncreated while the
    // ones already committed are live and about to publish.
    for (const target of viable) {
      const now = admin.firestore.Timestamp.now();
      const targetText = textFor(target.ref);

      // Built fresh per target. This was one shared mutable object that got
      // `accountId` / `platform` / `campaignId` assigned onto it, which in a
      // loop would leak the first target's binding into every later post.
      const postData: Record<string, unknown> = {
        workspaceId,
        ownerId: userId,
        content: { ...(content || {}), text: targetText },
        scheduledFor: admin.firestore.Timestamp.fromDate(scheduledDate),
        status: status || 'scheduled',
        createdAt: now,
        updatedAt: now,
        createdBy: userId,
        updatedBy: userId,
        // Provenance, for the publish worker. It runs hours later from a Cloud
        // Task with only the doc to go on, so it cannot otherwise say whether a
        // published post was drafted in the composer or by the user's LLM — the
        // question the MCP-first thesis rests on. `publishNow` is a request flag
        // that isn't persisted anywhere else, so "post now" and "schedule" are
        // indistinguishable after the fact without this.
        createdVia: 'web',
        publishTrigger: publishNow ? 'now' : 'scheduled',
      };

      if (platformMetadata && typeof platformMetadata === 'object') {
        // Keyed by account ID, so give each post only its own entry rather than
        // every sibling's. Anything not account-keyed is passed through whole.
        const own = (platformMetadata as Record<string, unknown>)[target.ref];
        postData.platformMetadata = own !== undefined ? { [target.ref]: own } : platformMetadata;
      }

      if (target.accountId && target.platform) {
        postData.accountId = target.accountId;
        postData.platform = target.platform;
      }

      if (campaignId) {
        postData.campaignId = campaignId;
      }

      let postId: string;
      if (isDraft) {
        // Drafts are free and never touch the quota, so they keep the plain write.
        postId = (await adminDb.collection('posts').add(postData)).id;
        results.set(target.ref, {
          ref: target.ref,
          accountId: target.accountId,
          platform: target.platform,
          postId,
          status: 'queued',
        });
        continue;
      }

      try {
        const committed = await commitPost({
          ownerId: authenticatedUserId,
          workspaceId,
          toStatus: 'scheduled',
          deliverAt: scheduledDate,
          surface: 'web_create',
          fields: postData,
        });
        postId = committed.postId;
      } catch (error) {
        if (error instanceof PostQuotaExceededError) {
          // error-reporting: log-only — a plan limit refusal, answered with a 429 —
          // a product outcome, not a defect
          results.set(target.ref, {
            ref: target.ref,
            accountId: target.accountId,
            platform: target.platform,
            status: 'rejected',
            reason: 'quota_exceeded',
            // Compose renders this straight into a toast, so it stays a human
            // sentence. The machine code lives in `reason`.
            error: `You've used all ${error.quota.limit} posts on the ${error.quota.plan} plan for this cycle. Upgrade, or delete a scheduled post to free a slot.`,
          });
          if (targets.length === 1) {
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
          continue;
        }
        throw error;
      }

      const postRef = adminDb.collection('posts').doc(postId);

      // Single-account posts derive the platform from the bound account; we
      // wrote it above. Without one there is nothing to dispatch to.
      const platform = (postData.platform as string | undefined) ?? '';
      if (!platform) {
        results.set(target.ref, {
          ref: target.ref,
          accountId: target.accountId,
          platform: target.platform,
          postId,
          status: 'failed',
          reason: 'not_bound',
          error: 'Cannot schedule: post is not bound to a connected social account.',
        });
        if (targets.length === 1) {
          return NextResponse.json(
            { error: 'Cannot schedule: post is not bound to a connected social account.' },
            { status: 400 },
          );
        }
        continue;
      }

      try {
        const cloudTaskName = await CloudTasksService.schedulePost(postId, scheduledDate, platform, !!publishNow);
        await postRef.update({
          cloudTaskName,
          updatedAt: admin.firestore.Timestamp.now(),
          updatedBy: userId,
        });
      } catch (taskError) {
        // Reported. Cloud Tasks is ours — queue name, IAM, the OIDC audience —
        // and when enqueueing fails the post is marked failed and simply never
        // publishes at the time the user chose. Nothing else surfaces that.
        await reportServerError(taskError, 'api.posts.create_cloud_task', {
          distinctId: authenticatedUserId,
        });

        // Update post status to indicate task creation failed
        await postRef.update({
          status: 'failed',
          errorMessage: 'Failed to schedule task',
          updatedAt: admin.firestore.Timestamp.now(),
          updatedBy: userId,
        });

        // "We accepted your post and then lost it." The post exists, is
        // permanently dead, and the user was told it was scheduled. This is the
        // highest-signal churn event in the product and it emitted nothing.
        await captureServer(userId, EVENTS.POST_PUBLISH_FAILED, {
          post_id: postId,
          workspace_id: workspaceId,
          platform: postData.platform ?? null,
          reason: 'scheduling_failed',
          retryable: false,
          created_via: 'web',
        });

        results.set(target.ref, {
          ref: target.ref,
          accountId: target.accountId,
          platform: target.platform,
          postId,
          status: 'failed',
          reason: 'schedule_failed',
          error: taskError instanceof Error ? taskError.message : 'Unknown error',
        });

        if (targets.length === 1) {
          return NextResponse.json(
            {
              error: 'Post created but failed to schedule task',
              postId,
              details: taskError instanceof Error ? taskError.message : 'Unknown error',
            },
            { status: 500 }
          );
        }
        continue;
      }

      // The funnel's middle step. Emitted here rather than in the browser
      // because this route is the single choke point both surfaces pass
      // through — the compose page and the MCP `create_post` tool, which
      // delegates here via `nextjs_client`. A browser-side event would miss
      // every post an AI client scheduled.
      await captureServer(userId, EVENTS.POST_SCHEDULED, {
        post_id: postId,
        workspace_id: workspaceId,
        platform: postData.platform ?? null,
        // `publishNow` still goes through Cloud Tasks, so it is a scheduled
        // post with a zero delay rather than a separate path.
        publish_now: !!publishNow,
        campaign_id: campaignId ?? null,
        scheduled_for: scheduledDate.toISOString(),
      });

      results.set(target.ref, {
        ref: target.ref,
        accountId: target.accountId,
        platform: target.platform,
        postId,
        status: 'queued',
      });
    }

    // Caller order, so the client can line results up against the accounts it
    // sent without matching on IDs.
    const posts = targets.map(ref => results.get(ref)).filter((r): r is TargetResult => !!r);
    const queued = posts.filter(p => p.status === 'queued');

    return NextResponse.json({
      success: queued.length > 0,
      // Kept for the single-account callers that read it directly.
      postId: queued[0]?.postId,
      scheduledFor: scheduledDate.toISOString(),
      ...(campaignId ? { campaignId } : {}),
      posts,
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
