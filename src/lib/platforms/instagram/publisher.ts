import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import type { ScheduledPost, SocialAccount } from '@/types/database';
import { constructPlatformUrl } from '../common/url-constructor';
import { INSTAGRAM_CONTAINER_NOT_READY, isInstagramMediaDownloadFailure, isPreflightRejection, MEDIA_DELETED_MESSAGE, MEDIA_NOT_IN_LIBRARY_MESSAGE, PreflightRejectionError } from '../common/error-parser';
import { mentionLimitMessage, mentionLimitProblem } from '../common/mention-rules';
import { refreshInstagramToken, isInstagramTokenExpired } from './token';
import { isPathMediaType, extractFirebaseStorageUrl } from '../common/media-specs';
import { adaptAndUploadForPlatform } from '../common/image-processor';
import { buildInstagramUserTags } from './user-tags';
import { collaboratorsFor, COLLABORATORS_REFUSED_MESSAGE, instagramCollaboratorsProblem, isCollaboratorsRefusal } from './collaborators';
import { aiGeneratedFor } from './ai-label';
import { instagramGraphHost } from './graph-host';
import { checkDurationSeconds } from '../common/video-duration-check';
import { readStoredVideoDurationSeconds } from '../common/storage-stream';
import { INSTAGRAM_STORY_MAX_VIDEO_SECONDS, storyDisplayName } from '../common/story-rules';

const adminDb = getAdminDb();

/** The publish type this post asked for on this account: a story, or the feed. */
function instagramPublishType(post: ScheduledPost, accountId: string): 'timeline' | 'story' {
  const metadata = post.platformMetadata as Record<string, { publishType?: unknown } | undefined> | undefined;
  return metadata && typeof metadata === 'object' && metadata[accountId]?.publishType === 'story' ? 'story' : 'timeline';
}

/**
 * Publish to Instagram
 * Instagram Graph API uses a two-step process: create container, then publish
 */
export async function publishToInstagram(account: SocialAccount, post: ScheduledPost): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  console.log('Publishing to Instagram:', {
    accountName: account.accountName,
    accountId: account.accountId,
    hasAccessToken: !!account.accessToken,
    contentLength: post.content?.text?.length || 0,
    mediaCount: post.content?.mediaUrls?.length || 0,
    mediaUrls: post.content?.mediaUrls || []
  });

  if (!account.accessToken) {
    console.error('No access token for Instagram account:', account.accountName);
    throw new Error(`No Instagram access token found for account: ${account.accountName}`);
  }

  // Check if token is expired or about to expire, and refresh if needed
  // Instagram tokens can be refreshed if they're at least 24 hours old but not expired
  if (isInstagramTokenExpired(account)) {
    try {
      console.log(`Instagram token for ${account.accountName} is expiring soon, refreshing...`);
      await refreshInstagramToken(account);
      console.log(`✓ Successfully refreshed Instagram token for ${account.accountName}`);
    } catch (refreshError) {
      // error-reporting: log-only — on the branch that does NOT rethrow. A
      // refresh failure that is not an expiry often still leaves a working
      // token, so publishing continues and the platform's own 401 decides.
      const errorMessage = refreshError instanceof Error ? refreshError.message : String(refreshError);
      if (errorMessage.includes('expired') || errorMessage.includes('cannot be refreshed')) {
        throw refreshError; // Re-throw - user needs to reconnect
      }
      // For other refresh errors, log warning but continue (might still work)
      console.warn(`Failed to refresh Instagram token, but continuing with existing token: ${errorMessage}`);
    }
  }

  const postText = post.content?.text?.trim() || '';
  const instagramAccountId = account.accountId;

  // Instagram refuses the container outright; say why before uploading.
  const mentionProblem = mentionLimitProblem('instagram', postText);
  if (mentionProblem) throw new PreflightRejectionError(mentionLimitMessage(mentionProblem));

  // Co-authors invited to the post (a Collab post): refused here when Meta
  // would refuse them (over 3, not a username, a story), sent otherwise.
  const collaboratorsProblem = instagramCollaboratorsProblem({
    platform: 'instagram',
    accountId: account.id,
    platformMetadata: post.platformMetadata,
  });
  if (collaboratorsProblem) throw new PreflightRejectionError(String(collaboratorsProblem.message));
  const collaborators = collaboratorsFor(post.platformMetadata, account.id);
  // Instagram's AI info label (`ai-label.ts`); off, the parameter is left out.
  const aiGenerated = aiGeneratedFor(post.platformMetadata, account.id);

  // Instagram supports photo posts, video posts, and carousel posts (multiple images)
  // For carousel posts: create individual containers for each image, then a carousel container
  // For single image/video: create a single container

  interface MediaItem {
    url: string;
    type: 'image' | 'video';
  }
  const mediaItems: MediaItem[] = [];

  // Process all media files
  if (post.content?.mediaUrls && post.content.mediaUrls.length > 0) {
    console.log(`Processing ${post.content.mediaUrls.length} media URL(s) for Instagram:`, post.content.mediaUrls);
    
    for (const mediaUrl of post.content.mediaUrls) {
      try {
        console.log(`Processing Instagram media URL: ${mediaUrl}`);
        
        // Extract Firebase Storage URL (handles both direct URLs and proxy URLs)
        const firebaseStorageUrl = extractFirebaseStorageUrl(mediaUrl);
        if (!firebaseStorageUrl) {
          console.error(`❌ Invalid Firebase Storage URL format for Instagram: ${mediaUrl}`);
          // Not a file we hold: deterministic, so a refusal. As a plain Error it
          // would be retried as transient.
          throw new PreflightRejectionError(MEDIA_NOT_IN_LIBRARY_MESSAGE);
        }

        console.log(`Extracted Firebase Storage URL: ${firebaseStorageUrl}`);

        // Extract the path from the Firebase Storage URL
        // Handle both formats:
        // 1. https://firebasestorage.googleapis.com/v0/b/bucket/o/path%2Fto%2Ffile?alt=media&token=...
        // 2. https://storage.googleapis.com/bucket/path/to/file
        let path: string | null = null;
        
        // Try Firebase Storage format first
        const pathMatch = firebaseStorageUrl.match(/\/o\/(.+?)(\?|$)/);
        if (pathMatch && pathMatch[1]) {
          path = decodeURIComponent(pathMatch[1]);
        } else {
          // Try Google Cloud Storage format
          const gcsMatch = firebaseStorageUrl.match(/storage\.googleapis\.com\/[^\/]+\/(.+?)(\?|$)/);
          if (gcsMatch && gcsMatch[1]) {
            path = decodeURIComponent(gcsMatch[1]);
          }
        }
        
        if (!path) {
          console.error(`❌ Could not extract file path from Firebase Storage URL: ${firebaseStorageUrl}`);
          throw new Error(`Invalid Firebase Storage URL format: could not extract file path from ${firebaseStorageUrl}`);
        }

        console.log(`Extracted file path: ${path}`);
        
        // Check if this is a video file using centralized detection
        const isVideo = isPathMediaType(path, 'video');
        console.log(`Detected media type: ${isVideo ? 'video' : 'image'}`);
        
        const bucket = getAdminStorage().bucket();
        const file = bucket.file(path);
        
        const [exists] = await file.exists();
        if (!exists) {
          console.error(`❌ File not found in storage: ${path} (from URL: ${mediaUrl})`);
          throw new PreflightRejectionError(MEDIA_DELETED_MESSAGE);
        }

        console.log(`✓ File exists in storage: ${path}`);

        // Adapt image for platform (resize/convert/compress) — skip videos
        if (!isVideo) {
          try {
            const [fileMetadata] = await file.getMetadata();
            const fileContentType = fileMetadata.contentType || 'image/jpeg';
            const [downloadBuffer] = await file.download();
            const adapted = await adaptAndUploadForPlatform(path, 'instagram', fileContentType, downloadBuffer);
            if (adapted.wasProcessed) {
              console.log(`✓ Image adapted for Instagram, using processed URL`);
              mediaItems.push({
                url: adapted.url,
                type: 'image'
              });
              console.log(`✓ Added adapted image to media items (${mediaItems.length}/${post.content!.mediaUrls!.length})`);
              continue; // Skip normal URL generation
            }
          } catch (adaptError) {
            // error-reporting: log-only — falls back to the original image, which
            // the platform usually still accepts
            console.warn(`⚠️ Image adaptation failed for Instagram, falling back to original:`, adaptError instanceof Error ? adaptError.message : adaptError);
          }
        }

        // A story video over 60 seconds: Instagram fails its container in
        // processing as "couldn't process this video", advice no retry can
        // follow (#3341). Read from the file's header; unknown never blocks.
        if (isVideo && instagramPublishType(post, account.id) === 'story') {
          let seconds: number | null = null;
          try {
            const [fileMetadata] = await file.getMetadata();
            const size = Number(fileMetadata.size) || 0;
            seconds = size > 0 ? await readStoredVideoDurationSeconds(file, size) : null;
          } catch (lengthError) {
            // error-reporting: log-only — an unread length is unknown, which never blocks; Instagram still judges the file
            console.warn('[instagram] could not read the story video length:', lengthError instanceof Error ? lengthError.message : lengthError);
          }
          const tooLong = checkDurationSeconds('instagram', seconds, {
            overrideMaxSeconds: INSTAGRAM_STORY_MAX_VIDEO_SECONDS,
            displayName: storyDisplayName('instagram'),
          });
          if (tooLong) throw new PreflightRejectionError(tooLong);
        }

        // Instagram API requires publicly accessible URLs
        // Similar to Facebook, we download the file and use it, but Instagram needs a URL
        // So we need to generate a signed URL that Instagram can access
        // Try multiple approaches to get a publicly accessible URL

        let publicUrl: string | null = null;

        // Approach 1: Try to get signed URL directly (best option)
        try {
          // Use longer expiration for Instagram (2 hours) since they need time to download and process
          const expirationTime = Date.now() + 7200000; // 2 hours
          const [signedUrl] = await file.getSignedUrl({
            action: 'read',
            expires: expirationTime,
            version: 'v4',
          });
          publicUrl = signedUrl;
          console.log(`✓ Generated 2-hour signed URL for Instagram ${isVideo ? 'video' : 'image'}`);
        } catch (signError: unknown) {
          // error-reporting: log-only — falls through to the public-URL path
          // below
          // Log the error for debugging
          const errorMessage = signError instanceof Error ? signError.message : String(signError);
          const isCredentialError = errorMessage.includes('client_email') || 
                                   errorMessage.includes('Cannot sign data') ||
                                   errorMessage.includes('Could not load the default credentials');
          
          if (isCredentialError) {
            console.log(`ℹ️ Signed URL generation skipped (credential issue) for Instagram ${isVideo ? 'video' : 'image'}. Will try fallback methods.`);
            console.log(`ℹ️ Note: Firebase Storage URLs with tokens work fine for Instagram, so this is not a problem.`);
          } else {
            console.warn(`⚠️ Could not generate signed URL for Instagram ${isVideo ? 'video' : 'image'}: ${errorMessage}. Will try fallback methods.`);
          }
          // Fall through to try other approaches
        }
        
        // Approach 2: Try making the file public (works if bucket allows it)
        if (!publicUrl) {
          try {
            await file.makePublic();
            publicUrl = `https://storage.googleapis.com/${bucket.name}/${encodeURIComponent(path)}`;
            console.log(`✓ Made ${isVideo ? 'video' : 'image'} file public for Instagram`);
          } catch (publicError: unknown) {
            // error-reporting: log-only — falls through to the signed-URL path;
            // one of the two works in every bucket config
            const errorMessage = publicError instanceof Error ? publicError.message : String(publicError);
            if (errorMessage.includes('uniform bucket-level access')) {
              console.warn(`⚠️ Cannot make ${isVideo ? 'video' : 'image'} file public (uniform bucket-level access enabled).`);
            } else {
              console.warn(`⚠️ Could not make ${isVideo ? 'video' : 'image'} file public: ${errorMessage}`);
            }
            // Fall through to try API endpoint
          }
        }
        
        // Approach 3: Try using the /api/media/signed-url endpoint as fallback
        // This endpoint might work even if direct signing fails (different credential context)
        if (!publicUrl) {
          try {
            console.log(`ℹ️ Attempting to get signed URL via /api/media/signed-url endpoint...`);
            // Use internal URL if available (Cloud Run), otherwise use public URL
            const baseUrl = process.env.APP_URL || 
                           process.env.VERCEL_URL || 
                           'http://localhost:3000';
            const signedUrlResponse = await fetch(`${baseUrl}/api/media/signed-url?url=${encodeURIComponent(firebaseStorageUrl)}`, {
              // Add timeout to prevent hanging
              signal: AbortSignal.timeout(10000) // 10 second timeout
            });
            
            if (signedUrlResponse.ok) {
              const signedUrlData = await signedUrlResponse.json();
              // Only use if it's actually a signed URL, not the original URL
              if (signedUrlData.signedUrl && !signedUrlData.isOriginalUrl && !signedUrlData.isPublicUrl) {
                publicUrl = signedUrlData.signedUrl;
                console.log(`✓ Got signed URL via API endpoint for Instagram ${isVideo ? 'video' : 'image'}`);
              } else {
                // Use original URL - Firebase Storage URLs with tokens are accessible to Instagram
                if (signedUrlData.signedUrl) {
                  publicUrl = signedUrlData.signedUrl;
                  console.log(`✓ Using ${signedUrlData.isOriginalUrl ? 'original Firebase Storage URL' : 'public URL'} for Instagram (this is acceptable)`);
                }
              }
            } else {
              const errorText = await signedUrlResponse.text();
              console.warn(`⚠️ API endpoint failed (${signedUrlResponse.status}): ${errorText.substring(0, 200)}`);
            }
          } catch (apiError) {
            // error-reporting: log-only — one of three ways to get a fetchable
            // URL to Instagram; the timeout case is expected and the next
            // strategy runs regardless.
            const errorMsg = apiError instanceof Error ? apiError.message : String(apiError);
            if (!errorMsg.includes('timeout') && !errorMsg.includes('aborted')) {
              console.warn(`⚠️ Failed to call /api/media/signed-url endpoint: ${errorMsg}`);
            }
          }
        }
        
        // If we still don't have a URL, fall back to the original Firebase Storage URL
        // Firebase Storage URLs with download tokens (?alt=media&token=...) are publicly accessible
        if (!publicUrl) {
          publicUrl = firebaseStorageUrl;
          console.log(`ℹ️ Using original Firebase Storage URL for Instagram (token-based access)`);
        }

        if (publicUrl) {
          mediaItems.push({
            url: publicUrl,
            type: isVideo ? 'video' : 'image'
          });
          console.log(`✓ Added ${isVideo ? 'video' : 'image'} to media items (${mediaItems.length}/${post.content.mediaUrls.length})`);
        } else {
          throw new Error(`Failed to generate publicly accessible URL for media file: ${path}`);
        }
      } catch (error) {
        // A refusal is already the user's advice; wrapping it would make it transient.
        if (isPreflightRejection(error)) throw error;
        const errorMessage = error instanceof Error ? error.message : String(error);
        console.error(`❌ Error processing media file ${mediaUrl}:`, errorMessage);
        // Don't silently continue - throw the error so it's properly reported
        // `cause` keeps what lies under a `fetch failed` for the log and the event (#3617).
        throw Object.assign(new Error(`Failed to process media for Instagram: ${errorMessage}`), { cause: error });
      }
    }
  }

  // Instagram requires at least one media item
  if (mediaItems.length === 0) {
    const mediaUrlCount = post.content?.mediaUrls?.length || 0;
    if (mediaUrlCount > 0) {
      throw new Error(`Instagram requires at least one image or video. ${mediaUrlCount} media URL(s) were provided but could not be processed. Please check that the media files exist and are accessible.`);
    } else {
      // Nothing attached at all: deterministic, so a refusal rather than an
      // error. As a plain Error it would be retried and filed
      // `publish:instagram:unclassified` on every attempt.
      throw new PreflightRejectionError('Instagram requires at least one image or video. Please add media to your post.');
    }
  }

  const hasVideo = mediaItems.some(m => m.type === 'video');

  // Determine which API endpoint to use based on login type
  // Business Login for Instagram uses graph.instagram.com
  // Facebook Login for Business uses graph.facebook.com
  // Reference: https://developers.facebook.com/docs/instagram-platform/content-publishing/
  // Unified Login (a system-user token) is graph.facebook.com too, and already
  // names the IG user id (`instagramAccountId`) on every edge below, never /me.
  const apiHost = instagramGraphHost(account);

  let creationId: string;
  const isCarousel = mediaItems.length > 1; // Carousels support mixed images and videos

  // Helper function to handle container creation errors
  const handleContainerError = async (response: Response, errorText: string) => {
    // Check for expired token error
    if (response.status === 400 && 
        (errorText.includes('Session has expired') || 
         errorText.includes('access token') && errorText.includes('expired'))) {
      // Mark account as needing reconnection
      const accountRef = adminDb.collection('social_accounts').doc(account.id);
      await accountRef.update({
        isActive: false,
        accessToken: FieldValue.delete(),
        expiresAt: FieldValue.delete(),
      });
      
      throw new Error(`Instagram access token has expired. Please reconnect your Instagram account in Settings > Social Connections.`);
    }
    
    if (response.status === 401 || response.status === 403) {
      const errorTextLower = errorText.toLowerCase();
      // Check for expired token error (if not already caught above)
      if (errorTextLower.includes('token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid') || errorTextLower.includes('session'))) {
        // Mark account as needing reconnection
        const accountRef = adminDb.collection('social_accounts').doc(account.id);
        await accountRef.update({
          isActive: false,
          accessToken: FieldValue.delete(),
          expiresAt: FieldValue.delete(),
        });
        
        throw new Error('Instagram access token has expired. Please reconnect your Instagram account in Settings > Social Connections.');
      }
      throw new Error(`Instagram API auth error (${response.status}): token may be expired or missing permissions. ${errorText}`);
    }
    // Meta refused the co-authors (an unknown username, the account itself,
    // or an Instagram Login account that cannot invite: Meta's docs do not say).
    if (collaborators.length && response.status === 400 && isCollaboratorsRefusal(errorText)) {
      let said = errorText.slice(0, 300);
      try {
        const parsed = JSON.parse(errorText)?.error;
        said = String(parsed?.error_user_msg || parsed?.message || said);
      } catch {
        // error-reporting: log-only — Meta's body was not JSON; its text is quoted as it came.
      }
      throw new PreflightRejectionError(`${COLLABORATORS_REFUSED_MESSAGE} Instagram said: ${said}`);
    }
    throw new Error(`Instagram API error (${response.status}): ${errorText}`);
  };

  // Helper function to wait for container to be ready
  const waitForContainerReady = async (containerId: string, isVideo: boolean): Promise<void> => {
    const maxWaitTime = isVideo ? 300000 : 120000; // 5 minutes for video, 2 minutes for image
    const pollInterval = 5000; // Check every 5 seconds
    const startTime = Date.now();
    let containerStatus = 'IN_PROGRESS';
    let statusDetail: string | undefined;
    let statusCheckCount = 0;

    while (containerStatus !== 'FINISHED' && containerStatus !== 'PUBLISHED' && (Date.now() - startTime) < maxWaitTime) {
      await new Promise(resolve => setTimeout(resolve, pollInterval));
      statusCheckCount++;

      try {
        const statusResponse = await fetch(
          `${apiHost}/v18.0/${containerId}?fields=status_code,status&access_token=${account.accessToken}`
        );

        if (statusResponse.ok) {
          const statusData = await statusResponse.json();
          containerStatus = statusData.status_code || statusData.status || 'IN_PROGRESS';
          statusDetail = typeof statusData.status === 'string' ? statusData.status : undefined;

          if (statusCheckCount % 6 === 0) { // Log every 30 seconds
            console.log(`Container ${containerId} status check ${statusCheckCount}: ${containerStatus} (${Math.floor((Date.now() - startTime) / 1000)}s elapsed)`);
          }

          if (containerStatus === 'FINISHED' || containerStatus === 'PUBLISHED') {
            console.log(`✓ Container ${containerId} is ready after ${Math.floor((Date.now() - startTime) / 1000)}s`);
            return;
          }

          // Terminal: Instagram has processed the file and refused it. Break
          // out and throw below the loop — thrown in here, the catch swallowed
          // it, polled a dead container for the full 5 minutes, then built the
          // carousel anyway. Instagram answered that with a generic
          // `500 is_transient`, so every attempt was retried and the user read
          // "Instagram's servers are experiencing issues" for a video they
          // needed to re-export (2026-10-19, a 100 Mbps MP4 in a carousel).
          if (containerStatus === 'ERROR') break;
        }
      } catch (statusError) {
        // error-reporting: log-only — one poll iteration; the loop retries
        // Continue polling on error
        if (statusCheckCount % 6 === 0) {
          const errorMsg = statusError instanceof Error ? statusError.message : String(statusError);
          console.warn(`Status check error for ${containerId}: ${errorMsg}, continuing to poll...`);
        }
      }
    }

    if (containerStatus === 'ERROR') {
      console.warn(`Container ${containerId} processing failed: ${statusDetail ?? 'no detail'}`);
      // A refusal, so the route does not retry it: a bad file fails the same
      // way every time. A file inside the spec can fail once and then publish
      // unchanged, so `withOneProcessingRetry` makes one fresh container for
      // a failure that names no file problem, and the advice is one manual
      // retry before a re-export. Instagram's own `status` ("Error: ...
      // 2207026") goes on the end, the only word on the file's actual problem.
      const said = instagramStatusReason(statusDetail);
      throw new ContainerProcessingError(
        statusDetail,
        (isVideo
          ? "Instagram couldn't process this video. Its processing sometimes fails and then works on a second try, so publish it again once; if Instagram refuses it again, re-export it as an MP4 (H.264, AAC audio, 30 fps) under 25 Mbps and 300 MB."
          : "Instagram couldn't process this image. Re-save it as a JPEG under 8 MB, then publish again.") +
          (said ? ` Instagram said: ${said}` : '')
      );
    }

    // Still processing when the wait ran out. Publishing it anyway only gets
    // 9007 / 2207027 ("Media ID is not available") back, so nothing is sent:
    // a plain error the route reads as not ready (`isInstagramContainerNotReady`)
    // and retries, and the next attempt makes a new container.
    const waited = Math.floor((Date.now() - startTime) / 1000);
    console.warn(`Container ${containerId} not ready after ${waited}s (status: ${containerStatus}); not publishing it`);
    throw new Error(`${INSTAGRAM_CONTAINER_NOT_READY}: still ${containerStatus} after ${waited}s`);
  };

  /**
   * Creates a container and waits for it, once more on a processing failure
   * that names no file problem. Nothing was published, so the second
   * container cannot duplicate the post.
   */
  const withOneProcessingRetry = async (createAndWait: () => Promise<string>): Promise<string> => {
    try {
      return await createAndWait();
    } catch (error) {
      // error-reporting: log-only — rethrown unless it is the one processing
      // failure retried here; the second attempt's outcome is what gets reported.
      if (!(error instanceof ContainerProcessingError) || isOutOfSpecProcessingFailure(error.statusDetail)) throw error;
      console.warn(`Instagram processing failed (${error.statusDetail ?? 'no detail'}); trying once more with a new container`);
      await new Promise(resolve => setTimeout(resolve, PROCESSING_RETRY_DELAY_MS));
      return createAndWait();
    }
  };

  /**
   * Asks Instagram for one file's container, again with back-off when it could
   * not download the file (`isInstagramMediaDownloadFailure`). A refused
   * request made no container and `media_publish` comes later, so asking again
   * cannot duplicate the post. The delays are shared by the whole post, so a
   * carousel waits no longer than a single file. Any other answer, or the last
   * refusal, goes back to the caller unread.
   */
  const downloadRetryDelays = [...MEDIA_DOWNLOAD_RETRY_DELAYS_MS];
  const requestMediaContainer = async (payload: Record<string, string>): Promise<Response> => {
    for (;;) {
      const response = await fetch(`${apiHost}/v18.0/${instagramAccountId}/media`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (response.ok || !isInstagramMediaDownloadFailure(await response.clone().text())) return response;
      const delay = downloadRetryDelays.shift();
      if (delay === undefined) return response;
      console.warn(`Instagram could not download the media file; asking again in ${delay / 1000}s`);
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  };

  if (isCarousel) {
    // Step 1a: Create individual carousel item containers
    const imageCount = mediaItems.filter(m => m.type === 'image').length;
    const videoCount = mediaItems.filter(m => m.type === 'video').length;
    console.log(`Creating Instagram carousel with ${mediaItems.length} items (${imageCount} images, ${videoCount} videos)...`);
    const carouselItemIds: string[] = [];

    for (let i = 0; i < mediaItems.length; i++) {
      const mediaItem = mediaItems[i];
      const itemPayload: Record<string, string> = {
        access_token: account.accessToken,
        is_carousel_item: 'true',
      };

      if (mediaItem.type === 'video') {
        // For videos in carousel, use REELS media type
        itemPayload.media_type = 'REELS';
        itemPayload.video_url = mediaItem.url;
      } else {
        // For images in carousel
        itemPayload.image_url = mediaItem.url;
        // People tagged on this image (tags carry the carousel position)
        const igUserTags = buildInstagramUserTags(post.content.userTags, 'image', i);
        if (igUserTags) {
          itemPayload.user_tags = JSON.stringify(igUserTags);
        }
      }

      const itemId = await withOneProcessingRetry(async () => {
        const itemResponse = await requestMediaContainer(itemPayload);

        if (!itemResponse.ok) {
          const errorText = await itemResponse.text();
          console.error(`Error creating carousel item container ${i + 1}:`, {
            status: itemResponse.status,
            statusText: itemResponse.statusText,
            error: errorText,
            accountName: account.accountName
          });
          await handleContainerError(itemResponse, errorText);
        }

        const itemData = await itemResponse.json();
        const id: string | undefined = itemData.id;
        if (!id) {
          throw new Error(`Failed to get container ID for carousel item ${i + 1}`);
        }
        console.log(`Created carousel item ${i + 1}/${mediaItems.length} (${mediaItem.type}): ${id}`);

        // Wait for container to be ready before creating next one
        // Videos take longer to process
        await waitForContainerReady(id, mediaItem.type === 'video');
        return id;
      });
      carouselItemIds.push(itemId);

      // Additional small wait between items
      if (i < mediaItems.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 2000)); // 2 seconds between items
      }
    }

    // Step 1b: Create carousel container
    const carouselPayload: Record<string, string> = {
      access_token: account.accessToken,
      media_type: 'CAROUSEL',
      children: carouselItemIds.join(','),
    };

    if (postText) {
      carouselPayload.caption = postText;
    }

    // A carousel's co-authors go on the carousel container, never its items.
    if (collaborators.length) carouselPayload.collaborators = JSON.stringify(collaborators);
    // So does the AI label: Meta takes it on the carousel container, not on its children.
    if (aiGenerated) carouselPayload.is_ai_generated = 'true';

    console.log('Creating Instagram carousel container with children:', carouselItemIds);

    const carouselResponse = await fetch(
      `${apiHost}/v18.0/${instagramAccountId}/media`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(carouselPayload),
      }
    );

    if (!carouselResponse.ok) {
      const errorText = await carouselResponse.text();
      console.error('Instagram carousel container creation error:', {
        status: carouselResponse.status,
        statusText: carouselResponse.statusText,
        error: errorText,
        accountName: account.accountName
      });
      await handleContainerError(carouselResponse, errorText);
    }

    const carouselData = await carouselResponse.json();
    creationId = carouselData.id;

    if (!creationId) {
      throw new Error('Failed to get carousel container ID from Instagram API');
    }

    console.log('Instagram carousel container created:', creationId);

    // Step 2: Wait for the carousel container itself before publishing
    await waitForContainerReady(creationId, hasVideo);
  } else {
    // Single media item - create a single container
    const mediaItem = mediaItems[0];
    const containerPayload: Record<string, string> = {
      access_token: account.accessToken,
    };

    // Extract Instagram/Facebook Post configuration from post metadata (set by user in compose sidebar)
    let publishType: 'timeline' | 'story' = 'timeline'; // Default to timeline (feed)
    let postToGrid = false;
    // A Reel's cover (Instagram's `cover_url`, a public image Meta fetches).
    let coverUrl: string | null = null;
    
    if (post.platformMetadata && typeof post.platformMetadata === 'object') {
      const metadata = post.platformMetadata as Record<string, { 
        publishType?: 'timeline' | 'story'; 
        postToGrid?: boolean;
        coverUrl?: string;
      }>;
      const accountMetadata = metadata[account.id];
      
      if (accountMetadata?.publishType) {
        publishType = accountMetadata.publishType;
        console.log('Using publish type from post platformMetadata:', publishType);
      }
      
      if (accountMetadata?.postToGrid === true) {
        postToGrid = true;
      }
      if (typeof accountMetadata?.coverUrl === 'string' && /^https:\/\//i.test(accountMetadata.coverUrl.trim())) {
        coverUrl = accountMetadata.coverUrl.trim();
      }
    }

    // Determine media type based on user's publish type selection and media type
    if (publishType === 'story') {
      // User wants to publish as a Story
      containerPayload.media_type = 'STORIES';
      if (mediaItem.type === 'video') {
        containerPayload.video_url = mediaItem.url;
      } else {
        containerPayload.image_url = mediaItem.url;
      }
      console.log('Publishing as Instagram Story');
    } else if (mediaItem.type === 'video') {
      // Timeline post with video - use REELS
      containerPayload.media_type = 'REELS';
      containerPayload.video_url = mediaItem.url;
      if (coverUrl) containerPayload.cover_url = coverUrl;
      
      // Check if user wants to also post this reel to their grid/feed
      if (postToGrid) {
        containerPayload.share_to_feed = 'true';
        console.log('Reel will be shared to feed/grid as per user configuration');
      }
    } else {
      // Timeline post with image - regular feed post
      containerPayload.image_url = mediaItem.url;
    }

    // A story shows no caption and its container takes none, so text written
    // for it stays in Antwork rather than being sent.
    if (postText && publishType !== 'story') {
      containerPayload.caption = postText;
    }

    // People tagged on the media: a photo carries positions, a story may, a
    // reel takes usernames only (see ./user-tags.ts)
    const igUserTags = buildInstagramUserTags(
      post.content.userTags,
      publishType === 'story' ? 'story' : mediaItem.type === 'video' ? 'reel' : 'image',
    );
    if (igUserTags) {
      containerPayload.user_tags = JSON.stringify(igUserTags);
      console.log('Adding Instagram user_tags:', igUserTags.length, 'tags');
    }

    // Co-authors on a feed image or a Reel; a story takes none (refused above).
    if (collaborators.length && publishType !== 'story') {
      containerPayload.collaborators = JSON.stringify(collaborators);
    }

    // The AI info label on a feed image, a Reel or a story (Meta's reference
    // limits it only on carousel children).
    if (aiGenerated) containerPayload.is_ai_generated = 'true';

    console.log('Creating Instagram media container...', {
      publishType,
      mediaType: containerPayload.media_type || (mediaItem.type === 'video' ? 'REELS' : 'IMAGE'),
      hasCaption: !!postText,
      shareToFeed: containerPayload.share_to_feed === 'true',
      accountId: instagramAccountId,
      loginType: account.loginType ?? 'facebook_login',
      apiHost
    });

    creationId = await withOneProcessingRetry(async () => {
      const containerResponse = await requestMediaContainer(containerPayload);

      if (!containerResponse.ok) {
        const errorText = await containerResponse.text();
        console.error('Instagram container creation error:', {
          status: containerResponse.status,
          statusText: containerResponse.statusText,
          error: errorText,
          accountName: account.accountName
        });
        await handleContainerError(containerResponse, errorText);
      }

      const containerData = await containerResponse.json();
      const id: string | undefined = containerData.id;

      if (!id) {
        throw new Error('Failed to get container ID from Instagram API');
      }

      console.log('Instagram container created:', id);

      // Step 2: Wait for the container to be ready before publishing
      await waitForContainerReady(id, hasVideo);
      return id;
    });
  }

  // Step 3: Publish the container
  const publishPayload = {
    creation_id: creationId,
    access_token: account.accessToken,
  };

  console.log('Publishing Instagram container...');

  const publishResponse = await fetch(
    `${apiHost}/v18.0/${instagramAccountId}/media_publish`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(publishPayload),
    }
  );

  if (!publishResponse.ok) {
    const errorText = await publishResponse.text();
    console.error('Instagram publish error:', {
      status: publishResponse.status,
      statusText: publishResponse.statusText,
      error: errorText,
      accountName: account.accountName,
      creationId,
      isCarousel
    });
    
    // "Media ID is not available" (code 9007, subcode 2207027): the container
    // was still processing. Retried once here; a second one is thrown as is,
    // and the route retries the post (`isInstagramContainerNotReady`).
    if (publishResponse.status === 400) {
      let notReady = false;
      try {
        const errorObj = JSON.parse(errorText)?.error || {};
        notReady = errorObj.code === 9007 || errorObj.error_subcode === 2207027;
      } catch {
        // error-reporting: log-only — probes a body that may not be JSON; the raw
        // text is used instead
      }
      if (notReady) {
        // This is a transient error - media isn't ready yet
        // Wait a bit more and retry once
        console.log('Media not ready yet, waiting 30 seconds and retrying...');
        await new Promise(resolve => setTimeout(resolve, 30000));
        
        const retryResponse = await fetch(
          `${apiHost}/v18.0/${instagramAccountId}/media_publish`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(publishPayload),
          }
        );

        if (retryResponse.ok) {
          const retryData = await retryResponse.json();
          const postId = retryData.id;
          
          // Fetch the permalink from Instagram API (contains the correct shortcode)
          let publishedUrl: string | undefined;
          if (postId) {
            try {
              const permalinkResponse = await fetch(
                `${apiHost}/v18.0/${postId}?fields=permalink&access_token=${account.accessToken}`
              );
              
              if (permalinkResponse.ok) {
                const permalinkData = await permalinkResponse.json();
                publishedUrl = permalinkData.permalink;
                console.log(`✓ Fetched Instagram permalink after retry: ${publishedUrl}`);
              } else {
                console.warn(`Failed to fetch Instagram permalink for post ${postId} after retry, using constructed URL`);
                // Fallback to constructed URL
                publishedUrl = constructPlatformUrl('instagram', postId, account);
              }
            } catch (permalinkError) {
              // error-reporting: log-only — falls back to a constructed URL,
              // which resolves to the same post
              console.warn(`Error fetching Instagram permalink after retry: ${permalinkError}, using constructed URL`);
              // Fallback to constructed URL
              publishedUrl = constructPlatformUrl('instagram', postId, account);
            }
          }
          
          console.log(`✓ Successfully published to Instagram account after retry: ${account.accountName}, post ID: ${postId || ''}`);
          return postId ? { postId, publishedUrl } : undefined;
        } else {
          const retryErrorText = await retryResponse.text();
          throw new Error(`Instagram publish error after retry (${retryResponse.status}): ${retryErrorText}`);
        }
      }
    }
    
    // Check for expired token error
    if (publishResponse.status === 400 || publishResponse.status === 401 || publishResponse.status === 403) {
      const errorTextLower = errorText.toLowerCase();
      if (errorTextLower.includes('session has expired') || 
          (errorTextLower.includes('access token') && errorTextLower.includes('expired')) ||
          errorTextLower.includes('token') && errorTextLower.includes('invalid')) {
        // Mark account as needing reconnection
        const accountRef = adminDb.collection('social_accounts').doc(account.id);
        await accountRef.update({
          isActive: false,
          accessToken: FieldValue.delete(),
          expiresAt: FieldValue.delete(),
        });
        
        throw new Error('Instagram access token has expired. Please reconnect your Instagram account in Settings > Social Connections.');
      }
    }
    
    throw new Error(`Instagram publish error (${publishResponse.status}): ${errorText}`);
  }

  const publishData = await publishResponse.json();
  const postId = publishData.id;
  
  // Fetch the permalink from Instagram API (contains the correct shortcode)
  let publishedUrl: string | undefined;
  if (postId) {
    try {
      const permalinkResponse = await fetch(
        `${apiHost}/v18.0/${postId}?fields=permalink&access_token=${account.accessToken}`
      );
      
      if (permalinkResponse.ok) {
        const permalinkData = await permalinkResponse.json();
        publishedUrl = permalinkData.permalink;
        console.log(`✓ Fetched Instagram permalink: ${publishedUrl}`);
      } else {
        console.warn(`Failed to fetch Instagram permalink for post ${postId}, using constructed URL`);
        // Fallback to constructed URL
        publishedUrl = constructPlatformUrl('instagram', postId, account);
      }
    } catch (permalinkError) {
      // error-reporting: log-only — falls back to a constructed URL, which
      // resolves to the same post
      console.warn(`Error fetching Instagram permalink: ${permalinkError}, using constructed URL`);
      // Fallback to constructed URL
      publishedUrl = constructPlatformUrl('instagram', postId, account);
    }
  }
  
  console.log(`✓ Successfully published to Instagram account: ${account.accountName}, post ID: ${postId || ''}`);
  
  return postId ? { postId, publishedUrl } : undefined;
}


/** A container that Instagram processed to `ERROR`; `statusDetail` is its own `status` text. */
export class ContainerProcessingError extends PreflightRejectionError {
  constructor(readonly statusDetail: string | undefined, message: string) {
    super(message);
  }
}

/**
 * Meta's error codes that mean the file itself is outside the spec (image too
 * large, unsupported image format, aspect ratio, unsupported video format):
 * a new container of the same file fails the same way.
 */
const OUT_OF_SPEC_PROCESSING_CODES = ['2207004', '2207005', '2207009', '2207026'];

/** Pause before the second container, so Instagram's processing is not asked again at once. */
const PROCESSING_RETRY_DELAY_MS = 15_000;

/** Pauses before asking again for a file Instagram could not download, for one publish. */
const MEDIA_DOWNLOAD_RETRY_DELAYS_MS = [5_000, 15_000, 30_000];

/**
 * Whether a container's processing failure names a file problem. Anything
 * else (a failed upload such as 2207085, or no code at all) is worth one
 * new container.
 */
export function isOutOfSpecProcessingFailure(status: string | undefined): boolean {
  return !!status && OUT_OF_SPEC_PROCESSING_CODES.some(code => status.includes(code));
}

/**
 * Instagram's container `status` when it says more than the bare status code,
 * trimmed for a user-facing message; null when it adds nothing.
 */
export function instagramStatusReason(status: string | undefined): string | null {
  const text = status?.trim();
  if (!text || /^(error|failed)$/i.test(text)) return null;
  return text.length > 200 ? `${text.slice(0, 197)}...` : text;
}
