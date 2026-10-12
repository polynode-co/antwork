import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import type { ScheduledPost, SocialAccount } from '@/types/database';
import { constructPlatformUrl } from '../common/url-constructor';
import { refreshPinterestToken, getPinterestApiBaseUrl } from './token';
import { isPathMediaType, extractFirebaseStorageUrl } from '../common/media-specs';
import { adaptAndUploadForPlatform } from '../common/image-processor';
import { assertTextValidForPlatform } from '../common/text-validations';
import { PreflightRejectionError } from '../common/error-parser';
import { resolvePinterestBoard, NO_PINTEREST_BOARD_MESSAGE } from './boards';
import { pinLinkFor, pinLinkProblem, pinLinkProblemMessage } from './pin-link';
import { getMediaAltTextsByUrl, altTextToSend } from '@/lib/media/media-alt-text';
import { truncateChars } from '../common/truncate';

const adminDb = getAdminDb();

/**
 * Find a cover image for a Pinterest video pin.
 *
 * Pinterest will not create a video pin without one. Two sources, in order:
 *
 *  1. Another image attached to the same post. If the author attached a still
 *     alongside the video, that is unambiguously the cover they wanted.
 *  2. The `previewDataUrl` stored on the video's media doc — the first-frame
 *     thumbnail the media library extracts at upload time (ffmpeg in the agent
 *     service, or the picker client-side). Pinterest takes it as base64.
 *
 * Returns the media_source fields to merge, or null when neither exists — the
 * caller turns that into an actionable error rather than letting Pinterest
 * answer with a bare 400.
 */
async function resolvePinterestVideoCover(
  post: ScheduledPost,
  videoUrl: string
): Promise<{ cover_image_url: string } | { cover_image_base64: string; cover_image_content_type: string } | null> {
  const attachedImage = (post.content?.mediaUrls || []).find(
    url => url !== videoUrl && isPathMediaType(extractFirebaseStorageUrl(url) || url, 'image')
  );
  if (attachedImage) {
    return { cover_image_url: attachedImage };
  }

  try {
    const snap = await adminDb
      .collection('media')
      .where('workspaceId', '==', post.workspaceId)
      .where('url', '==', videoUrl)
      .limit(1)
      .get();
    const preview = snap.docs[0]?.data()?.previewDataUrl;
    if (typeof preview === 'string' && preview.startsWith('data:image/')) {
      const [header, payload] = preview.split(',', 2);
      const contentType = header.slice('data:'.length).split(';')[0];
      if (payload) {
        return { cover_image_base64: payload, cover_image_content_type: contentType };
      }
    }
  } catch (error) {
    // error-reporting: log-only — the caller throws an actionable message when
    // this returns null, which is a better answer than this lookup's failure.
    console.warn(
      'Could not read a stored thumbnail for the Pinterest video cover:',
      error instanceof Error ? error.message : error
    );
  }

  return null;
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

  // The destination link. Refused before any media work rather than dropped:
  // a pin published without the link the author set looks like it worked and
  // sends nobody anywhere. Checked here (not only in the composer) because MCP
  // and older drafts reach this path without the composer's validation bar.
  const pinLink = pinLinkFor(post.platformMetadata, account.id);
  if (pinLink) {
    const problem = pinLinkProblem(pinLink);
    if (problem) throw new PreflightRejectionError(pinLinkProblemMessage(problem));
  }

  // Pinterest requires an image or video - check if we have media files
  if (!post.content?.mediaUrls || post.content.mediaUrls.length === 0) {
    throw new Error('Pinterest requires an image or video. Please add media to your post.');
  }

  // Find the first image or video file
  let mediaUrl: string | null = null;
  // The post's own URL for the chosen file — `mediaUrl` becomes a signed or
  // adapted URL, and alt text is keyed by what the post stored.
  let sourceMediaUrl: string | null = null;
  let isVideo = false;

  for (const mediaUrlItem of post.content.mediaUrls) {
    try {
      // Extract Firebase Storage URL (handles both direct URLs and proxy URLs)
      const firebaseStorageUrl = extractFirebaseStorageUrl(mediaUrlItem);
      if (!firebaseStorageUrl) {
        console.warn(`Invalid Firebase Storage URL format: ${mediaUrlItem}`);
        continue;
      }

      // Extract the path from the Firebase Storage URL
      const pathMatch = firebaseStorageUrl.match(/\/o\/(.+?)\?/);
      if (!pathMatch || !pathMatch[1]) {
        console.warn(`Invalid Firebase Storage URL format: ${firebaseStorageUrl}`);
        continue;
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
      sourceMediaUrl = mediaUrlItem;
      const bucket = getAdminStorage().bucket();
      const file = bucket.file(path);
      
      const [exists] = await file.exists();
      if (!exists) {
        console.warn(`File not found in storage: ${path}`);
        continue;
      }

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
      // error-reporting: log-only — per-item media failure; it is collected into
      // mediaErrors and surfaced to the user, and the top-level publish outcome
      // is tiered in the publish route
      console.error(`Error processing media file ${mediaUrlItem}:`, error);
      continue;
    }
  }

  if (!mediaUrl) {
    throw new Error('No image or video file found in post media. Pinterest requires an image or video to create a pin.');
  }

  // Alt text describes an image; a video pin's cover is not what was described.
  // Checked here, before a video is registered or the pin is created.
  let altText: string | undefined;
  if (!isVideo && sourceMediaUrl) {
    const altTexts = await getMediaAltTextsByUrl(post.workspaceId, [sourceMediaUrl]);
    altText = altTextToSend('pinterest', altTexts, sourceMediaUrl);
  }

  console.log(`Found ${isVideo ? 'video' : 'image'} for Pinterest pin:`, { mediaUrl: mediaUrl.substring(0, 100) + '...' });

  // For videos, Pinterest requires a two-step process:
  // 1. Register the media upload to get a media_id
  // 2. Wait for the upload to process
  // 3. Create the pin using the media_id
  let mediaId: string | undefined;
  if (isVideo) {
    console.log('Registering video media upload with Pinterest...');
    console.log('Note: Pinterest needs to download the video from the URL. Ensure the URL is publicly accessible.');
    
    // Check if URL appears to be a Firebase Storage URL with token
    // Pinterest may have trouble accessing these URLs
    if (mediaUrl.includes('firebasestorage.googleapis.com') && mediaUrl.includes('token=')) {
      console.warn('⚠️ Using Firebase Storage URL with token. Pinterest may not be able to access this URL.');
      console.warn('Consider making the file publicly accessible or using a different storage solution for Pinterest videos.');
    }
    
    const mediaRegisterResponse = await fetch(`${apiBaseUrl}/v5/media`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${account.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        media_type: 'video',
        upload_url: mediaUrl,
      }),
    });

    if (!mediaRegisterResponse.ok) {
      const errorText = await mediaRegisterResponse.text();
      console.error('Pinterest media registration error:', {
        status: mediaRegisterResponse.status,
        statusText: mediaRegisterResponse.statusText,
        error: errorText,
      });
      throw new Error(`Pinterest video media registration failed (${mediaRegisterResponse.status}): ${errorText}`);
    }

    const mediaRegisterData = await mediaRegisterResponse.json();
    mediaId = mediaRegisterData.media_id;
    
    if (!mediaId) {
      throw new Error('Pinterest media registration succeeded but no media_id was returned');
    }

    console.log('✓ Pinterest video media registered, media_id:', mediaId);

    // Poll for media upload status until it's succeeded
    // Pinterest needs to download the video from the URL, which can take time
    // Note: The video URL must be publicly accessible for Pinterest to download it
    let status = 'registered';
    let attempts = 0;
    const maxAttempts = 120; // Wait up to 20 minutes (120 * 10 seconds)
    const pollInterval = 10000; // Check every 10 seconds (reduced frequency)
    
    console.log('Polling Pinterest for video processing status (this may take several minutes)...');
    
    while (status === 'registered' && attempts < maxAttempts) {
      await new Promise(resolve => setTimeout(resolve, pollInterval));
      attempts++;
      
      const statusResponse = await fetch(`${apiBaseUrl}/v5/media/${mediaId}`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${account.accessToken}`,
          'Content-Type': 'application/json',
        },
      });

      if (!statusResponse.ok) {
        const errorText = await statusResponse.text();
        console.error(`Pinterest media status check failed (${statusResponse.status}):`, errorText);
        throw new Error(`Failed to check Pinterest media status: ${errorText}`);
      }

      const statusData = await statusResponse.json();
      status = statusData.status;
      
      // Log progress every 6 attempts (every minute) to reduce log spam
      if (attempts % 6 === 0 || status !== 'registered') {
        const elapsedMinutes = Math.floor((attempts * pollInterval) / 60000);
        console.log(`Pinterest media status check ${attempts} (${elapsedMinutes}m elapsed): ${status}`);
        
        // Log additional details if available
        if (statusData.status_message) {
          console.log(`Status message: ${statusData.status_message}`);
        }
      }
      
      if (status === 'failed') {
        const errorMsg = statusData.status_message || 'Unknown error';
        throw new Error(`Pinterest video upload failed: ${errorMsg}. The video may not meet Pinterest requirements or the URL may not be accessible.`);
      }
    }

    if (status !== 'succeeded') {
      const elapsedMinutes = Math.floor((attempts * pollInterval) / 60000);
      throw new Error(`Pinterest video upload did not complete after ${elapsedMinutes} minutes. Status: ${status}. The video URL may not be publicly accessible, or the video may be too large. Please ensure the video URL is publicly accessible and try again.`);
    }

    console.log(`✓ Pinterest video upload succeeded after ${Math.floor((attempts * pollInterval) / 60000)} minutes, ready to create pin`);
  }

  // Pinterest API v5 - Create Pin
  // Docs: https://developers.pinterest.com/docs/api/v5/#operation/pins/create
  // board_id comes from the composer's picker, else the account's first board.
  let pinTitle: string | undefined;
  if (post.platformMetadata && typeof post.platformMetadata === 'object') {
    const metadata = post.platformMetadata as Record<string, { pinTitle?: string }>;
    const accountMetadata = metadata[account.id];
    if (accountMetadata?.pinTitle) {
      pinTitle = accountMetadata.pinTitle;
      console.log('Using pin title from post platformMetadata:', pinTitle);
    }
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

  if (pinLink) {
    pinData.link = pinLink; // validated above: http(s), ≤2048 chars
  }

  if (altText) {
    pinData.alt_text = altText; // ≤500, checked above
  }

  if (isVideo && mediaId) {
    // Pinterest rejects a video pin that carries no cover image — `media_source`
    // with `source_type: video_id` must also supply `cover_image_url` or
    // `cover_image_base64`; without one the pin is refused with a 400.
    const cover = await resolvePinterestVideoCover(post, mediaUrl);
    if (!cover) {
      throw new Error(
        'Pinterest video pins need a cover image. Attach an image to this post alongside the video, ' +
        'or re-upload the video so a thumbnail is generated for it.'
      );
    }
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

