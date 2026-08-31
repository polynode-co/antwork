import { NextRequest, NextResponse } from 'next/server';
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

export async function POST(request: NextRequest) {
  try {
    // Verify authentication and subscription
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult; // Return error response
    }
    const authenticatedUserId = authResult.userId;

    const body = await request.json();
    const { userId, workspaceId, content, scheduledFor, status, platformMetadata, publishNow, campaignId } = body;
    // The compose UI still tracks targets in an array-shaped state; accept
    // either an explicit `accountId` or a single-element `platforms` array.
    const accountIdFromBody: string | undefined =
      typeof body.accountId === 'string' && body.accountId
        ? body.accountId
        : (Array.isArray(body.platforms) && typeof body.platforms[0] === 'string' ? body.platforms[0] : undefined);
    const platforms: string[] = accountIdFromBody ? [accountIdFromBody] : [];

    // Validate required fields (content can be empty for drafts)
    // NOTE: Both "Post Now" and "Schedule" buttons use status: 'scheduled' (not 'draft')
    // So all validations below apply to both actions equally
    const isDraft = status === 'draft';

    // Quota is enforced inside commitPost at the moment of the write, not here:
    // a pre-flight check cannot see the write it is guarding.
    if (!userId || !workspaceId || !scheduledFor || platforms === undefined) {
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

    // For non-draft posts, platforms array must not be empty
    if (!isDraft && (!Array.isArray(platforms) || platforms.length === 0)) {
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

    // CRITICAL: Validate media and text requirements BEFORE creating post in Firestore
    // If validation fails, we return early and NO post is created, NO Cloud Tasks are scheduled
    // This prevents invalid posts from being stored in the database
    if (!isDraft && platforms && Array.isArray(platforms) && platforms.length > 0) {
      const mediaUrls = content?.mediaUrls || [];
      const hasMedia = mediaUrls.length > 0;
      
      console.log('Validating media requirements:', {
        platformsCount: platforms.length,
        platforms: platforms,
        mediaUrlsCount: mediaUrls.length,
        mediaUrls: mediaUrls,
        hasMedia
      });
      
      // Check each platform to see if it requires media
      const platformsMissingMedia: string[] = [];
      const unsupportedMediaErrors: string[] = [];
      const overLengthVideoErrors: string[] = [];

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

      for (const platformOrId of platforms) {
        // Skip if it's not a string
        if (typeof platformOrId !== 'string') continue;

        let platformName: string | null = null;
        let accountName: string | null = null;

        // Try to find the account to get the platform name
        try {
          const accountSnap = await adminDb.collection('social_accounts').doc(platformOrId).get();
          if (accountSnap.exists) {
            const accountData = accountSnap.data();
            if (accountData?.platform && accountData.workspaceId === workspaceId) {
              platformName = accountData.platform.toLowerCase();
              accountName = accountData.accountName || platformName;
            }
          }
        } catch {
          // error-reporting: log-only — falls back to treating the value as a
          // platform name
          // If lookup fails, treat as account ID that might not exist yet
          // Check if it's a known platform name instead
          const knownPlatforms = ['x', 'twitter', 'linkedin', 'facebook', 'instagram', 'threads', 'youtube', 'tiktok', 'pinterest'];
          if (knownPlatforms.includes(platformOrId.toLowerCase())) {
            platformName = platformOrId.toLowerCase();
            accountName = platformName;
          }
        }

        // If we couldn't determine the platform, skip validation for this item
        // (it might be an invalid account ID, but we'll let the publish endpoint handle that)
        if (!platformName) {
          console.log(`Skipping validation for platform/account ID: ${platformOrId} (could not determine platform)`);
          continue;
        }

        // Check if this platform requires media
        const requiresMedia = isMediaRequired(platformName);
        console.log(`Platform ${platformName} (${accountName || platformOrId}): requiresMedia=${requiresMedia}, hasMedia=${hasMedia}`);

        if (requiresMedia && !hasMedia) {
          platformsMissingMedia.push(accountName || platformName);
        }

        // Reject attached media whose type the platform doesn't accept at all
        // (e.g. a PDF attached to an X post). X silently drops the upload otherwise.
        if (hasMedia) {
          const unsupported = findUnsupportedMediaForPlatform(platformName, mediaUrls);
          if (unsupported.length > 0) {
            const displayName = accountName || platformName;
            const types = Array.from(new Set(unsupported.map(u => u.mediaType))).join(', ');
            unsupportedMediaErrors.push(`${displayName} does not support ${types} files`);
          }
        }

        // Reject a video the platform will refuse for its length. Until now
        // this was measured inside the publisher, which meant the post was
        // written, scheduled, dispatched and downloaded before anyone learned
        // it could never publish — and by then the user had left.
        //
        // Only ever refuses on a duration we recorded at upload. An unknown
        // length falls through to the publisher's own check, exactly as before.
        if (hasMedia && maxDurationSecondsFor(platformName)) {
          const durations = await durationsFor();
          for (const url of mediaUrls) {
            // Deliberately the platform's display name rather than the
            // account's: "YouTube Shorts accepts up to 3:00" names the rule,
            // and with two accounts on different platforms it is the only way
            // to tell which one refused.
            const problem = checkDurationSeconds(platformName, durations.get(url));
            if (problem) overLengthVideoErrors.push(problem);
          }
        }
      }

      // If any platforms require media but none is provided, fail BEFORE creating post in Firestore
      // This ensures NO post document is created in the database
      if (platformsMissingMedia.length > 0) {
        const platformList = platformsMissingMedia.join(', ');
        console.error(`❌ Validation failed: Platforms requiring media have no media attached: ${platformList}`);
        return NextResponse.json(
          {
            error: `${platformList} requires an image or video to be attached`,
            details: `The following platform(s) require media: ${platformList}. Please add media to your post before publishing.`
          },
          { status: 400 }
        );
      }

      if (unsupportedMediaErrors.length > 0) {
        const errorMessage = unsupportedMediaErrors.length === 1
          ? unsupportedMediaErrors[0]
          : unsupportedMediaErrors.join('; ');
        console.error('❌ Validation failed: unsupported media type for target platform(s):', unsupportedMediaErrors);
        return NextResponse.json(
          {
            error: errorMessage,
            details: 'Remove the attachment or unselect the platform(s) that do not support this file type.'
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
          {
            error: messages[0],
            details: messages.join(' '),
          },
          { status: 400 }
        );
      }

      console.log('✓ Media requirements validation passed');
      
      // Validate text is not empty (required for all platforms) BEFORE creating post in Firestore
      // This ensures NO post document is created in the database if validation fails
      const postText = content?.text?.trim() || '';
      
      // Check if text is empty - all platforms require text
      if (!postText) {
        console.error('❌ Validation failed: Post text is required for all social platforms');
        return NextResponse.json(
          { 
            error: 'Post text is required for all social platforms',
            details: 'Please enter some text content before publishing.'
          },
          { status: 400 }
        );
      }
      
      // Validate text length for all platforms BEFORE creating post in Firestore
      // This ensures NO post document is created in the database if validation fails
      const textValidationErrors: string[] = [];
      
      for (const platformOrId of platforms) {
        // Skip if it's not a string
        if (typeof platformOrId !== 'string') continue;
        
        let platformName: Platform | null = null;
        let accountName: string | null = null;
        
        // Try to find the account to get the platform name
        try {
          const accountSnap = await adminDb.collection('social_accounts').doc(platformOrId).get();
          if (accountSnap.exists) {
            const accountData = accountSnap.data();
            if (accountData?.platform && accountData.workspaceId === workspaceId) {
              platformName = accountData.platform.toLowerCase() as Platform;
              accountName = accountData.accountName || platformName;
            }
          }
        } catch {
          // error-reporting: log-only — falls back to treating the value as a
          // platform name
          // If lookup fails, check if it's a known platform name instead
          const knownPlatforms: Platform[] = ['x', 'linkedin', 'facebook', 'threads', 'instagram', 'youtube', 'tiktok', 'pinterest'];
          const lowerPlatform = platformOrId.toLowerCase();
          if (knownPlatforms.includes(lowerPlatform as Platform)) {
            platformName = lowerPlatform as Platform;
            accountName = platformName;
          }
        }
        
        // Skip validation if we couldn't determine the platform
        if (!platformName) {
          console.log(`Skipping text validation for platform/account ID: ${platformOrId} (could not determine platform)`);
          continue;
        }
        
        // Validate text for this platform
        const validation = validateTextForPlatform(platformName, postText);
        if (!validation.valid) {
          const displayName = accountName || platformName.charAt(0).toUpperCase() + platformName.slice(1);
          textValidationErrors.push(`${displayName}: ${validation.error || `Text exceeds ${platformName} character limit`}`);
        }
      }
      
      // If any text validation failed, fail BEFORE creating post in Firestore
      // This ensures NO post document is created in the database
      if (textValidationErrors.length > 0) {
        const errorMessage = textValidationErrors.length === 1
          ? textValidationErrors[0]
          : `Text validation failed for ${textValidationErrors.length} platform(s): ${textValidationErrors.join('; ')}`;
        console.error(`❌ Text validation failed:`, textValidationErrors);
        return NextResponse.json(
          { 
            error: errorMessage,
            details: textValidationErrors.join('; ')
          },
          { status: 400 }
        );
      }
      
      console.log('✓ Text validation passed for all platforms');
      
      // Validate token health for all selected accounts BEFORE creating post
      // Extract account IDs from platforms array (filter out platform names)
      const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'instagram', 'youtube', 'tiktok', 'pinterest'];
      const accountIds: string[] = [];
      
      for (const platformOrId of platforms) {
        if (typeof platformOrId !== 'string') continue;
        
        // If it's not a known platform name, treat it as an account ID
        if (!supportedPlatforms.includes(platformOrId.toLowerCase())) {
          accountIds.push(platformOrId);
        }
      }
      
      // Only validate if we have account IDs
      if (accountIds.length > 0) {
        console.log(`Validating tokens for ${accountIds.length} account(s) before scheduling post...`);
        
        // Validate tokens for scheduled date
        const tokenValidation = await validateTokensForScheduledDate(accountIds, scheduledDate);
        
        // If there are errors (tokens expired or will expire), return error
        if (tokenValidation.errors.length > 0) {
          console.error('❌ Token validation failed:', tokenValidation.errors);
          
          // Extract platform and account information from error messages
          const failedAccounts = tokenValidation.results
            .filter(r => !r.isValid)
            .map(r => ({
              accountId: r.accountId,
              accountName: r.accountName,
              platform: r.platform,
              error: r.error || 'Token is invalid'
            }));
          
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
        
        // If there are warnings but tokens can be refreshed, attempt auto-refresh
        if (tokenValidation.warnings.length > 0) {
          console.log(`Token warnings detected, attempting auto-refresh:`, tokenValidation.warnings);
          
          const refreshResult = await ensureTokensValidForScheduledDate(accountIds, scheduledDate);
          
          if (refreshResult.failed > 0) {
            const failedAccounts = refreshResult.results
              .filter(r => !r.success)
              .map(r => r.accountId);
            
            console.error(`❌ Failed to refresh ${refreshResult.failed} token(s):`, failedAccounts);
            
            // Return error if refresh failed for any account
            return NextResponse.json(
              {
                error: 'Failed to refresh tokens for some accounts',
                details: `Unable to refresh tokens for ${refreshResult.failed} account(s). Please reconnect these accounts.`,
                failedAccounts,
              },
              { status: 400 }
            );
          }
          
          if (refreshResult.refreshed > 0) {
            console.log(`✓ Successfully refreshed ${refreshResult.refreshed} token(s) before scheduling`);
          }
        } else {
          console.log('✓ All tokens are valid for scheduled date');
        }
      }
    }

    // Only reach this point if all validations passed (or if it's a draft)
    // Create the post in Firestore. Single-account: derive `accountId` +
    // `platform` from the incoming target. The compose UI sends one entry
    // in `platforms[]` (the picked social_account doc ID); we resolve it
    // here and store the canonical flat fields.
    const postData: Record<string, unknown> = {
      workspaceId,
      ownerId: userId,
      content: content || { text: '' },
      scheduledFor: admin.firestore.Timestamp.fromDate(scheduledDate),
      status: status || 'scheduled',
      createdAt: admin.firestore.Timestamp.now(),
      updatedAt: admin.firestore.Timestamp.now(),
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
      postData.platformMetadata = platformMetadata;
    }

    if (Array.isArray(platforms) && platforms.length === 1 && typeof platforms[0] === 'string') {
      const onlyEntry = platforms[0];
      try {
        const accountSnap = await adminDb.collection('social_accounts').doc(onlyEntry).get();
        if (accountSnap.exists) {
          const accountData = accountSnap.data();
          if (accountData?.workspaceId === workspaceId && accountData?.platform) {
            postData.accountId = onlyEntry;
            postData.platform = accountData.platform;
          }
        }
      } catch (err) {
        // error-reporting: log-only — falls back to treating the value as a
        // platform name
        // Lookup failure isn't fatal — the post can still publish via the
        // legacy platforms[] path. Just don't write the flat fields.
        console.warn('[posts/create] flat-account lookup failed:', err);
      }
    }
    if (campaignId && typeof campaignId === 'string') {
      postData.campaignId = campaignId;
    }

    let postId: string;
    if (isDraft) {
      // Drafts are free and never touch the quota, so they keep the plain write.
      postId = (await adminDb.collection('posts').add(postData)).id;
    } else {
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
          return NextResponse.json(
            {
              // Compose renders `error` straight into a toast, so it stays a
              // human sentence. The machine code goes in its own field.
              error: `You've used all ${error.quota.limit} posts on the ${error.quota.plan} plan for this cycle. Upgrade, or delete a scheduled post to free a slot.`,
              code: 'post_quota_exceeded',
              used: error.quota.used,
              limit: error.quota.limit,
              cycleEnd: error.quota.cycle.end.toISOString(),
            },
            { status: 429 }
          );
        }
        throw error;
      }
    }
    const postRef = adminDb.collection('posts').doc(postId);

    // Only schedule a Cloud Task for scheduled posts (not drafts). Single-account
    // posts derive the platform from the bound account; we wrote it above.
    if (!isDraft) {
      const platform = (postData.platform as string | undefined) ?? '';
      if (!platform) {
        return NextResponse.json(
          { error: 'Cannot schedule: post is not bound to a connected social account.' },
          { status: 400 },
        );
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

        return NextResponse.json(
          { 
            error: 'Post created but failed to schedule task',
            postId,
            details: taskError instanceof Error ? taskError.message : 'Unknown error'
          },
          { status: 500 }
        );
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

      return NextResponse.json({
        success: true,
        postId,
        scheduledFor: scheduledDate.toISOString(),
      });
    }

    // For draft posts, return without task names
    return NextResponse.json({
      success: true,
      postId,
      scheduledFor: scheduledDate.toISOString(),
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

