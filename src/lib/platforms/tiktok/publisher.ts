import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import type { ScheduledPost, SocialAccount } from '@/types/database';
import { constructPlatformUrl } from '../common/url-constructor';
import { refreshTikTokToken } from './token';
import { detectMediaTypeFromPath, resolveMediaContentType, extractFirebaseStorageUrl, type MediaType } from '../common/media-specs';
import { adaptAndUploadForPlatform } from '../common/image-processor';
import { assertTextValidForPlatform } from '../common/text-validations';
import { checkVideoDuration } from '../common/video-duration-check';
import { PreflightRejectionError } from '../common/error-parser';
import {
  buildTikTokPhotoInitBody,
  tiktokPullUrl,
  TIKTOK_PHOTO_DESCRIPTION_MAX,
  TIKTOK_PHOTO_INIT_ENDPOINT,
  TIKTOK_PHOTO_MAX_IMAGES,
} from './photo';
import {
  fetchTikTokCreatorInfo,
  TIKTOK_PRIVACY_LABELS,
  type TikTokPostConfig,
} from './creator-info';

const adminDb = getAdminDb();

/** TikTok access tokens live 24 hours; renew one older than 20 before using it. */
const TIKTOK_ACCESS_TOKEN_REFRESH_AFTER_MS = 20 * 60 * 60 * 1000;

/**
 * Publish to TikTok: one video (FILE_UPLOAD) or a photo carousel (PULL_FROM_URL).
 * Docs: https://developers.tiktok.com/doc/content-posting-api-overview/
 */
export async function publishToTikTok(account: SocialAccount, post: ScheduledPost): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  // Refresh before publishing when the 24-hour ACCESS token may be near its
  // end. Judged by `lastSyncAt` (when `refreshTikTokToken` last wrote a token),
  // not `expiresAt`: TikTok's `expiresAt` is pinned to the one-year refresh
  // token, so comparing it to "an hour from now" never fired, and the only
  // thing keeping the token fresh was the nightly health check renewing it
  // after its probe failed. A publish late in that 24h window then reached the
  // 401 path below, which can deactivate the account.
  if (account.refreshToken) {
    const lastSync = account.lastSyncAt instanceof Date
      ? account.lastSyncAt
      : (account.lastSyncAt as unknown as { toDate?: () => Date })?.toDate?.() || null;
    const ageMs = lastSync ? Date.now() - lastSync.getTime() : Infinity;
    if (ageMs >= TIKTOK_ACCESS_TOKEN_REFRESH_AFTER_MS) {
      try {
        await refreshTikTokToken(account);
      } catch (refreshError) {
        // error-reporting: log-only — the 401 handler on the call below
        // performs the real refresh and marks the account for reconnection
        console.warn('TikTok token refresh failed, will attempt publish with current token:', refreshError);
      }
    }
  }

  console.log('Publishing to TikTok:', {
    accountName: account.accountName,
    accountId: account.accountId,
    hasAccessToken: !!account.accessToken,
    contentLength: post.content?.text?.length || 0,
    mediaCount: post.content?.mediaUrls?.length || 0
  });

  if (!account.accessToken) {
    console.error('No access token for TikTok account:', account.accountName);
    throw new Error(`No TikTok access token found for account: ${account.accountName}`);
  }

  const postText = post.content?.text?.trim() || '';

  // Refuse rather than truncate. This used to be `postText.substring(0, 150)`
  // in the request body while compose and MCP both advertised a 4000-character
  // limit, so a long caption published with 3850 characters silently missing
  // and every surface reported success. TikTok's actual cap is 2200, which is
  // now what PLATFORM_TEXT_LIMITS says and what the compose bar, posts/create
  // and the MCP publish guard all enforce before we get here. If something
  // still arrives over the limit, that is a bug worth seeing, not worth hiding.
  assertTextValidForPlatform('tiktok', postText);

  // Extract TikTok configuration from post metadata (set by user in compose sidebar)
  const metadata = (post.platformMetadata || {}) as Record<string, TikTokPostConfig>;
  const accountMetadata: TikTokPostConfig = metadata[account.id] || {};

  // Opt-in, per TikTok's guidelines: unset is off. See TikTokPostConfig.
  const allowComments = accountMetadata.allowComments === true;
  const allowDuet = accountMetadata.allowDuet === true;
  const allowStitch = accountMetadata.allowStitch === true;
  const brandedContent = accountMetadata.brandedContent === true;
  const brandOrganic = accountMetadata.brandOrganic === true;
  const aiGenerated = accountMetadata.aiGenerated === true;

  // Ask TikTok what this creator is allowed to do, and honour the answer.
  //
  // This is not optional. `privacy_level` must be one of the options
  // creator_info returns or the post is rejected with
  // `privacy_level_option_mismatch`, and the options differ per account — a
  // private account is never offered PUBLIC_TO_EVERYONE, and an app that has
  // not passed TikTok's audit is only offered SELF_ONLY. Until now we sent a
  // hardcoded PUBLIC_TO_EVERYONE, which is the single most likely reason a
  // TikTok post fails for reasons nobody can explain.
  const creatorInfo = await fetchTikTokCreatorInfo(account);

  const privacyLevel = accountMetadata.privacyLevel;
  if (!privacyLevel) {
    // Deliberately no default. TikTok's own guidelines require the creator to
    // choose, from an unpreselected list, every time.
    throw new Error(
      'This TikTok post has no privacy setting. TikTok requires you to choose who can see each post — ' +
      `open the post and pick one of: ${creatorInfo.privacyLevelOptions
        .map(o => TIKTOK_PRIVACY_LABELS[o] || o)
        .join(', ')}.`
    );
  }
  if (!creatorInfo.privacyLevelOptions.includes(privacyLevel)) {
    throw new Error(
      `TikTok will not accept "${TIKTOK_PRIVACY_LABELS[privacyLevel] || privacyLevel}" for ` +
      `${account.accountName}. Available right now: ${creatorInfo.privacyLevelOptions
        .map(o => TIKTOK_PRIVACY_LABELS[o] || o)
        .join(', ')}. This usually means the account switched between public and private.`
    );
  }

  // Branded content cannot be private — TikTok's Branded Content Policy, and
  // the API rejects the combination.
  if (brandedContent && privacyLevel === 'SELF_ONLY') {
    throw new Error(
      'TikTok does not allow branded content to be posted privately. Either turn off the paid-partnership ' +
      'disclosure or choose an audience other than "Only me".'
    );
  }

  // Respect what the creator has switched off in their own settings. Sending
  // `disable_comment: false` for a creator who has comments off is a request
  // TikTok refuses.
  const disableComment = creatorInfo.commentDisabled || !allowComments;
  const disableDuet = creatorInfo.duetDisabled || !allowDuet;
  const disableStitch = creatorInfo.stitchDisabled || !allowStitch;

  console.log('TikTok post configuration:', {
    privacyLevel,
    disableComment,
    disableDuet,
    disableStitch,
    brandedContent,
    brandOrganic,
    aiGenerated,
    maxDurationSec: creatorInfo.maxVideoPostDurationSec,
  });

  if (!post.content?.mediaUrls || post.content.mediaUrls.length === 0) {
    throw new Error('TikTok needs a video or at least one photo. Add one to your post.');
  }

  const media = await resolveTikTokMedia(post.content.mediaUrls);
  const videos = media.filter(m => m.kind === 'video');
  const images = media.filter(m => m.kind === 'image');

  // A TikTok post is one video OR a photo carousel. Picking one silently (the
  // video path used to skip every image) publishes something the author did
  // not see in the preview.
  if (videos.length > 0 && images.length > 0) {
    throw new PreflightRejectionError(
      'A TikTok post is either one video or a set of photos, not both. Remove the photos or the video.'
    );
  }

  if (videos.length === 0) {
    if (images.length > 0) {
      return publishTikTokPhotos(account, images, {
        description: postText,
        privacyLevel,
        disableComment,
        config: accountMetadata,
      });
    }
    if (media.some(m => m.kind === 'gif')) {
      throw new PreflightRejectionError('TikTok does not take GIFs. Attach a video, or JPEG, PNG or WebP photos.');
    }
    throw new Error('No video or photo found in post media. TikTok needs a video or at least one photo.');
  }

  const videoPath = videos[0].path;
  const videoContentType = resolveMediaContentType(videos[0].contentType, videoPath.split('.').pop(), true);

  console.log('Found video file:', { videoPath, videoContentType });

  // Download video from Firebase Storage
  const bucket = getAdminStorage().bucket();
  const file = bucket.file(videoPath);
  const [fileBuffer] = await file.download();

  console.log('Downloaded video:', {
    path: videoPath,
    size: fileBuffer.length,
    contentType: videoContentType
  });

  // TikTok's cap is per creator, not per app — creator_info returns the real
  // number for this account, and it is often well below the API's own 10
  // minutes. Checked before the upload so an over-length video costs one
  // message rather than a full transfer and a rejection.
  const durationError = checkVideoDuration('tiktok', fileBuffer, {
    overrideMaxSeconds: creatorInfo.maxVideoPostDurationSec,
    displayName: 'TikTok',
  });
  if (durationError) {
    throw new PreflightRejectionError(durationError);
  }

  // TikTok Content Posting API v2
  // Step 1: Initialize upload to get upload URL
  // Docs: https://developers.tiktok.com/doc/content-posting-api-v2-init-upload/
  const initUploadResponse = await fetch(
    'https://open.tiktokapis.com/v2/post/publish/video/init/',
    {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${account.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        source_info: {
          source: 'FILE_UPLOAD',
          video_size: fileBuffer.length,
          chunk_size: fileBuffer.length, // Upload entire file as single chunk
          total_chunk_count: 1, // Single upload, not chunked
        },
        post_info: {
          // Capped at 2200 by assertTextValidForPlatform above. Optional in
          // TikTok's API, so an empty caption is omitted rather than sent as
          // "" — "if not specified, the post will not have any captions".
          ...(postText ? { title: postText } : {}),
          privacy_level: privacyLevel,
          disable_duet: disableDuet,
          disable_comment: disableComment,
          disable_stitch: disableStitch,
          video_cover_timestamp_ms: 1000, // First second of video
          // Commercial-content disclosure. TikTok requires both toggles to be
          // declared when either applies: brand_content_toggle is a paid
          // partnership, brand_organic_toggle is the creator's own brand. They
          // drive the "Paid partnership" / "Promotional content" label on the
          // published video, so omitting them mislabels sponsored posts.
          brand_content_toggle: brandedContent,
          brand_organic_toggle: brandOrganic,
          // Surfaces TikTok's "Creator labeled as AI-generated" tag.
          is_aigc: aiGenerated,
        },
      }),
    }
  );

  if (!initUploadResponse.ok) {
    await throwTikTokInitFailure(account, initUploadResponse, 'TikTok upload initialization failed:');
  }

  const initData = await initUploadResponse.json();
  const uploadUrl = initData.data?.upload_url || initData.upload_url;
  const publishId = initData.data?.publish_id || initData.publish_id;

  if (!uploadUrl || !publishId) {
    throw new Error('TikTok did not return upload URL or publish ID');
  }

  console.log('TikTok upload initialized:', { uploadUrl, publishId });

  // Step 2: Upload the video file
  // According to TikTok API docs, Content-Range header is REQUIRED
  // Docs: https://developers.tiktok.com/doc/content-posting-api-reference-upload-video
  // Convert Buffer to ArrayBuffer for fetch body
  const arrayBuffer = fileBuffer.buffer.slice(
    fileBuffer.byteOffset,
    fileBuffer.byteOffset + fileBuffer.byteLength
  ) as ArrayBuffer;

  const fileSize = fileBuffer.length;
  const rangeStart = 0;
  const rangeEnd = fileSize - 1;

  // Content-Range format: bytes {FIRST_BYTE}-{LAST_BYTE}/{TOTAL_BYTE_LENGTH}
  // Content-Length: Byte size of this chunk (for single chunk upload, this is the full file size)
  const uploadResponse = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': videoContentType,
      'Content-Length': fileSize.toString(),
      'Content-Range': `bytes ${rangeStart}-${rangeEnd}/${fileSize}`,
    },
    body: arrayBuffer,
  });

  if (!uploadResponse.ok) {
    const errorText = await uploadResponse.text();
    console.error('TikTok video upload failed:', {
      status: uploadResponse.status,
      statusText: uploadResponse.statusText,
      error: errorText,
    });
    throw new Error(`TikTok video upload failed (${uploadResponse.status}): ${errorText}`);
  }

  // Check if upload response contains video_id (some TikTok endpoints return it)
  let videoIdFromUpload: string | null = null;
  const uploadResponseText = await uploadResponse.text();
  if (uploadResponseText) {
    try {
      const uploadResponseData = JSON.parse(uploadResponseText);
      videoIdFromUpload = uploadResponseData.data?.video_id || uploadResponseData.video_id || null;
      if (videoIdFromUpload) {
        console.log('Found video ID in upload response:', videoIdFromUpload);
      }
    } catch {
      // error-reporting: log-only — probes a body that may not be JSON; the raw
      // text is used instead
      // Upload response is not JSON, that's fine
    }
  }

  console.log('Video uploaded to TikTok successfully');

  // Step 3: wait for TikTok to finish, for the post's id.
  return awaitTikTokPublish(account, publishId, videoIdFromUpload);
}

interface ResolvedTikTokMedia {
  path: string;
  contentType: string;
  kind: MediaType | null;
}

/**
 * Find each attached file in Storage and say what it is.
 *
 * The extension decides when there is one; the stored content type when there
 * is not (uploads may have no extension). Missing or unparseable entries are
 * skipped, as the video path always did.
 */
async function resolveTikTokMedia(mediaUrls: string[]): Promise<ResolvedTikTokMedia[]> {
  const bucket = getAdminStorage().bucket();
  const resolved: ResolvedTikTokMedia[] = [];

  for (const mediaUrl of mediaUrls) {
    try {
      // Extract Firebase Storage URL (handles both direct URLs and proxy URLs)
      const firebaseStorageUrl = extractFirebaseStorageUrl(mediaUrl);
      const pathMatch = firebaseStorageUrl?.match(/\/o\/(.+?)(\?|$)/);
      if (!pathMatch || !pathMatch[1]) {
        console.warn(`Invalid Firebase Storage URL format: ${mediaUrl}`);
        continue;
      }
      const path = decodeURIComponent(pathMatch[1]);

      const file = bucket.file(path);
      const [exists] = await file.exists();
      if (!exists) {
        console.warn(`File not found in storage: ${path}`);
        continue;
      }

      // Files may not have extensions, so the stored type is the fallback.
      const [metadata] = await file.getMetadata();
      const contentType = metadata.contentType || '';
      let kind = detectMediaTypeFromPath(path);
      if (!kind) {
        if (contentType.startsWith('video/')) kind = 'video';
        else if (contentType === 'image/gif') kind = 'gif';
        else if (contentType.startsWith('image/')) kind = 'image';
      } else if (kind !== 'video' && contentType.startsWith('video/')) {
        kind = 'video';
      }

      resolved.push({ path, contentType, kind });
    } catch (error) {
      // error-reporting: log-only — per-item media failure; a post left with
      // nothing usable fails with the "no video or photo" error instead
      console.error(`Error checking media file ${mediaUrl}:`, error);
    }
  }

  return resolved;
}

/**
 * Publish a photo carousel. See `./photo.ts` for why every image goes to
 * TikTok as an antwork.io URL.
 */
async function publishTikTokPhotos(
  account: SocialAccount,
  images: ResolvedTikTokMedia[],
  options: {
    description: string;
    privacyLevel: string;
    disableComment: boolean;
    config: TikTokPostConfig;
  }
): Promise<{ postId?: string; publishedUrl?: string }> {
  if (images.length > TIKTOK_PHOTO_MAX_IMAGES) {
    throw new PreflightRejectionError(
      `TikTok takes up to ${TIKTOK_PHOTO_MAX_IMAGES} photos in one post, and this one has ${images.length}. Remove some.`
    );
  }
  if (options.description.length > TIKTOK_PHOTO_DESCRIPTION_MAX) {
    // Unreachable while our TikTok text limit (2200) is below TikTok's.
    throw new PreflightRejectionError(
      `TikTok photo captions are limited to ${TIKTOK_PHOTO_DESCRIPTION_MAX} characters.`
    );
  }

  const appUrl = process.env.APP_URL;
  if (!appUrl) {
    throw new Error('APP_URL is not set, so there is no URL TikTok can fetch the photos from.');
  }

  const bucket = getAdminStorage().bucket();
  const imageUrls: string[] = [];
  for (const image of images) {
    // JPEG and WebP only, 1080p, 20 MB each. Anything else is converted.
    let storageUrl = `https://storage.googleapis.com/${bucket.name}/${encodeURIComponent(image.path)}`;
    try {
      const [buffer] = await bucket.file(image.path).download();
      const adapted = await adaptAndUploadForPlatform(image.path, 'tiktok', image.contentType || 'image/jpeg', buffer);
      if (adapted.wasProcessed) {
        storageUrl = adapted.url;
      }
    } catch (adaptError) {
      // error-reporting: log-only — falls back to the original image; if TikTok
      // refuses it, the status poll reports the refusal
      console.warn('Image adaptation failed for TikTok, using the original:', adaptError instanceof Error ? adaptError.message : adaptError);
    }
    imageUrls.push(tiktokPullUrl(appUrl, storageUrl));
  }

  console.log('TikTok photo post:', { imageCount: imageUrls.length, privacyLevel: options.privacyLevel });

  const initResponse = await fetch(TIKTOK_PHOTO_INIT_ENDPOINT, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${account.accessToken}`,
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: JSON.stringify(
      buildTikTokPhotoInitBody({
        imageUrls,
        description: options.description,
        privacyLevel: options.privacyLevel,
        disableComment: options.disableComment,
        config: options.config,
      })
    ),
  });

  if (!initResponse.ok) {
    await throwTikTokInitFailure(account, initResponse, 'TikTok photo post initialization failed:');
  }

  const initData = await initResponse.json();
  const errorCode = initData.error?.code;
  if (errorCode && errorCode !== 'ok') {
    throw new Error(`TikTok API error (${initResponse.status}): ${JSON.stringify(initData.error)}`);
  }
  const publishId = initData.data?.publish_id;
  if (!publishId) {
    throw new Error('TikTok did not return a publish ID for the photo post');
  }

  console.log('TikTok photo post initialized:', { publishId });
  return awaitTikTokPublish(account, publishId, null);
}

/**
 * A non-OK `init` response, video or photo. Always throws.
 *
 * An expired token is refreshed and the publish retried at a higher level;
 * if the refresh fails the account is marked for reconnection. Everything
 * else is thrown as `TikTok API error (status): body`, which is the shape the
 * error parser and the publish route read.
 */
async function throwTikTokInitFailure(account: SocialAccount, response: Response, logLabel: string): Promise<never> {
  const errorText = await response.text();
  console.error(logLabel, {
    status: response.status,
    statusText: response.statusText,
    error: errorText,
  });

  // Check for expired token error
  if (response.status === 401 || response.status === 403) {
    const errorTextLower = errorText.toLowerCase();
    if (errorTextLower.includes('token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid'))) {
      // Try to refresh token before marking as needing reconnection
      if (account.refreshToken) {
        try {
          console.log('TikTok token expired, attempting refresh...');
          await refreshTikTokToken(account);
          // Retry the request with new token - would need to reconstruct the request
          // For now, throw error to retry at higher level
          throw new Error('TikTok token was refreshed, please retry the request');
        } catch (refreshError) {
          // error-reporting: log-only — on the branch that does NOT rethrow.
          // Falling through marks the account inactive just below, which is
          // the product outcome that tells the user to reconnect.
          if (refreshError instanceof Error && refreshError.message.includes('refreshed')) {
            throw refreshError; // Re-throw to allow retry
          }
          console.error('TikTok token refresh failed:', refreshError);
        }
      }
      // If refresh failed or no refresh token, mark as needing reconnection
      const accountRef = adminDb.collection('social_accounts').doc(account.id);
      await accountRef.update({
        isActive: false,
        accessToken: FieldValue.delete(),
        expiresAt: FieldValue.delete(),
      });
      
      throw new Error('TikTok access token has expired. Please reconnect your TikTok account in Settings > Social Connections.');
    }
  }

  throw new Error(`TikTok API error (${response.status}): ${errorText}`);
}

/**
 * Poll TikTok's publish status until the post is live, then return its id.
 *
 * Shared by video and photo posts. A post that published but whose id TikTok
 * will not give us (private posts) still succeeds, with the publish id as the
 * identifier. `fallbackVideoId` is an id the upload already returned, if any.
 */
async function awaitTikTokPublish(
  account: SocialAccount,
  publishId: string,
  fallbackVideoId: string | null
): Promise<{ postId?: string; publishedUrl?: string }> {
  // IMPORTANT: Video upload success means the video IS published
  // Video ID retrieval is only for URL construction - failures here should not mark post as failed
  // For direct post flow, the video is published immediately after upload
  // Status check may not be available for direct post, so we handle 404 gracefully
  // Docs: https://developers.tiktok.com/doc/content-posting-api-v2-query-video/
  
  let videoId: string | null = null;
  let uploadStatus: string | null = null;
  let attempts = 0;
  const maxAttempts = 30; // Wait up to 5 minutes (30 * 10 seconds)
  let statusCheckAvailable = true;

  // Try to get video ID, but don't fail if we can't
  // IMPORTANT: Only catch errors related to video ID retrieval, not actual upload failures
  // Docs: https://developers.tiktok.com/doc/content-posting-api-reference-get-video-status
  try {
    while (uploadStatus !== 'PUBLISH_COMPLETE' && uploadStatus !== 'FAILED' && attempts < maxAttempts && statusCheckAvailable) {
    await new Promise(resolve => setTimeout(resolve, 10000)); // Wait 10 seconds
    attempts++;

      // TikTok status endpoint uses POST method with publish_id in body
      // Docs: https://developers.tiktok.com/doc/content-posting-api-reference-get-video-status
    const statusResponse = await fetch(
        'https://open.tiktokapis.com/v2/post/publish/status/fetch/',
      {
          method: 'POST',
        headers: {
          'Authorization': `Bearer ${account.accessToken}`,
            'Content-Type': 'application/json; charset=UTF-8',
          },
          body: JSON.stringify({
            publish_id: publishId,
          }),
        }
      );

      // Handle 400 errors (invalid_publish_id or token_not_authorized)
      if (statusResponse.status === 400) {
        // error-reporting: log-only — the body of a non-OK response may not be
        // JSON; the empty object feeds the message fallback below
        const errorData = await statusResponse.json().catch(() => null);
        const errorCode = errorData?.error?.code;
        if (errorCode === 'invalid_publish_id') {
          console.log('Publish ID not found yet (may need more processing time). Video upload succeeded, treating as published.');
          statusCheckAvailable = false;
          uploadStatus = 'PUBLISH_COMPLETE';
          break;
        }
        // For other 400 errors, log but continue - upload succeeded
        console.log(`Status check returned 400 (${errorCode}), but upload succeeded. Continuing...`);
        break;
      }

    if (!statusResponse.ok) {
      const errorText = await statusResponse.text();
      console.error('TikTok status check failed:', errorText);
        // If status check fails but upload succeeded, assume success for direct post flow
        // This prevents marking successful posts as failed due to status API issues
        if (statusResponse.status >= 500) {
          console.log('Status check returned server error, but upload succeeded. Treating as published.');
          statusCheckAvailable = false;
          uploadStatus = 'PUBLISH_COMPLETE';
          break;
        }
        // For other errors, log but don't fail - upload succeeded
        console.log(`Status check returned ${statusResponse.status}, but upload succeeded. Continuing...`);
        break;
    }

    const statusData = await statusResponse.json();
    uploadStatus = statusData.data?.status || statusData.status;

    console.log(`TikTok upload status (attempt ${attempts}):`, uploadStatus);
      console.log('TikTok status response data:', JSON.stringify(statusData.data, null, 2));

      // Check for PUBLISH_COMPLETE status (for direct post, this means video is published)
      if (uploadStatus === 'PUBLISH_COMPLETE') {
        // Extract video ID from publicaly_available_post_id array (note: TikTok API has typo "publicaly")
        // IMPORTANT: This field is ONLY populated for PUBLIC posts after moderation completes
        // For PRIVATE posts, this field will be empty even though the video is published
        const publicPostIds = statusData.data?.publicaly_available_post_id || statusData.data?.publicly_available_post_id || [];
        
        // Also check for other possible fields that might contain video ID
        const possibleVideoId = statusData.data?.video_id || statusData.data?.post_id || statusData.video_id || statusData.post_id;
        
        if (publicPostIds && publicPostIds.length > 0) {
          // Use the first post ID (user may create multiple posts from one upload)
          videoId = String(publicPostIds[0]);
          const publishedUrl = constructPlatformUrl('tiktok', videoId, account);
      console.log(`✓ Successfully published to TikTok account: ${account.accountName}, video ID: ${videoId}`);
          return { postId: videoId, publishedUrl };
        } else if (possibleVideoId) {
          // Found video ID in other field
          videoId = String(possibleVideoId);
          const publishedUrl = constructPlatformUrl('tiktok', videoId, account);
          console.log(`✓ Successfully published to TikTok account: ${account.accountName}, video ID: ${videoId} (from alternative field)`);
          return { postId: videoId, publishedUrl };
        }
        
        // If PUBLISH_COMPLETE but no public post ID
        // This is expected for PRIVATE posts - TikTok doesn't provide video ID via status API for private posts
        // The video IS published successfully, we just can't get the URL
        console.log('Status is PUBLISH_COMPLETE but no public post ID. This is normal for PRIVATE posts.');
        console.log('Video was published successfully, but TikTok API does not provide video ID for private posts.');
        // Break and return success with publishId - video is published, just can't get URL
        break;
      } else if (uploadStatus === 'FAILED') {
        // This is a real failure from TikTok - throw error (will NOT be caught, should fail the publish)
        const failureReason = statusData.data?.fail_reason || statusData.fail_reason || 'Unknown error';
        throw new Error(`TikTok upload failed: ${failureReason}`);
      } else if (uploadStatus === 'PROCESSING_UPLOAD' || uploadStatus === 'PROCESSING_DOWNLOAD') {
        // Still processing, continue polling
        console.log(`Video still processing (${uploadStatus}), will check again...`);
      } else if (uploadStatus === 'SEND_TO_USER_INBOX') {
        // Content sent to inbox (for upload flow, not direct post)
        // For direct post, this shouldn't happen, but handle it
        console.log('Content sent to user inbox. For direct post, this is unexpected.');
        break;
      }
    }

    // If status check is not available or we exited the loop, try to get video ID
    // This handles the case where direct post publishes immediately and status endpoint doesn't exist
    if (uploadStatus === 'PUBLISH_COMPLETE' || !statusCheckAvailable) {
      // Use video ID from upload response if available
      if (fallbackVideoId) {
        videoId = fallbackVideoId;
      }
      // Otherwise, we'll return with publishId and no URL (for private posts)
    }
  } catch (error) {
    // error-reporting: log-only — on the branch that does NOT rethrow. The
    // upload already succeeded and the post IS live; only the video-id lookup
    // failed, and `publishId` is used as the fallback identifier.
    const errorMessage = error instanceof Error ? error.message : String(error);
    if (errorMessage.includes('TikTok upload failed:')) {
      // This is a real failure from TikTok - re-throw it
      throw error;
    }
    // If any other error occurs during video ID retrieval, log it but don't fail
    // The video upload succeeded, so the post IS published
    console.warn('Error retrieving video ID after successful upload:', error);
    console.warn('Video was published successfully, but video ID retrieval failed. Using publishId as fallback.');
  }

  // At this point, upload succeeded - return success regardless of video ID retrieval
  // If we have video ID, use it; otherwise use publishId
  if (!videoId) {
    console.warn('Could not retrieve video ID. Video was published successfully, but URL cannot be constructed.');
    console.warn('This is expected for PRIVATE posts - TikTok API does not provide video ID for private posts via status endpoint.');
    console.warn('publishId:', publishId, '- This is not a valid video ID for URL construction');
    // Return publishId as postId for tracking, but no URL
    // This is still a SUCCESS - the video was uploaded and published
    // For private posts, the video URL won't be available until:
    // 1. The post is made public (then publicaly_available_post_id will be populated)
    // 2. TikTok provides it via webhook (if webhooks are configured)
    return { postId: publishId };
  }
  
  const publishedUrl = constructPlatformUrl('tiktok', videoId, account);
  
  console.log(`✓ Successfully published to TikTok account: ${account.accountName}, video ID: ${videoId}`);
  
  return { postId: videoId, publishedUrl };
}

