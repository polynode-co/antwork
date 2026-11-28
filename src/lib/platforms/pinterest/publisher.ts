import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import type { ScheduledPost, SocialAccount } from '@/types/database';
import { constructPlatformUrl } from '../common/url-constructor';
import { refreshPinterestToken, getPinterestApiBaseUrl } from './token';
import { isPathMediaType, extractFirebaseStorageUrl } from '../common/media-specs';
import { adaptAndUploadForPlatform } from '../common/image-processor';
import { assertTextValidForPlatform } from '../common/text-validations';
import { MEDIA_DELETED_MESSAGE, MEDIA_NOT_IN_LIBRARY_MESSAGE, PreflightRejectionError, isPinterestAppAccessRefused } from '../common/error-parser';
import { mediaFileException, mediaFileLabel } from '../common/media-file-failure';
import { isPinterestLink } from './link';
import { resolvePinterestBoard, NO_PINTEREST_BOARD_MESSAGE } from './boards';
import { truncateChars } from '../common/truncate';
import { streamedInit, streamedMultipart, type StoredFile } from '../common/storage-stream';

const adminDb = getAdminDb();

/**
 * Seconds into the video Pinterest takes the cover frame from when no image is
 * attached. Not 0: many videos open on a black or fade-in frame. Pinterest uses
 * the last frame when this exceeds the video's length, so short clips are fine.
 */
export const PINTEREST_COVER_KEY_FRAME_SECONDS = 1;

/**
 * The object path inside a media URL, for telling images from videos by
 * extension. A Firebase Storage URL ends in `?alt=media&token=…`, so checking
 * the raw URL never matched `.jpg`: an attached cover image was never found.
 */
function storagePath(url: string): string {
  const firebaseUrl = extractFirebaseStorageUrl(url) || url;
  const match = firebaseUrl.match(/\/o\/(.+?)(\?|$)/);
  if (match?.[1]) {
    try {
      return decodeURIComponent(match[1]);
    } catch {
      // error-reporting: log-only — a malformed escape only means the raw path
      // is used for the extension check.
      return match[1];
    }
  }
  return firebaseUrl.split('?')[0];
}

/**
 * The cover for a Pinterest video pin, as `media_source` fields.
 *
 * Pinterest will not create a video pin without a cover. An image attached to
 * the same post is unambiguously the cover the author wanted, so it wins.
 * Otherwise Pinterest picks a frame itself (`cover_image_key_frame_time`, in
 * Pinterest's v5 OpenAPI `PinMediaSourceVideoID`).
 *
 * This replaced a fallback that sent a stored base64 thumbnail as
 * `cover_image_base64`. That field does not exist (the API's is
 * `cover_image_data`), and only the removed MCP-App media picker ever stored
 * the thumbnail, so video-only pins failed with "needs a cover image".
 */
export function pinterestVideoCover(
  mediaUrls: readonly string[],
  videoUrl: string
): { cover_image_url: string } | { cover_image_key_frame_time: number } {
  const attachedImage = mediaUrls.find(url => url !== videoUrl && isPathMediaType(storagePath(url), 'image'));
  if (attachedImage) return { cover_image_url: attachedImage };
  return { cover_image_key_frame_time: PINTEREST_COVER_KEY_FRAME_SECONDS };
}

type StorageFile = ReturnType<ReturnType<ReturnType<typeof getAdminStorage>['bucket']>['file']>;

/** How long a registered video may take to upload and process before the attempt gives up. */
export const PINTEREST_MEDIA_WAIT_MS = 10 * 60 * 1000;
const PINTEREST_MEDIA_POLL_MS = 5000;

/**
 * Upload a video to Pinterest and wait until it can be pinned; returns the media_id.
 *
 * Pinterest never fetches a video from a URL. `POST /v5/media` only reserves an
 * upload: it answers with an S3 `upload_url` and `upload_parameters`, and the
 * bytes go there as a multipart POST (the parameters first, `file` last).
 * Without that upload the media stays at `registered` and no pin can use it.
 */
export async function uploadPinterestVideo(
  apiBaseUrl: string,
  accessToken: string,
  video: { file: StoredFile; size: number; contentType: string; fileName: string },
  options: { waitMs?: number; pollMs?: number } = {}
): Promise<string> {
  const registerResponse = await fetch(`${apiBaseUrl}/v5/media`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ media_type: 'video' }),
  });
  if (!registerResponse.ok) {
    const errorText = await registerResponse.text();
    throw new Error(`Pinterest video media registration failed (${registerResponse.status}): ${errorText}`);
  }
  const registered = await registerResponse.json() as {
    media_id?: string;
    upload_url?: string;
    upload_parameters?: Record<string, string>;
  };
  if (!registered.media_id || !registered.upload_url) {
    throw new Error('Pinterest media registration returned no media_id or upload_url');
  }

  // Streamed from storage into S3's POST form, fields first and the file last
  // as S3 requires, with the exact Content-Length: the video is never held in
  // memory (#2929: a large video held twice can exhaust the instance).
  const multipart = streamedMultipart(registered.upload_parameters || {}, {
    name: 'file',
    filename: video.fileName,
    contentType: video.contentType,
    size: video.size,
    file: video.file,
  });
  const uploadResponse = await fetch(
    registered.upload_url,
    streamedInit({ method: 'POST', headers: multipart.headers, body: multipart.body }),
  );
  if (!uploadResponse.ok) {
    const errorText = await uploadResponse.text();
    throw new Error(`Pinterest video upload failed (${uploadResponse.status}): ${errorText.slice(0, 300)}`);
  }
  console.log(`✓ Pinterest video uploaded (${video.size} bytes), media_id: ${registered.media_id}`);

  const waitMs = options.waitMs ?? PINTEREST_MEDIA_WAIT_MS;
  const pollMs = options.pollMs ?? PINTEREST_MEDIA_POLL_MS;
  const deadline = Date.now() + waitMs;
  let status = 'registered';
  while (Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, pollMs));
    const statusResponse = await fetch(`${apiBaseUrl}/v5/media/${registered.media_id}`, {
      headers: { 'Authorization': `Bearer ${accessToken}` },
    });
    if (!statusResponse.ok) {
      const errorText = await statusResponse.text();
      throw new Error(`Failed to check Pinterest media status (${statusResponse.status}): ${errorText}`);
    }
    const statusData = await statusResponse.json() as { status?: string; status_message?: string };
    status = statusData.status || status;
    if (status === 'succeeded') return registered.media_id;
    if (status === 'failed') {
      throw new Error(`Pinterest could not process the video: ${statusData.status_message || 'no reason given'}. Check it meets Pinterest's video requirements.`);
    }
  }
  throw new Error(`Pinterest was still processing the video after ${Math.round(waitMs / 60000)} minutes (status: ${status}).`);
}

/**
 * Publish to Pinterest
 * Pinterest API v5 requires image or video media
 */
export async function publishToPinterest(account: SocialAccount, post: ScheduledPost): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  const apiBaseUrl = getPinterestApiBaseUrl();
  
  // Check if token needs refresh
  if (account.expiresAt && account.refreshToken) {
    const expiresAt = account.expiresAt instanceof Date 
      ? account.expiresAt 
      : (account.expiresAt as unknown as { toDate?: () => Date })?.toDate?.() || null;
    
    if (expiresAt && expiresAt <= new Date(Date.now() + 5 * 60 * 1000)) { // 5 minutes buffer
      try {
        console.log(`Pinterest token expiring soon for account ${account.accountName}, refreshing...`);
        await refreshPinterestToken(account);
        console.log(`✓ Proactively refreshed Pinterest token for account ${account.accountName}`);
      } catch (refreshError) {
        // error-reporting: log-only — the 401 handler on the call below performs
        // the real refresh and marks the account for reconnection
        console.warn('Pinterest token refresh failed, will attempt publish with current token:', refreshError);
      }
    }
  }

  console.log('Publishing to Pinterest:', {
    accountName: account.accountName,
    accountId: account.accountId,
    hasAccessToken: !!account.accessToken,
    contentLength: post.content?.text?.length || 0,
    mediaCount: post.content?.mediaUrls?.length || 0
  });

  if (!account.accessToken) {
    console.error('No access token for Pinterest account:', account.accountName);
    throw new Error(`No Pinterest access token found for account: ${account.accountName}`);
  }

  const postText = post.content?.text?.trim() || '';

  // Same reasoning as the TikTok publisher: refuse rather than silently drop
  // characters. The description was being cut to 500 "for safety" against a
  // documented cap of 800, so 300 characters of a full-length pin vanished
  // without a word to anyone.
  assertTextValidForPlatform('pinterest', postText);

  // Pinterest requires an image or video - check if we have media files
  if (!post.content?.mediaUrls || post.content.mediaUrls.length === 0) {
    throw new PreflightRejectionError('Pinterest requires an image or video. Please add media to your post.');
  }

  // Find the first image or video file
  let mediaUrl: string | null = null;
  let isVideo = false;

  // A file that cannot be read stops the publish: it used to be skipped for
  // the next file in the post, which then went out in its place (#3556,
  // `media-file-failure.ts`). Files Pinterest cannot pin are still passed over.
  let videoFile: StorageFile | null = null;
  const postMediaUrls = post.content.mediaUrls;
  for (const [index, mediaUrlItem] of postMediaUrls.entries()) {
    const label = mediaFileLabel(mediaUrlItem, index, postMediaUrls.length);
    try {
      // Extract Firebase Storage URL (handles both direct URLs and proxy URLs)
      const firebaseStorageUrl = extractFirebaseStorageUrl(mediaUrlItem);
      // Extract the path from the Firebase Storage URL
      const pathMatch = firebaseStorageUrl?.match(/\/o\/(.+?)\?/);
      if (!pathMatch || !pathMatch[1]) {
        console.warn(`Invalid Firebase Storage URL format: ${mediaUrlItem}`);
        throw new PreflightRejectionError(MEDIA_NOT_IN_LIBRARY_MESSAGE);
      }

      const path = decodeURIComponent(pathMatch[1]);
      
      // Check if this is an image or video file using centralized detection
      const isImageFile = isPathMediaType(path, 'image');
      const isVideoFile = isPathMediaType(path, 'video');
      
      if (!isImageFile && !isVideoFile) {
        console.log(`Skipping unsupported file type: ${path}`);
        continue;
      }

      isVideo = isVideoFile;
      const bucket = getAdminStorage().bucket();
      const file = bucket.file(path);
      
      const [exists] = await file.exists();
      if (!exists) {
        console.warn(`File not found in storage: ${path}`);
        throw new PreflightRejectionError(MEDIA_DELETED_MESSAGE);
      }
      if (isVideoFile) videoFile = file;

      // Adapt image for platform (resize/convert/compress) — skip videos
      if (isImageFile && !isVideoFile) {
        try {
          const [fileMetadata] = await file.getMetadata();
          const fileContentType = fileMetadata.contentType || 'image/jpeg';
          const [downloadBuffer] = await file.download();
          const adapted = await adaptAndUploadForPlatform(path, 'pinterest', fileContentType, downloadBuffer);
          if (adapted.wasProcessed) {
            mediaUrl = adapted.url;
            console.log(`✓ Image adapted for Pinterest, using processed URL`);
            break; // Use first image
          }
        } catch (adaptError) {
          // error-reporting: log-only — falls back to the original image, which
          // the platform usually still accepts
          console.warn(`⚠️ Image adaptation failed for Pinterest, falling back to original:`, adaptError instanceof Error ? adaptError.message : adaptError);
        }
      }

      // Try to get signed URL first (if credentials are available)
      // For videos, use longer expiration since Pinterest needs time to download and process
      // Use v4 signing which works better with Application Default Credentials in Cloud Run
      try {
        const expirationTime = isVideo 
          ? Date.now() + 7200000 // 2 hours for videos (Pinterest needs more time)
          : Date.now() + 7200000; // 2 hours for images (Pinterest needs time to process)
        
        console.log(`Attempting to generate v4 signed URL for Pinterest ${isVideo ? 'video' : 'image'}...`);
        
        const [signedUrl] = await file.getSignedUrl({
          action: 'read',
          expires: expirationTime,
          version: 'v4',
        });
        
        mediaUrl = signedUrl;
        console.log(`✓ Generated v4 signed URL for Pinterest ${isVideo ? 'video' : 'image'} (expires in 2 hours)`);
      } catch (signError: unknown) {
        // error-reporting: log-only — falls through to the public-URL path below
        const error = signError as Error;
        const errorMessage = error?.message || String(signError);
        const isCredentialError = errorMessage.includes('client_email') || 
                                 errorMessage.includes('Cannot sign data') ||
                                 errorMessage.includes('Could not load the default credentials');
        
        if (isCredentialError) {
          console.log(`ℹ️ Signed URL generation skipped (credential issue) for Pinterest ${isVideo ? 'video' : 'image'}. Will try fallback methods.`);
        } else {
          console.warn(`⚠️ Could not generate signed URL for Pinterest ${isVideo ? 'video' : 'image'}: ${errorMessage}. Will try fallback methods.`);
        }
        // Fall through to try making file public
      }
      
      // If we don't have a signed URL, try making the file public
      if (!mediaUrl) {
        try {
          await file.makePublic();
          // Get public URL
          mediaUrl = `https://storage.googleapis.com/${bucket.name}/${encodeURIComponent(path)}`;
          console.log(`Made Pinterest ${isVideo ? 'video' : 'image'} file public, using public URL`);
        } catch (publicError: unknown) {
          // error-reporting: log-only — falls through to the signed-URL path; one
          // of the two works in every bucket config
          // Check if it's a uniform bucket-level access error
          const errorMessage = publicError instanceof Error ? publicError.message : String(publicError);
          if (errorMessage.includes('uniform bucket-level access')) {
            console.warn(`Cannot make Pinterest ${isVideo ? 'video' : 'image'} file public (uniform bucket-level access enabled). Using original URL.`);
            // Use original URL - it may work if the file has public read access or valid tokens
            mediaUrl = mediaUrlItem;
          } else {
            console.error(`Could not make Pinterest ${isVideo ? 'video' : 'image'} file public: ${publicError}`);
            // Last resort: use original URL (might work if token is valid)
            mediaUrl = mediaUrlItem;
          }
        }
      }
      
      break; // Use first image or video
    } catch (error) {
      // error-reporting: log-only — rethrown to the publish route, which
      // classifies and reports it; nothing has been pinned yet
      console.error(`Error processing media file ${mediaUrlItem}:`, error);
      throw mediaFileException('Pinterest', label, error);
    }
  }

  if (!mediaUrl) {
    throw new Error('No image or video file found in post media. Pinterest requires an image or video to create a pin.');
  }

  console.log(`Found ${isVideo ? 'video' : 'image'} for Pinterest pin:`, { mediaUrl: mediaUrl.substring(0, 100) + '...' });

  let mediaId: string | undefined;
  if (isVideo) {
    if (!videoFile) throw new Error('Pinterest video file handle missing after media lookup');
    const [videoMetadata] = await videoFile.getMetadata();
    mediaId = await uploadPinterestVideo(apiBaseUrl, account.accessToken, {
      file: videoFile,
      size: Number(videoMetadata.size) || 0,
      contentType: videoMetadata.contentType || 'video/mp4',
      fileName: videoFile.name.split('/').pop() || 'video.mp4',
    });
  }

  // Pinterest API v5 - Create Pin
  // Docs: https://developers.pinterest.com/docs/api/v5/#operation/pins/create
  // board_id comes from the composer's picker, else the account's first board.
  let pinTitle: string | undefined;
  let pinLink: string | undefined;
  if (post.platformMetadata && typeof post.platformMetadata === 'object') {
    const metadata = post.platformMetadata as Record<string, { pinTitle?: string; link?: string }>;
    const accountMetadata = metadata[account.id];
    if (accountMetadata?.pinTitle) {
      pinTitle = accountMetadata.pinTitle;
      console.log('Using pin title from post platformMetadata:', pinTitle);
    }
    pinLink = accountMetadata?.link?.trim() || undefined;
  }
  // Every writer checks the link, so a bad one here is a stale or hand-edited
  // document. Refuse it once, with the fix, rather than let Pinterest's 400
  // read as an unknown failure.
  if (pinLink && !isPinterestLink(pinLink)) {
    throw new PreflightRejectionError(
      `The pin's destination link is not a valid web address: ${pinLink.slice(0, 120)}. Fix it in the post's Pinterest settings.`
    );
  }

  // A lookup failure propagates as an ordinary error: that is Pinterest or our
  // token failing, retryable, and worth the unclassified tier if it persists.
  // An account with genuinely zero boards is not — no retry can create one —
  // so it is a pre-flight refusal with the fix in the message.
  const board = await resolvePinterestBoard(account.accessToken, post.platformMetadata, account.id);
  if (board.kind === 'no_boards') {
    throw new PreflightRejectionError(NO_PINTEREST_BOARD_MESSAGE);
  }
  const boardId = board.boardId;
  if (board.kind === 'fallback') {
    console.log(`No board chosen; using first board: ${board.boardName} (${boardId})`);
  }

  const pinData: Record<string, unknown> = {
    board_id: boardId,
    description: postText, // capped at 800 by assertTextValidForPlatform above
  };

  // Add title if provided (Pinterest API v5 supports title field)
  if (pinTitle && pinTitle.trim()) {
    pinData.title = truncateChars(pinTitle.trim(), 100); // Pinterest title limit is 100 chars
  }

  // Where a click on the pin goes. Without it a pin links to nothing, which
  // defeats the point of a pin.
  if (pinLink) {
    pinData.link = pinLink;
  }

  if (isVideo && mediaId) {
    // Pinterest rejects a video pin with no cover; see `pinterestVideoCover`.
    const cover = pinterestVideoCover(post.content?.mediaUrls || [], mediaUrl);
    pinData.media_source = {
      source_type: 'video_id',
      media_id: mediaId,
      ...cover,
    };
  } else {
    // For images, use image_url source type
    pinData.media_source = {
      source_type: 'image_url',
      url: mediaUrl,
    };
  }

  console.log('Publishing pin to Pinterest using API:', apiBaseUrl);
  const response = await fetch(`${apiBaseUrl}/v5/pins`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${account.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(pinData),
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error('Pinterest API error:', {
      status: response.status,
      statusText: response.statusText,
      error: errorText,
      accountName: account.accountName,
    });
    
    // Pinterest refusing our app, not the token (`isPinterestAppAccessRefused`):
    // before the branch below, which would deactivate a healthy account.
    if ((response.status === 401 || response.status === 403) && isPinterestAppAccessRefused(errorText)) {
      throw new Error(`Pinterest refused Antwork's app access to this account (${response.status}): ${errorText.slice(0, 300)}`);
    }

    if (response.status === 401 || response.status === 403) {
      const errorTextLower = errorText.toLowerCase();

      // Check for expired token error - try refresh first
      if (errorTextLower.includes('token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid') || errorTextLower.includes('authentication failed'))) {
        // Try to refresh token before marking as needing reconnection
        if (account.refreshToken) {
          try {
            console.log('Pinterest token expired/invalid, attempting refresh...');
            await refreshPinterestToken(account);
            // Retry the request with new token
            const retryResponse = await fetch(`${apiBaseUrl}/v5/pins`, {
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${account.accessToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify(pinData),
            });
            if (retryResponse.ok) {
              const retryData = await retryResponse.json();
              const retryPinId = retryData?.id || '';
              const retryPublishedUrl = retryPinId ? constructPlatformUrl('pinterest', retryPinId, account) : undefined;
              console.log(`✓ Successfully published to Pinterest board: ${account.accountName} (after token refresh), pin ID: ${retryPinId}`);
              return retryPinId ? { postId: retryPinId, publishedUrl: retryPublishedUrl } : undefined;
            }
          } catch (refreshError) {
            // error-reporting: log-only — the 401 handler on the call below
            // performs the real refresh and marks the account for reconnection
            console.error('Pinterest token refresh failed:', refreshError);
          }
        }
        // If refresh failed or no refresh token, mark as needing reconnection
        const accountRef = adminDb.collection('social_accounts').doc(account.id);
        await accountRef.update({
          isActive: false,
          accessToken: FieldValue.delete(),
          expiresAt: FieldValue.delete(),
        });
        
        throw new Error('Pinterest access token has expired. Please reconnect your Pinterest account in Settings > Social Connections.');
      }
      throw new Error(`Pinterest API auth error (${response.status}): token may be expired or missing permissions. ${errorText}`);
    }
    throw new Error(`Pinterest API error (${response.status}): ${errorText}`);
  }

  const data = await response.json();
  const pinId = data?.id || '';
  const publishedUrl = pinId ? constructPlatformUrl('pinterest', pinId, account) : undefined;
  
  console.log(`✓ Successfully published to Pinterest board: ${account.accountName}, pin ID: ${pinId}`);
  
  return pinId ? { postId: pinId, publishedUrl } : undefined;
}

