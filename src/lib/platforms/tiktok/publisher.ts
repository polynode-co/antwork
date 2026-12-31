import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import type { ScheduledPost, SocialAccount } from '@/types/database';
import { constructPlatformUrl } from '../common/url-constructor';
import { refreshTikTokToken } from './token';
import { fetchTikTokPublishStatus } from './publish-status';
import { parseTikTokStatusJson, TIKTOK_NON_PUBLIC_PRIVACY, type StatusBody } from './post-url';
import { planTikTokChunks, TIKTOK_MAX_VIDEO_BYTES } from './chunk-plan';
import { findMediaCountProblem, isPathMediaType, mediaCountMessage, resolveMediaContentType, extractFirebaseStorageUrl } from '../common/media-specs';
import { assertTextValidForPlatform } from '../common/text-validations';
import { checkDurationSeconds } from '../common/video-duration-check';
import { readStoredVideoDurationSeconds, readStoredVideoTrackInfo, storageRangeBody, streamedInit } from '../common/storage-stream';
import { checkVideoPicture } from '@/lib/platforms/common/video-picture-check';
import { getMediaDurationsByUrl } from '@/lib/media/media-durations';
import { MEDIA_DELETED_MESSAGE, MEDIA_NOT_IN_LIBRARY_MESSAGE, PreflightRejectionError } from '../common/error-parser';
import { mediaFileException, mediaFileLabel, mediaFileRefused } from '../common/media-file-failure';
import {
  fetchTikTokCreatorInfo,
  TIKTOK_PRIVACY_LABELS,
  type TikTokPostConfig,
} from './creator-info';
import { rememberTikTokSettings } from './last-settings';
import { isTikTokSendToApp, tiktokConfigProblems, type TikTokMediaKind } from './post-settings';
import { assertNoPendingShareHold, markPendingShareLimit, TIKTOK_PENDING_SHARE_LIMIT_MESSAGE } from './pending-share-hold';
import { prepareTikTokPhotos, TIKTOK_PHOTO_INIT_URL, tiktokPhotoInitBody, type TikTokPhoto, type TikTokPhotoChoices } from './photo-post';
import { uploadWithFreshUrlOn404, type TikTokChunkUploadResult, type TikTokUploadTarget } from './upload-retry';

const adminDb = getAdminDb();

/** TikTok access tokens live 24 hours; renew one older than 20 before using it. */
const TIKTOK_ACCESS_TOKEN_REFRESH_AFTER_MS = 20 * 60 * 60 * 1000;

/**
 * Publish to TikTok: one video, uploaded here in chunks, or a photo post of 1
 * to 35 images, which TikTok downloads itself (`photo-post.ts`).
 * Docs: https://developers.tiktok.com/doc/content-posting-api-overview/
 */

/**
 * The status/fetch body as the poll below reads it: the documented fields plus
 * the undocumented `video_id` / `post_id` it also tolerates.
 */
type PollStatusBody = StatusBody & {
  status?: string;
  fail_reason?: string;
  video_id?: string | number;
  post_id?: string | number;
  data?: StatusBody['data'] & { video_id?: string | number; post_id?: string | number };
};

/** What a TikTok publish answers: the published post, or one sent to the creator's TikTok app. */
export type TikTokPublishOutcome =
  | { postId?: string; publishedUrl?: string; publishId?: string; processing?: true; sentToApp?: undefined }
  | { sentToApp: true; publishId: string };

/** How many 5-second status reads the inbox flow waits for TikTok to confirm the notification went out. */
const SEND_TO_APP_MAX_POLLS = 12;

/**
 * After an inbox upload: wait for TikTok to say the notification went out
 * (`SEND_TO_USER_INBOX`), or that the media failed its checks (`FAILED`,
 * thrown as the Direct Post path throws it). TikTok has the video, or the
 * photos' links, either way, so a status read that fails or a slow answer
 * still reads as sent: TikTok notifies the creator once it has processed them.
 */
async function confirmSentToApp(account: SocialAccount, publishId: string): Promise<TikTokPublishOutcome> {
  for (let attempt = 0; attempt < SEND_TO_APP_MAX_POLLS; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    let status;
    try {
      status = await fetchTikTokPublishStatus(account, publishId);
    } catch (error) {
      // error-reporting: log-only — the video is uploaded; this read only
      // confirms the notification, and TikTok sends it without us asking
      console.warn('TikTok status read after an inbox upload failed:', error instanceof Error ? error.message : error);
      break;
    }
    if (status.status === 'FAILED') throw new Error(`TikTok upload failed: ${status.failReason || 'Unknown error'}`);
    // Posted already (`PUBLISH_COMPLETE`) still reads as sent: the creator
    // posted it in the app, and the refresh that follows it moves it on.
    if (status.status === 'SEND_TO_USER_INBOX' || status.status === 'PUBLISH_COMPLETE') break;
  }
  console.log(`✓ Sent to the TikTok app of account: ${account.accountName}, publish id: ${publishId}`);
  return { sentToApp: true, publishId };
}

/** The error for a refused `init` call, video or photo. An expired token is renewed, or the account marked for reconnection. */
async function initRefusal(account: SocialAccount, response: Response, sendToApp: boolean): Promise<Error> {
  const errorText = await response.text();
  console.error('TikTok upload initialization failed:', {
    status: response.status,
    statusText: response.statusText,
    error: errorText,
  });

  // TikTok holds at most 5 posts waiting in a creator's app per 24 hours.
  // Nothing was uploaded, and a retry before they post or delete one
  // meets the same answer. Marked here, before anything else is written, so
  // the account's other posts stop as soon as possible.
  if (sendToApp && errorText.includes('spam_risk_too_many_pending_share')) {
    await markPendingShareLimit(account.id);
    return new PreflightRejectionError(TIKTOK_PENDING_SHARE_LIMIT_MESSAGE);
  }

  // Check for expired token error
  if (response.status === 401 || response.status === 403) {
    const errorTextLower = errorText.toLowerCase();
    if (errorTextLower.includes('token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid'))) {
      // Try to refresh token before marking as needing reconnection
      if (account.refreshToken) {
        try {
          console.log('TikTok token expired, attempting refresh...');
          await refreshTikTokToken(account);
          // Retried at a higher level, with the new token.
          return new Error('TikTok token was refreshed, please retry the request');
        } catch (refreshError) {
          // error-reporting: log-only — falling through marks the account
          // inactive just below, which is the product outcome that tells the
          // user to reconnect.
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

      return new Error('TikTok access token has expired. Please reconnect your TikTok account in Settings > Social Connections.');
    }
  }

  return new Error(`TikTok API error (${response.status}): ${errorText}`);
}

/** Hand TikTok a photo post: the converted copies' links, the caption and the choices. Answers its publish id. */
async function initPhotoPost(
  account: SocialAccount,
  photos: TikTokPhoto[],
  caption: string,
  choices: TikTokPhotoChoices | null
): Promise<string> {
  const links = await prepareTikTokPhotos(photos);
  // Last thing before the call, as for a video.
  if (!choices) await assertNoPendingShareHold(account.id);
  const response = await fetch(TIKTOK_PHOTO_INIT_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${account.accessToken}`,
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: JSON.stringify(tiktokPhotoInitBody(links, caption, choices)),
  });
  if (!response.ok) throw await initRefusal(account, response, !choices);
  const data = await response.json();
  const publishId = data.data?.publish_id;
  if (!publishId) throw new Error('TikTok did not return a publish ID');
  console.log('TikTok photo post initialized:', { publishId, photos: links.length });
  return publishId;
}

export async function publishToTikTok(account: SocialAccount, post: ScheduledPost): Promise<TikTokPublishOutcome> {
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

  // Sent to the creator's TikTok app to finish there (TikTok's "upload to
  // inbox" flow): a video goes alone, photos with their caption, and the
  // creator adds the sound, audience and every other choice in the app
  // (`TIKTOK_SEND_TO_APP`).
  const sendToApp = isTikTokSendToApp(accountMetadata);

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
  // Not for a video sent to the app: none of its answers applies there.
  const creatorInfo = sendToApp ? null : await fetchTikTokCreatorInfo(account);

  // The same rules every surface checks before dispatch (`post-settings.ts`),
  // now against creator info fetched seconds before the upload: an audience
  // chosen and still offered, branded content not private. Deliberately no
  // default for the audience: TikTok makes the creator choose, every time.
  const problems = creatorInfo ? tiktokConfigProblems(accountMetadata, creatorInfo) : [];
  if (creatorInfo && problems.length) {
    const offered = creatorInfo.privacyLevelOptions.map(o => TIKTOK_PRIVACY_LABELS[o] || o).join(', ');
    throw new Error(
      problems.map(p => p.message).join(' ') +
      (problems.some(p => p.code === 'privacy_required' || p.code === 'privacy_not_offered')
        ? ` Open the post and pick one of: ${offered}.`
        : '')
    );
  }
  const privacyLevel = accountMetadata.privacyLevel as string;

  // Respect what the creator has switched off in their own settings. Sending
  // `disable_comment: false` for a creator who has comments off is a request
  // TikTok refuses.
  const disableComment = !!creatorInfo?.commentDisabled || !allowComments;
  const disableDuet = !!creatorInfo?.duetDisabled || !allowDuet;
  const disableStitch = !!creatorInfo?.stitchDisabled || !allowStitch;

  console.log('TikTok post configuration:', {
    sendToApp,
    privacyLevel,
    disableComment,
    disableDuet,
    disableStitch,
    brandedContent,
    brandOrganic,
    aiGenerated,
    maxDurationSec: creatorInfo?.maxVideoPostDurationSec ?? null,
  });

  if (!post.content?.mediaUrls || post.content.mediaUrls.length === 0) {
    throw new Error('TikTok requires a video or photos. Please add a video, or 1 to 35 images, to your post.');
  }

  // Find the first video file, or every photo when there is no video
  const photos: TikTokPhoto[] = [];
  let videoPath: string | null = null;
  let videoContentType: string = 'video/mp4';
  let videoSize = 0;
  let videoMediaUrl: string | null = null;

  // A file that cannot be read stops the publish: it used to be skipped for
  // the next video in the post, which then went out in its place (#3556,
  // `media-file-failure.ts`). TikTok takes one video or photos, never both.
  const mediaUrls = post.content.mediaUrls;
  for (const [index, mediaUrl] of mediaUrls.entries()) {
    const label = mediaFileLabel(mediaUrl, index, mediaUrls.length);
    try {
      // Extract Firebase Storage URL (handles both direct URLs and proxy URLs)
      const firebaseStorageUrl = extractFirebaseStorageUrl(mediaUrl);
      // Extract the path from the Firebase Storage URL
      const pathMatch = firebaseStorageUrl?.match(/\/o\/(.+?)\?/);
      if (!pathMatch || !pathMatch[1]) {
        console.warn(`Invalid Firebase Storage URL format: ${mediaUrl}`);
        throw new PreflightRejectionError(MEDIA_NOT_IN_LIBRARY_MESSAGE);
      }

      const path = decodeURIComponent(pathMatch[1]);

      // Download from Firebase Storage to verify it exists and get metadata
      const bucket = getAdminStorage().bucket();
      const file = bucket.file(path);

      const [exists] = await file.exists();
      if (!exists) {
        console.warn(`File not found in storage: ${path}`);
        throw new PreflightRejectionError(MEDIA_DELETED_MESSAGE);
      }

      // Get metadata to check content type (files may not have extensions)
      const [metadata] = await file.getMetadata();
      
      // Check if this is a video file using both path detection and metadata contentType
      const isVideoFromPath = isPathMediaType(path, 'video');
      const isVideoFromContentType = metadata.contentType?.startsWith('video/') ?? false;
      const isVideo = isVideoFromPath || isVideoFromContentType;
      
      if (!isVideo) {
        if (!isPathMediaType(path, 'image') && !metadata.contentType?.startsWith('image/')) {
          throw mediaFileRefused('TikTok', label, 'TikTok takes one video, or photos');
        }
        photos.push({ path, label });
        continue;
      }

      // Use the first video file found
      if (videoPath) continue;
      const extension = path.split('.').pop();
      videoPath = path;
      videoContentType = resolveMediaContentType(metadata.contentType, extension, true);
      videoSize = Number(metadata.size ?? 0);
      videoMediaUrl = mediaUrl;
    } catch (error) {
      // error-reporting: log-only — rethrown to the publish route, which
      // classifies and reports it; nothing has been uploaded yet
      console.error(`Error checking media file ${mediaUrl}:`, error);
      throw mediaFileException('TikTok', label, error);
    }
  }

  if (videoPath && photos.length) {
    throw new PreflightRejectionError('TikTok takes one video or photos in a post, not both. Remove the video or the photos, then publish again.');
  }
  if (!videoPath) {
    const tooMany = findMediaCountProblem('tiktok', photos.length);
    if (tooMany) throw new PreflightRejectionError(mediaCountMessage('tiktok', tooMany));
    const publishId = await initPhotoPost(
      account,
      photos,
      postText,
      sendToApp ? null : { privacyLevel, disableComment, brandedContent, brandOrganic, aiGenerated }
    );
    if (sendToApp) return confirmSentToApp(account, publishId);
    await rememberTikTokSettings(account.id, accountMetadata, 'photo');
    return awaitTikTokPost(account, publishId, { privacyLevel, mediaKind: 'photo' });
  }

  console.log('Found video file:', { videoPath, videoContentType });

  // Streamed from storage, never downloaded whole: a few videos held in
  // memory at once can exhaust the instance (see `storage-stream.ts`).
  const file = getAdminStorage().bucket().file(videoPath);
  console.log('Video to upload:', { path: videoPath, size: videoSize, contentType: videoContentType });

  // TikTok's cap is per creator, not per app — creator_info returns the real
  // number for this account, and it is often well below the API's own 10
  // minutes. Checked before the upload so an over-length video costs one
  // message rather than a full transfer and a rejection. The length stored at
  // upload comes first; otherwise only the file's `moov` box is read.
  const known = videoMediaUrl && post.workspaceId ? await getMediaDurationsByUrl(post.workspaceId, [videoMediaUrl]) : null;
  const durationSeconds =
    (videoMediaUrl ? known?.get(videoMediaUrl) : undefined) ?? (await readStoredVideoDurationSeconds(file, videoSize));
  const durationError =
    durationSeconds === null
      ? null
      : checkDurationSeconds('tiktok', durationSeconds, {
          // A video sent to the app is held to TikTok's own cap: the
          // creator's Direct Post cap was not asked for.
          overrideMaxSeconds: creatorInfo?.maxVideoPostDurationSec,
          displayName: 'TikTok',
        });
  if (durationError) {
    throw new PreflightRejectionError(durationError);
  }

  // Frame rate and resolution, which TikTok otherwise refuses only after the
  // whole upload (`frame_rate_check_failed`, `picture_size_check_failed`).
  // Schedule and publish already ask this (`post-readiness.ts`); here it
  // covers a post scheduled before that check existed. Unknown never blocks.
  const pictureProblem = checkVideoPicture('tiktok', await readStoredVideoTrackInfo(file, videoSize));
  if (pictureProblem) {
    throw new PreflightRejectionError(pictureProblem.message);
  }

  if (videoSize > TIKTOK_MAX_VIDEO_BYTES) {
    throw new PreflightRejectionError('TikTok accepts videos up to 4 GB. Use a smaller file.');
  }
  // Over 64 MB a video must go up in several chunks; see chunk-plan.ts.
  const chunkPlan = planTikTokChunks(videoSize);

  // TikTok Content Posting API v2
  // Step 1: Initialize upload to get upload URL. A function, because a 404 on
  // the upload URL is retried once with a fresh init (upload-retry.ts).
  // Docs: https://developers.tiktok.com/doc/content-posting-api-v2-init-upload/
  const sourceInfo = {
    source: 'FILE_UPLOAD',
    // Sized from the downloaded bytes, never from stored metadata.
    video_size: chunkPlan.videoSize,
    chunk_size: chunkPlan.chunkSize,
    total_chunk_count: chunkPlan.totalChunkCount,
  };
  const initUpload = async (): Promise<TikTokUploadTarget> => {
    // Last thing before the call, so a refusal another post of the same batch
    // met while this one was being prepared still counts.
    if (sendToApp) await assertNoPendingShareHold(account.id);
    const initUploadResponse = await fetch(
      // The inbox endpoint (`video.upload`) takes the video alone: no
      // `post_info`, so no caption or choices.
      // https://developers.tiktok.com/doc/content-posting-api-reference-upload-video
      sendToApp
        ? 'https://open.tiktokapis.com/v2/post/publish/inbox/video/init/'
        : 'https://open.tiktokapis.com/v2/post/publish/video/init/',
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${account.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(sendToApp ? { source_info: sourceInfo } : {
          source_info: sourceInfo,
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

    if (!initUploadResponse.ok) throw await initRefusal(account, initUploadResponse, sendToApp);

    const initData = await initUploadResponse.json();
    const uploadUrl = initData.data?.upload_url || initData.upload_url;
    const publishId = initData.data?.publish_id || initData.publish_id;

    if (!uploadUrl || !publishId) {
      throw new Error('TikTok did not return upload URL or publish ID');
    }

    console.log('TikTok upload initialized:', { uploadUrl, publishId });
    return { uploadUrl, publishId };
  };

  // Step 2: Upload the video, one PUT per chunk, in order. Each carries
  // Content-Range: bytes {FIRST_BYTE}-{LAST_BYTE}/{TOTAL_BYTE_LENGTH}.
  // TikTok answers 206 for a partial chunk and 201 once the last one lands.
  // Docs: https://developers.tiktok.com/doc/content-posting-api-media-transfer-guide
  const uploadChunks = async (uploadUrl: string): Promise<TikTokChunkUploadResult> => {
    let response: Response | null = null;
    for (const chunk of chunkPlan.chunks) {
      // This chunk's bytes, streamed from storage.
      response = await fetch(
        uploadUrl,
        streamedInit({
          method: 'PUT',
          headers: {
            'Content-Type': videoContentType,
            'Content-Length': chunk.length.toString(),
            'Content-Range': chunk.contentRange,
          },
          body: storageRangeBody(file, chunk.start, chunk.end),
        })
      );

      if (!response.ok) {
        const errorText = await response.text();
        console.error('TikTok video upload failed:', {
          status: response.status,
          statusText: response.statusText,
          contentRange: chunk.contentRange,
          totalChunkCount: chunkPlan.totalChunkCount,
          error: errorText,
        });
        return { ok: false, status: response.status, errorText };
      }
    }
    if (!response) {
      throw new Error('TikTok upload plan had no chunks');
    }
    return { ok: true, response };
  };

  const { publishId, response: uploadResponse } = await uploadWithFreshUrlOn404(initUpload, uploadChunks);
  if (sendToApp) return confirmSentToApp(account, publishId);
  // TikTok took the post with these answers: the next post on this account
  // offers them in one tap (the composer's own posts included).
  await rememberTikTokSettings(account.id, accountMetadata, 'video');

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
  return awaitTikTokPost(account, publishId, { privacyLevel, mediaKind: 'video', videoIdFromUpload });
}

/**
 * Step 3, for a video or a photo post: poll TikTok until it has the post's id,
 * refuses it, or five minutes pass. TikTok downloads photos only after the init
 * call, so a status read that fails says nothing about them: such a photo post
 * is `processing`, and the metrics refresh asks again.
 */
async function awaitTikTokPost(
  account: SocialAccount,
  publishId: string,
  { privacyLevel, mediaKind, videoIdFromUpload = null }: { privacyLevel: string; mediaKind: TikTokMediaKind; videoIdFromUpload?: string | null }
): Promise<TikTokPublishOutcome> {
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
          console.log('Publish ID not found yet (may need more processing time).');
          statusCheckAvailable = false;
          if (mediaKind === 'video') uploadStatus = 'PUBLISH_COMPLETE';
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
          console.log('Status check returned server error after TikTok took the post.');
          statusCheckAvailable = false;
          if (mediaKind === 'video') uploadStatus = 'PUBLISH_COMPLETE';
          break;
        }
        // For other errors, log but don't fail - upload succeeded
        console.log(`Status check returned ${statusResponse.status}, but upload succeeded. Continuing...`);
        break;
    }

    // Not `.json()`: the video id is an int64 that a JS number rounds.
    const statusData = parseTikTokStatusJson(await statusResponse.text()) as PollStatusBody;
    uploadStatus = statusData.data?.status || statusData.status || null;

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
          return { postId: videoId, publishedUrl, publishId };
        } else if (possibleVideoId) {
          // Found video ID in other field
          videoId = String(possibleVideoId);
          const publishedUrl = constructPlatformUrl('tiktok', videoId, account);
          console.log(`✓ Successfully published to TikTok account: ${account.accountName}, video ID: ${videoId} (from alternative field)`);
          return { postId: videoId, publishedUrl, publishId };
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
      if (videoIdFromUpload) {
        videoId = videoIdFromUpload;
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
    // `publishId` is stored on its own so the metrics refresh can swap postId
    // for the video id later, if TikTok ever publishes one (public posts only).
    // A public one is still being processed or reviewed by TikTok: it says so
    // (`isTikTokProcessing`) until that refresh finds its video id. So does
    // one of any audience that TikTok had not finished taking
    // (`PUBLISH_COMPLETE` never came) when the polling above ended: the
    // refresh asks again, and fails the post if TikTok refuses the video or
    // never finishes it (`tiktokProcessingOutcome`).
    const tiktokTookIt = uploadStatus === 'PUBLISH_COMPLETE';
    return {
      postId: publishId,
      publishId,
      ...(tiktokTookIt && TIKTOK_NON_PUBLIC_PRIVACY.has(privacyLevel) ? {} : { processing: true as const }),
    };
  }
  
  const publishedUrl = constructPlatformUrl('tiktok', videoId, account);
  
  console.log(`✓ Successfully published to TikTok account: ${account.accountName}, video ID: ${videoId}`);
  
  return { postId: videoId, publishedUrl, publishId };
}

