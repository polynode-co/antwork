import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import type { ScheduledPost, SocialAccount, PlatformError, PlatformSuccess } from '@/types/database';
import { publishToLinkedIn, publishToX, publishToYouTube, publishToThreads, publishToFacebook, publishToInstagram, publishToTikTok, publishToPinterest, parsePlatformError } from '@/lib/platforms';

const adminDb = getAdminDb();

/**
 * Verify request is from Cloud Tasks
 */
function verifyCloudTasksRequest(): boolean {
  const headersList = headers();
  const taskName = headersList.get('X-CloudTasks-TaskName');
  const queueName = headersList.get('X-CloudTasks-QueueName');

  return !!(taskName && queueName);
}

/**
 * Publish post to a single social media platform
 * This endpoint is called by Cloud Tasks, one task per platform
 */
export async function POST(
  request: NextRequest,
  { params }: { params: { platform: string } }
) {
  try {
    // Verify request is from Cloud Tasks
    if (!verifyCloudTasksRequest()) {
      return NextResponse.json(
        { error: 'Unauthorized - must be called from Cloud Tasks' },
        { status: 401 }
      );
    }

    const { postId } = await request.json();
    const platform = params.platform;

    if (!postId) {
      return NextResponse.json(
        { error: 'Post ID is required' },
        { status: 400 }
      );
    }

    if (!platform) {
      return NextResponse.json(
        { error: 'Platform is required' },
        { status: 400 }
      );
    }

    const supportedPlatforms = ['linkedin', 'x', 'youtube', 'threads', 'facebook', 'instagram', 'tiktok', 'pinterest'] as const;
    type SupportedPlatform = typeof supportedPlatforms[number];
    if (!supportedPlatforms.includes(platform as SupportedPlatform)) {
      return NextResponse.json(
        { error: `Unsupported platform: ${platform}` },
        { status: 400 }
      );
    }

    // Fetch the post from Firestore
    const postRef = adminDb.collection('posts').doc(postId);
    const postSnap = await postRef.get();

    if (!postSnap.exists) {
      return NextResponse.json(
        { error: 'Post not found' },
        { status: 404 }
      );
    }

    const post = postSnap.data() as ScheduledPost;

    // If post has platform-specific optimized text, use it instead of base content
    if (post.platformTexts && post.platformTexts[platform]) {
      post.content = {
        ...post.content,
        text: post.platformTexts[platform]
      };
      console.log(`Using platform-optimized text for ${platform} (${post.platformTexts[platform].length} chars)`);
    }

    // Log post data for debugging
    console.log(`Publishing to ${platform} for post ${postId}:`, {
      hasContent: !!post.content,
      hasText: !!post.content?.text,
      hasPlatformTexts: !!post.platformTexts,
      usingOptimizedText: !!(post.platformTexts && post.platformTexts[platform]),
      mediaUrlsCount: post.content?.mediaUrls?.length || 0,
      mediaUrls: post.content?.mediaUrls || [],
      platforms: post.platforms
    });

    // Validate that text is not empty (required for all platforms)
    const postText = post.content?.text?.trim() || '';
    if (!postText) {
      const errorMessage = 'Post text is required for all social platforms';
      const platformError: PlatformError = {
        status: 'failed',
        errorMessage,
        actionableAdvice: 'Please add text content to your post before publishing.'
      };
      
      try {
        await postRef.update({
          [`platformStatus.${platform}`]: platformError,
          updatedAt: admin.firestore.Timestamp.now(),
        });
        console.log(`✓ Set ${platform} status to failed (empty text) for post ${postId}`);
      } catch (updateErr) {
        console.error(`Error updating failed status for ${platform} on post ${postId}:`, updateErr);
      }
      
      // Return 400 (Bad Request) - non-retryable validation error
      return NextResponse.json({
        message: errorMessage,
        postId,
        platform,
        status: 'failed',
        error: platformError,
      }, { status: 400 });
    }

    // Check if post is still scheduled
    if (post.status !== 'scheduled') {
      return NextResponse.json(
        { 
          message: 'Post is not in scheduled state', 
          status: post.status 
        },
        { status: 200 }
      );
    }

    // Check if this platform already successfully published
    const existingStatus = post.platformStatus?.[platform as keyof typeof post.platformStatus];
    const isAlreadySuccess = existingStatus === 'success' || 
      (typeof existingStatus === 'object' && existingStatus !== null && 'status' in existingStatus && existingStatus.status === 'success');
    
    if (isAlreadySuccess) {
      console.log(`Platform ${platform} already successfully published, skipping...`);
      return NextResponse.json({
        message: `Platform ${platform} already published`,
        postId,
        platform,
        status: 'skipped'
      });
    }

    // Get workspace ID and accounts
    const workspaceId = post.workspaceId;
    if (!workspaceId) {
      return NextResponse.json(
        { error: 'Workspace ID not found in post' },
        { status: 404 }
      );
    }

    // Get selected accounts for this platform
    const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
    const workspaceSnap = await workspaceRef.get();
    
    if (!workspaceSnap.exists) {
      return NextResponse.json(
        { error: 'Workspace not found' },
        { status: 404 }
      );
    }

    const selectedAccounts = workspaceSnap.data()?.settings?.selectedSocialAccounts || {};
    
    // Determine account IDs for this platform
    let validAccountIds: string[] = [];
    
    // Check if platforms array contains account IDs
    const accountIdsFromPlatforms: string[] = [];
    
    console.log(`Determining accounts for platform ${platform}, post.platforms:`, post.platforms);
    
    for (const platformOrId of post.platforms as string[]) {
      // Skip if it's a platform name (not an account ID)
      if (supportedPlatforms.includes(platformOrId as SupportedPlatform)) {
        console.log(`Skipping platform name ${platformOrId} in post.platforms`);
        continue;
      }
      
      try {
        // Treat as account ID and look it up
        const accountSnap = await adminDb.collection('social_accounts').doc(platformOrId).get();
        if (accountSnap.exists) {
          const accountData = accountSnap.data();
          const accountHealth = (accountData?.tokenHealthStatus || 'healthy') as string;
          if (accountData && accountData.workspaceId === workspaceId && accountData.isActive && accountData.platform === platform && accountHealth === 'healthy') {
            accountIdsFromPlatforms.push(platformOrId);
            console.log(`Found matching account ID ${platformOrId} for platform ${platform}`);
          } else {
            console.log(`Account ID ${platformOrId} exists but doesn't match (workspaceId: ${accountData?.workspaceId}, isActive: ${accountData?.isActive}, platform: ${accountData?.platform}, tokenHealthStatus: ${accountHealth})`);
          }
        } else {
          console.log(`Account ID ${platformOrId} not found in social_accounts`);
        }
      } catch (error) {
        console.error(`Error looking up account ID ${platformOrId}:`, error);
        // Continue to next item
      }
    }

    console.log(`Found ${accountIdsFromPlatforms.length} account IDs from post.platforms:`, accountIdsFromPlatforms);

    // Helper: keep only docs whose tokenHealthStatus is "healthy" (treat
    // a missing field as healthy for backward compat with legacy accounts
    // that pre-date the health-tracking field). Skipping non-healthy
    // accounts at dispatch keeps us from silently publishing to half the
    // targets while leaving the post.platformStatus marked "success".
    const filterHealthy = (
      docs: FirebaseFirestore.QueryDocumentSnapshot[],
    ): string[] =>
      docs
        .filter((d) => ((d.data()?.tokenHealthStatus || 'healthy') as string) === 'healthy')
        .map((d) => d.id);

    if (accountIdsFromPlatforms.length > 0) {
      // Use the specific account IDs from the post
      validAccountIds = accountIdsFromPlatforms;
    } else {
      // Check if post.platforms contains this platform name (indicating all accounts should be used)
      const postHasPlatformName = (post.platforms as string[]).includes(platform);

      if (postHasPlatformName) {
        // Post specifies platform name - find ALL active *and healthy* accounts for this platform
        console.log(`Post specifies platform name ${platform}, finding all active accounts`);
        const accountsRef = adminDb.collection('social_accounts');
        const accountsQuery = await accountsRef
          .where('workspaceId', '==', workspaceId)
          .where('platform', '==', platform)
          .where('isActive', '==', true)
          .limit(10)
          .get();

        if (!accountsQuery.empty) {
          validAccountIds = filterHealthy(accountsQuery.docs);
          console.log(`Found ${validAccountIds.length} healthy active accounts for platform ${platform} via query (of ${accountsQuery.size} active):`, validAccountIds);
        }
      }

      // If still no accounts, try workspace settings as fallback. Re-check
      // health since the cached selectedSocialAccounts list isn't pruned
      // when a token expires.
      if (validAccountIds.length === 0) {
        const accountIds = (selectedAccounts as Record<string, string[]>)[platform] || [];
        const candidateIds = accountIds.filter((id) => id && typeof id === 'string' && id.trim().length > 0);
        if (candidateIds.length > 0) {
          const checked = await Promise.all(
            candidateIds.map(async (id) => {
              try {
                const snap = await adminDb.collection('social_accounts').doc(id).get();
                if (!snap.exists) return null;
                const data = snap.data();
                if (!data?.isActive) return null;
                if (((data?.tokenHealthStatus || 'healthy') as string) !== 'healthy') return null;
                return id;
              } catch {
                return null;
              }
            }),
          );
          validAccountIds = checked.filter((x): x is string => x !== null);
        }
        console.log(`Using workspace settings, found ${validAccountIds.length} healthy accounts (of ${candidateIds.length} listed):`, validAccountIds);
      }
    }

    // Final fallback: if still no accounts, find any active *and healthy*
    // account for this platform.
    if (validAccountIds.length === 0) {
      const accountsRef = adminDb.collection('social_accounts');
      const accountsQuery = await accountsRef
        .where('workspaceId', '==', workspaceId)
        .where('platform', '==', platform)
        .where('isActive', '==', true)
        .limit(10)
        .get();

      if (!accountsQuery.empty) {
        validAccountIds = filterHealthy(accountsQuery.docs);
        console.log(`Final fallback: Found ${validAccountIds.length} healthy active accounts for platform ${platform} via query (of ${accountsQuery.size} active):`, validAccountIds);
      }
      if (validAccountIds.length === 0) {
        // No active accounts found - set platform status to failed and return
        const errorMessage = `No active ${platform} accounts found for workspace. Please connect a ${platform} account first.`;
        const platformError: PlatformError = {
          status: 'failed',
          errorMessage,
          actionableAdvice: `Please reconnect your ${platform} account in Settings > Social Connections.`
        };
        
        try {
          await postRef.update({
            [`platformStatus.${platform}`]: platformError,
            updatedAt: admin.firestore.Timestamp.now(),
          });
          console.log(`✓ Set ${platform} status to failed (no active accounts) for post ${postId}`);
        } catch (updateErr) {
          console.error(`Error updating failed status for ${platform} on post ${postId}:`, updateErr);
        }
        
        // Return 410 (Gone) - non-retryable, requires user action
        return NextResponse.json({
          message: errorMessage,
          postId,
          platform,
          status: 'failed',
          error: platformError,
        }, { status: 410 });
      }
    }
    
    console.log(`Final validAccountIds for platform ${platform}:`, validAccountIds);

    // Get social accounts
    const accountsRef = adminDb.collection('social_accounts');
    const accounts: SocialAccount[] = [];
    
    console.log(`Fetching ${validAccountIds.length} accounts for platform ${platform}`);
    for (const id of validAccountIds) {
      const accountSnap = await accountsRef.doc(id).get();
      if (accountSnap.exists) {
        const accountData = accountSnap.data();
        accounts.push({
          id: accountSnap.id,
          ...accountData,
          connectedAt: accountData?.connectedAt?.toDate(),
          lastSyncAt: accountData?.lastSyncAt?.toDate(),
          expiresAt: accountData?.expiresAt?.toDate(),
          lastHealthCheckAt: accountData?.lastHealthCheckAt?.toDate(),
        } as SocialAccount);
        console.log(`✓ Loaded account ${accountSnap.id} (${accountData?.accountName}) for platform ${platform}`);
      } else {
        console.warn(`⚠️ Account ID ${id} not found in social_accounts`);
      }
    }

    if (accounts.length === 0) {
      throw new Error(`No valid accounts found for platform: ${platform}`);
    }
    
    console.log(`Publishing to ${accounts.length} account(s) for platform ${platform}:`, accounts.map(a => `${a.accountName} (${a.id})`));

      // Publish to all accounts for this platform
      const publishResults: Array<{ account: SocialAccount; result?: { postId?: string; publishedUrl?: string }; error?: Error }> = [];
      let hasSuccess = false;
      let hasFailure = false;
      let firstError: Error | undefined;
      
      // Publish to each account
      console.log(`Starting publish loop for ${accounts.length} account(s)`);
      for (const account of accounts) {
        console.log(`Publishing to account ${account.accountName} (${account.id}) for platform ${platform}`);
        try {
          let publishResult: { postId?: string; publishedUrl?: string } | undefined;
          
          switch (platform) {
            case 'linkedin':
              publishResult = await publishToLinkedIn(account, post);
              break;
            case 'x':
              publishResult = await publishToX(account, post);
              break;
            case 'youtube':
              publishResult = await publishToYouTube(account, post);
              break;
            case 'threads':
              publishResult = await publishToThreads(account, post);
              break;
            case 'facebook':
              publishResult = await publishToFacebook(account, post);
              break;
            case 'instagram':
              publishResult = await publishToInstagram(account, post);
              break;
            case 'tiktok':
              publishResult = await publishToTikTok(account, post);
              break;
            case 'pinterest':
              publishResult = await publishToPinterest(account, post);
              break;
          }
          
          if (publishResult) {
            hasSuccess = true;
            publishResults.push({ account, result: publishResult });
            console.log(`✓ Successfully published to ${platform} account: ${account.accountName}`, {
              postId: publishResult.postId,
              publishedUrl: publishResult.publishedUrl
            });
          } else {
            // Publish returned undefined (e.g., duplicate post)
            hasSuccess = true;
            publishResults.push({ account, result: undefined });
            console.log(`✓ Published to ${platform} account: ${account.accountName} (duplicate or no result)`);
          }
        } catch (publishErr) {
          hasFailure = true;
          const error = publishErr instanceof Error ? publishErr : new Error(String(publishErr));
          if (!firstError) {
            firstError = error;
          }
          publishResults.push({ account, error });
          console.error(`✗ Failed to publish to ${platform} account ${account.accountName}:`, error);
          // Continue to next account instead of stopping
        }
      }
      
      // If all accounts failed, handle as error
      if (!hasSuccess && hasFailure) {
        const publishErr = firstError || new Error('All accounts failed to publish');
        // Publish failed - handle error and return immediately
        // Don't re-throw - handle it here to ensure proper error status
        const publishError = publishErr instanceof Error ? publishErr : new Error(String(publishErr));
        console.error(`Publish error for ${platform} on post ${postId} (all ${accounts.length} account(s) failed):`, publishError);
        
        // Extract account name if available for better error messages
        let accountName: string | undefined;
        try {
          if (publishError instanceof Error) {
            const accountMatch = publishError.message.match(/account[:\s]+([^(\n]+)/i);
            if (accountMatch) {
              accountName = accountMatch[1].trim();
            } else if (publishResults.length > 0 && publishResults[0].account) {
              accountName = publishResults[0].account.accountName;
            }
          }
        } catch {
          // Ignore errors
        }

        // Parse and store error
        const platformError = parsePlatformError(publishError, platform, accountName);
        
        // Clean the error object (remove undefined values)
        const cleanedError: PlatformError = {
          status: 'failed',
          errorMessage: platformError.errorMessage,
          actionableAdvice: platformError.actionableAdvice,
        };
        if (platformError.statusCode !== undefined) {
          cleanedError.statusCode = platformError.statusCode;
        }

        // Update platform status with error
        try {
          await postRef.update({
            [`platformStatus.${platform}`]: cleanedError,
            updatedAt: admin.firestore.Timestamp.now(),
          });
        } catch (updateErr) {
          console.error(`Error updating failed status for ${platform} on post ${postId}:`, updateErr);
        }

        // Determine if error is permanent (non-retryable) or temporary (retryable)
        const isPermanentError = platformError.statusCode !== undefined && 
          platformError.statusCode >= 400 && 
          platformError.statusCode < 500;
        
        const errorMessage = publishError instanceof Error ? publishError.message : String(publishError);
        const lowerErrorMessage = errorMessage.toLowerCase();
        const isInvalidToken = errorMessage.includes('invalid') && 
          (errorMessage.includes('token') || errorMessage.includes('refresh'));
        // Check if it's a validation error (not an auth error even if status is 403)
        const isValidationError = errorMessage.includes('validation error') || 
          errorMessage.includes('image is too small') ||
          errorMessage.includes('image too small') ||
          errorMessage.includes('media') && (errorMessage.includes('too small') || errorMessage.includes('invalid format'));
        // Check for TikTok rate limiting errors (not auth errors even though status is 403)
        const isTikTokRateLimit = platform === 'tiktok' && 
          (lowerErrorMessage.includes('spam_risk') || lowerErrorMessage.includes('too_many_posts') || lowerErrorMessage.includes('too many posts'));
        const isAuthError = (platformError.statusCode === 401 || platformError.statusCode === 403) && !isValidationError && !isTikTokRateLimit;
        const isSandboxTokenMismatch = errorMessage.includes('sandbox-compatible') || 
          errorMessage.includes('authorization grant is invalid');
        
        // Return 410 (Gone) for permanent errors - Cloud Tasks explicitly does NOT retry on 410
        // Return 400 for other permanent errors (4xx) - Cloud Tasks does NOT retry on 4xx
        // Return 500 for temporary errors (will retry up to maxAttempts)
        let statusCode: number;
        if (isInvalidToken || (isAuthError && !isValidationError && !isTikTokRateLimit) || isSandboxTokenMismatch) {
          statusCode = 410; // Explicitly non-retryable - requires user action (reconnection)
        } else if (isPermanentError || isValidationError || isTikTokRateLimit) {
          statusCode = 400; // Non-retryable (validation errors and rate limits are permanent)
        } else {
          statusCode = 500; // Retryable
        }
        
        const isPermanent = isPermanentError || isInvalidToken || (isAuthError && !isValidationError && !isTikTokRateLimit) || isSandboxTokenMismatch || isValidationError || isTikTokRateLimit;
        console.log(`Returning ${statusCode} for ${platform} error (permanent: ${isPermanent}):`, errorMessage.substring(0, 100));

        return NextResponse.json({
          message: `Failed to publish to ${platform}`,
          postId,
          platform,
          status: 'failed',
          error: cleanedError,
        }, { status: statusCode });
      }

      // If we get here, at least one account succeeded - update status
      // Use the first successful result for the status (or mark as success if any succeeded)
      const platformStatusUpdate: { [key: string]: PlatformSuccess | 'success' } = {};
      
      // Find the first successful result
      const firstSuccessResult = publishResults.find(r => r.result && !r.error);
      
      // Collect account-specific results for all successful publishes
      // IMPORTANT: Only include defined values — Firestore rejects undefined
      const accountResults: { [accountId: string]: { postId?: string; publishedUrl?: string } } = {};
      publishResults.forEach(({ account, result }) => {
        if (result && !result.postId && !result.publishedUrl) return; // Skip if no useful data
        if (result && (result.postId || result.publishedUrl)) {
          const entry: { postId?: string; publishedUrl?: string } = {};
          if (result.postId !== undefined) entry.postId = result.postId;
          if (result.publishedUrl !== undefined) entry.publishedUrl = result.publishedUrl;
          accountResults[account.id] = entry;
        }
      });
      
      if (firstSuccessResult?.result && (firstSuccessResult.result.postId || firstSuccessResult.result.publishedUrl)) {
        const successStatus: PlatformSuccess = {
          status: 'success',
          postId: firstSuccessResult.result.postId,
          ...(firstSuccessResult.result.publishedUrl !== undefined && { publishedUrl: firstSuccessResult.result.publishedUrl }),
          // Store account-specific results when we have multiple accounts
          ...(Object.keys(accountResults).length > 0 && { accountResults }),
        };
        platformStatusUpdate[`platformStatus.${platform}`] = successStatus;
        
        const successCount = publishResults.filter(r => r.result && !r.error).length;
        const failureCount = publishResults.filter(r => r.error).length;
        console.log(`✓ Setting ${platform} status to success for post ${postId} (${successCount} succeeded${failureCount > 0 ? `, ${failureCount} failed` : ''}):`, successStatus);
      } else if (hasSuccess) {
        // At least one succeeded but no postId/URL (e.g., duplicate posts treated as success)
        const successCount = publishResults.filter(r => r.result && !r.error).length;
        const failureCount = publishResults.filter(r => r.error).length;
        platformStatusUpdate[`platformStatus.${platform}`] = 'success';
        console.log(`✓ Setting ${platform} status to success (${successCount} succeeded${failureCount > 0 ? `, ${failureCount} failed` : ''}, no postId/URL) for post ${postId}`);
      } else {
        // This shouldn't happen if hasSuccess is true, but handle it
        console.error(`✗ Publish completed but no result returned for ${platform} on post ${postId}`);
        throw new Error('Publish completed but no result returned');
      }

      // Update the post with platform status - this is critical and must succeed
      // Wrap in try-catch to handle Firestore errors gracefully
      try {
        console.log(`Updating post ${postId} with ${platform} status:`, platformStatusUpdate);
        await postRef.update({
          ...platformStatusUpdate,
          updatedAt: admin.firestore.Timestamp.now(),
        });
        console.log(`✓ Successfully updated post ${postId} with ${platform} success status`);

        // Verify the update was saved correctly
        const verifySnap = await postRef.get();
        const verifyData = verifySnap.data();
        const verifyStatus = verifyData?.platformStatus?.[platform];
        console.log(`Verified ${platform} status in Firestore for post ${postId}:`, verifyStatus);
        
        // Double-check the status is correct
        if (!verifyStatus || (typeof verifyStatus === 'object' && verifyStatus.status !== 'success')) {
          console.error(`⚠️ Status verification failed for ${platform} on post ${postId}. Expected success, got:`, verifyStatus);
          // Try to re-save the status
          await postRef.update({
            [`platformStatus.${platform}`]: platformStatusUpdate[`platformStatus.${platform}`],
            updatedAt: admin.firestore.Timestamp.now(),
          });
          console.log(`✓ Re-saved ${platform} success status for post ${postId}`);
        }
      } catch (statusUpdateError) {
        // If status update fails, log but don't fail the entire request
        console.error(`Error updating status for ${platform} on post ${postId}:`, statusUpdateError);
        // Try one more time
        try {
          await postRef.update({
            [`platformStatus.${platform}`]: platformStatusUpdate[`platformStatus.${platform}`],
            updatedAt: admin.firestore.Timestamp.now(),
          });
          console.log(`✓ Retry: Successfully updated ${platform} status for post ${postId}`);
        } catch (retryError) {
          console.error(`✗ Failed to update status even on retry for ${platform} on post ${postId}:`, retryError);
          // Continue anyway - the publish succeeded
        }
      }

      // Check if all platforms are done and update overall status
      // This is wrapped in try-catch to prevent errors here from affecting platform status
      try {
        const updatedPostSnap = await postRef.get();
        const updatedPost = updatedPostSnap.data() as ScheduledPost;
        const allPlatforms = post.platforms as string[];
        
        // Get unique platforms
        const platformsSet = new Set<string>();
        for (const platformOrId of allPlatforms) {
          try {
            const accountSnap = await adminDb.collection('social_accounts').doc(platformOrId).get();
            if (accountSnap.exists) {
              const accountData = accountSnap.data();
              if (accountData?.platform) {
                platformsSet.add(accountData.platform);
              }
            }
          } catch {
            // If it's not an account ID, treat it as a platform name
            if (['linkedin', 'x', 'youtube', 'threads', 'facebook', 'instagram', 'tiktok', 'pinterest'].includes(platformOrId)) {
              platformsSet.add(platformOrId);
            }
          }
        }

        const uniquePlatforms = Array.from(platformsSet);
        const platformStatuses = updatedPost.platformStatus || {};
        
        // Check if all platforms have completed (success or failed)
        type PlatformStatusValue = 'success' | 'failed' | PlatformError | PlatformSuccess | undefined;
        const allCompleted = uniquePlatforms.every(p => {
          const status = (platformStatuses as Record<string, PlatformStatusValue>)[p];
          return status === 'success' || 
            status === 'failed' ||
            (typeof status === 'object' && status !== null && 'status' in status);
        });

        if (allCompleted) {
          const hasFailures = uniquePlatforms.some(p => {
            const status = (platformStatuses as Record<string, PlatformStatusValue>)[p];
            return status === 'failed' || 
              (typeof status === 'object' && status !== null && 'status' in status && status.status === 'failed');
          });

          const hasSuccesses = uniquePlatforms.some(p => {
            const status = (platformStatuses as Record<string, PlatformStatusValue>)[p];
            return status === 'success' || 
              (typeof status === 'object' && status !== null && 'status' in status && status.status === 'success');
          });

          if (hasFailures && !hasSuccesses) {
            // All failed
            await postRef.update({
              status: 'failed',
              errorMessage: 'Failed to publish to all platforms',
              updatedAt: admin.firestore.Timestamp.now(),
            });
          } else {
            // Some or all succeeded
            const failureCount = uniquePlatforms.filter(p => {
              const status = (platformStatuses as Record<string, PlatformStatusValue>)[p];
              return status === 'failed' || 
                (typeof status === 'object' && status !== null && 'status' in status && status.status === 'failed');
            }).length;

            await postRef.update({
              status: 'published',
              publishedAt: admin.firestore.Timestamp.now(),
              ...(failureCount > 0 && { errorMessage: `Failed to publish to ${failureCount} platform(s)` }),
              updatedAt: admin.firestore.Timestamp.now(),
            });
          }
        }
      } catch (overallStatusError) {
        // Log error but don't fail the request - platform status is already saved
        console.error(`Error updating overall post status for ${platform}:`, overallStatusError);
      }

      const successCount = publishResults.filter(r => r.result && !r.error).length;
      const failureCount = publishResults.filter(r => r.error).length;
      
      return NextResponse.json({
        message: `Successfully published to ${platform}${successCount > 1 ? ` (${successCount} accounts)` : ''}${failureCount > 0 ? `, ${failureCount} failed` : ''}`,
        postId,
        platform,
        status: 'success',
        publishedPostId: firstSuccessResult?.result?.postId,
        publishedUrl: firstSuccessResult?.result?.publishedUrl,
        successCount,
        failureCount,
      });

  } catch (outerError) {
    // This catch handles any unexpected errors outside the publish logic (e.g., setup errors)
    console.error(`Unexpected error publishing to ${params.platform}:`, outerError);
    return NextResponse.json(
      { 
        error: 'Internal server error',
        details: outerError instanceof Error ? outerError.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}


