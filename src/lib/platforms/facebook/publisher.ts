import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import type { ScheduledPost, SocialAccount } from '@/types/database';
import { constructPlatformUrl } from '../common/url-constructor';
import {
  resolveMediaContentType,
  ensureMediaFileName,
  isPathMediaType,
  extractFirebaseStorageUrl,
  findMediaMixProblemForUrls,
  mediaMixMessage,
} from '../common/media-specs';
import { adaptImageForPlatform } from '../common/image-processor';
import { MEDIA_DELETED_MESSAGE, PreflightRejectionError } from '../common/error-parser';
import { streamedInit, streamedMultipart } from '../common/storage-stream';
import { facebookPublishType, publishFacebookStory, storyMediaCountError, type StoryMedia } from './story';

const adminDb = getAdminDb();

/**
 * Publish to Facebook Page
 */
export async function publishToFacebook(account: SocialAccount, post: ScheduledPost): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  console.log('Publishing to Facebook:', {
    accountName: account.accountName,
    accountId: account.accountId,
    accountType: account.accountType,
    hasAccessToken: !!account.accessToken,
    contentLength: post.content?.text?.length || 0
  });

  if (!account.accessToken) {
    console.error('No access token for Facebook account:', account.accountName);
    throw new Error(`No Facebook access token found for account: ${account.accountName}`);
  }

  // Feed or Story, from the per-account setting the composer writes.
  const publishType = facebookPublishType(post.platformMetadata, account.id);

  if (publishType === 'story') {
    // A story is one photo or one video and shows no text (the API takes
    // none), so text is not required here and is not sent.
    const mediaUrls = post.content?.mediaUrls ?? [];
    const countError = storyMediaCountError(mediaUrls.length);
    if (countError) throw new PreflightRejectionError(countError);
    const media = await downloadStoryMedia(mediaUrls[0]);
    return publishFacebookStory(account, media);
  }

  const postText = post.content?.text?.trim();
  if (!postText) {
    throw new Error('Post text is required for Facebook');
  }

  // A feed post is photos (attached_media on /feed) or one video (/videos),
  // never both. The loop below publishes the first video and returns, so a
  // mixed post used to go out as the video alone with its photos dropped and
  // no error. The composer, posts/create and the MCP guards refuse this
  // already; this is the backstop for a post that reached here anyway.
  const mix = findMediaMixProblemForUrls('facebook', post.content?.mediaUrls ?? []);
  if (mix) throw new PreflightRejectionError(mediaMixMessage('facebook', mix));

  // Process media if available: photos, or a single video
  const photoIds: string[] = []; // Collect all photo IDs for carousel support
  let videoId: string | null = null;
  let videoPublished = false; // Track if we've already published a video
  // Track per-attachment failures so we can surface them when EVERY attached
  // media file fails to upload (the 2026-05-20 X video-413 incident showed up
  // here as "tweet went out without video" — same silent fall-through pattern).
  const mediaErrors: string[] = [];
  let mediaDeleted = false;
  if (post.content?.mediaUrls && post.content.mediaUrls.length > 0) {
    // Process all media files (prioritize video over image)
    for (const mediaUrl of post.content.mediaUrls) {
      try {
        // Extract Firebase Storage URL (handles both direct URLs and proxy URLs)
        const firebaseStorageUrl = extractFirebaseStorageUrl(mediaUrl);
        if (!firebaseStorageUrl) {
          mediaErrors.push(`Invalid media URL: ${mediaUrl}`);
          continue;
        }

        // Extract the path from the Firebase Storage URL
        const pathMatch = firebaseStorageUrl.match(/\/o\/(.+?)\?/);
        if (!pathMatch || !pathMatch[1]) {
          mediaErrors.push(`Invalid Firebase Storage URL: ${firebaseStorageUrl}`);
          continue;
        }

        const path = decodeURIComponent(pathMatch[1]);
        const lastSegment = path.split('/').pop() || '';
        const isImage = isPathMediaType(path, 'image');
        const isVideo = isPathMediaType(path, 'video');
        const originalFileName = lastSegment || (isVideo ? 'video-upload' : 'image-upload');

        if (!isImage && !isVideo) {
          mediaErrors.push(`Unsupported file type for Facebook: ${path}`);
          continue;
        }

        const bucket = getAdminStorage().bucket();
        const file = bucket.file(path);

        const [exists] = await file.exists();
        if (!exists) {
          mediaErrors.push(`File not found in storage: ${path}`);
          mediaDeleted = true;
          continue;
        }

        const [metadata] = await file.getMetadata();
        const extension = originalFileName.includes('.') ? originalFileName.split('.').pop()?.toLowerCase() : undefined;
        let contentType = resolveMediaContentType(metadata.contentType, extension, isVideo);
        const safeFileName = ensureMediaFileName(originalFileName, extension, isVideo);

        if (isVideo) {
          // Step 1: Upload and publish video as Reel directly to Facebook
          // Facebook Pages don't support /reels endpoint, so we use /videos which auto-converts to Reels.
          // The same multipart fields as before, with the video streamed from
          // storage rather than held in memory three times over (see
          // `storage-stream.ts`).
          const multipart = streamedMultipart(
            {
              access_token: account.accessToken,
              published: 'true', // Publish directly
              description: postText, // Post text as description
              // Also include message parameter (some Facebook API versions prefer this)
              ...(postText ? { message: postText } : {}),
            },
            { name: 'source', filename: safeFileName, contentType, size: Number(metadata.size ?? 0), file }
          );

          // Try /videos endpoint (Facebook Pages auto-convert videos to Reels)
          const videoUploadResponse = await fetch(
            `https://graph.facebook.com/v21.0/${account.accountId}/videos`,
            streamedInit({ method: 'POST', headers: multipart.headers, body: multipart.body })
          );

          if (videoUploadResponse.ok) {
            const videoData = await videoUploadResponse.json();
            console.log('Facebook video upload response (will be converted to Reel):', JSON.stringify(videoData, null, 2));
            videoId = videoData.id || videoData.video_id || videoData.post_id;
            if (!videoId) {
              console.error('Facebook video upload succeeded but no ID returned:', videoData);
              throw new Error('Facebook video upload succeeded but no post ID was returned');
            }
            videoPublished = true;
            console.log('✓ Facebook video uploaded and published successfully (as Reel):', videoId);
            // For videos, we return immediately since the video is already published
            const publishedUrl = videoId ? constructPlatformUrl('facebook', videoId, account) : undefined;
            return { postId: videoId, publishedUrl };
          } else {
            const errorText = await videoUploadResponse.text();
            let errorJson = null;
            try {
              errorJson = JSON.parse(errorText);
            } catch {
              // error-reporting: log-only — probes a body that may not be JSON;
              // the raw text is used instead
              // Not JSON, use text as-is
            }
            console.error('Facebook video upload error:', {
              status: videoUploadResponse.status,
              statusText: videoUploadResponse.statusText,
              error: errorText,
              errorJson
            });
            // Don't continue - throw error so we know video upload failed
            throw new Error(`Facebook video upload failed (${videoUploadResponse.status}): ${errorText}`);
          }
        }

        // Photos: downloaded, adapted to Facebook's limits, then uploaded.
        let [fileBuffer] = await file.download();

        // Adapt image for platform (resize/convert/compress) — skip videos
        if (isImage && !isVideo) {
          const adapted = await adaptImageForPlatform(fileBuffer, 'facebook', contentType);
          if (adapted.wasProcessed) {
            fileBuffer = adapted.buffer;
            contentType = adapted.contentType;
            console.log(`✓ Image adapted for Facebook: ${fileBuffer.length} bytes, ${contentType}`);
          }
        }

        // Convert Buffer to ArrayBuffer
        const arrayBuffer = fileBuffer.buffer.slice(
          fileBuffer.byteOffset,
          fileBuffer.byteOffset + fileBuffer.byteLength
        ) as ArrayBuffer;

        if (isImage) {
          // Step 1: Upload photo to Facebook
          const formData = new FormData();
          formData.append('source', new Blob([arrayBuffer], { type: contentType }), safeFileName);
          formData.append('access_token', account.accessToken);
          formData.append('published', 'false'); // Don't publish yet, we'll use it in the post

          const photoUploadResponse = await fetch(
            `https://graph.facebook.com/v21.0/${account.accountId}/photos`,
            {
              method: 'POST',
              body: formData
            }
          );

          if (photoUploadResponse.ok) {
            const photoData = await photoUploadResponse.json();
            const uploadedPhotoId = photoData.id;
            if (uploadedPhotoId) {
              photoIds.push(uploadedPhotoId);
              console.log('✓ Facebook photo uploaded successfully:', uploadedPhotoId, `(${photoIds.length}/${post.content.mediaUrls.length})`);
            }
            // Don't break here - continue to process all images for carousel
          } else {
            const errorText = await photoUploadResponse.text();
            console.error('Facebook photo upload error:', errorText);
            mediaErrors.push(`Facebook photo upload failed (${photoUploadResponse.status}): ${errorText}`);
            continue;
          }
        }
      } catch (error) {
        // error-reporting: log-only — per-item media failure; it is collected
        // into mediaErrors and surfaced to the user, and the top-level publish
        // outcome is tiered in the publish route
        console.error(`Error processing media file ${mediaUrl} for Facebook:`, error);
        mediaErrors.push(error instanceof Error ? error.message : String(error));
        continue;
      }
    }
  }

  // Refuse to fall through to a text-only post when the user attached media
  // and none of it made it. Videos that succeed already return early above,
  // so reaching this point with photoIds empty + no video published means
  // every attachment failed.
  if (
    post.content?.mediaUrls &&
    post.content.mediaUrls.length > 0 &&
    photoIds.length === 0 &&
    !videoPublished
  ) {
    if (mediaDeleted) throw new PreflightRejectionError(MEDIA_DELETED_MESSAGE);
    const detail = mediaErrors.length > 0 ? mediaErrors.join('; ') : 'Unknown media upload error';
    throw new Error(
      `Facebook publish aborted — all ${post.content.mediaUrls.length} attached media file(s) failed to upload: ${detail}`,
    );
  }

  // Publish to Facebook Page using the Graph API
  // All Facebook accounts are now pages only
  // Note: Videos are already published directly above, so this only handles text-only posts or posts with photos
  if (videoPublished) {
    // Video was already published, should have returned earlier
    // This is a safety check in case we somehow reach here
    console.warn('Video was already published but reached feed post creation - this should not happen');
    return undefined;
  }
  
  // Timeline only: stories returned above through the Page Stories API.
  const endpoint = `https://graph.facebook.com/v21.0/${account.accountId}/feed`;

  interface FacebookPayload {
    message: string;
    access_token: string;
    attached_media?: Array<{ media_fbid: string }>;
  }
  
  const payload: FacebookPayload = {
    message: postText,
    access_token: account.accessToken
  };

  // Attach photos if available (videos are handled separately above)
  // Facebook supports carousel posts with multiple images via attached_media array
  if (photoIds.length > 0) {
    // Attach all uploaded photos to create a carousel post
    payload.attached_media = photoIds.map(photoId => ({ media_fbid: photoId }));
    console.log(`Attaching ${photoIds.length} photo(s) to Facebook ${publishType} as ${photoIds.length > 1 ? 'carousel' : 'single image'}`);
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error('Facebook API error:', {
      status: response.status,
      statusText: response.statusText,
      error: errorText,
      accountName: account.accountName,
      accountType: account.accountType
    });
    
    if (response.status === 401 || response.status === 403) {
      const errorTextLower = errorText.toLowerCase();
      // Check for expired token error
      if (errorTextLower.includes('token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid') || errorTextLower.includes('session'))) {
        // Mark account as needing reconnection
        const accountRef = adminDb.collection('social_accounts').doc(account.id);
        await accountRef.update({
          isActive: false,
          accessToken: FieldValue.delete(),
          expiresAt: FieldValue.delete(),
        });
        
        throw new Error('Facebook access token has expired. Please reconnect your Facebook account in Settings > Social Connections.');
      }
      throw new Error(`Facebook API auth error (${response.status}): token may be expired or missing permissions. ${errorText}`);
    }
    throw new Error(`Facebook API error (${response.status}): ${errorText}`);
  }

  const data = await response.json();
  const postId = data.id;
  const publishedUrl = postId ? constructPlatformUrl('facebook', postId, account) : undefined;
  
  console.log(`✓ Successfully published to Facebook page: ${account.accountName}, post ID: ${postId || ''}`);
  
  return postId ? { postId, publishedUrl } : undefined;
}

/**
 * Fetch a story's single attachment from Firebase Storage.
 *
 * Unreadable media is a preflight refusal: the file is gone or is not a photo
 * or video, and no retry changes that.
 */
async function downloadStoryMedia(mediaUrl: string): Promise<StoryMedia> {
  const firebaseStorageUrl = extractFirebaseStorageUrl(mediaUrl);
  const pathMatch = firebaseStorageUrl?.match(/\/o\/(.+?)\?/);
  if (!pathMatch?.[1]) {
    throw new PreflightRejectionError('This Facebook Story\'s media could not be read. Attach the photo or video again.');
  }
  const path = decodeURIComponent(pathMatch[1]);
  const isVideo = isPathMediaType(path, 'video');
  const isImage = isPathMediaType(path, 'image');
  if (!isImage && !isVideo) {
    throw new PreflightRejectionError('A Facebook Story can only be a photo or a video.');
  }

  const file = getAdminStorage().bucket().file(path);
  const [exists] = await file.exists();
  if (!exists) {
    throw new PreflightRejectionError('This Facebook Story\'s media is no longer in your library. Attach it again.');
  }
  const [buffer] = await file.download();
  const [metadata] = await file.getMetadata();
  const originalFileName = path.split('/').pop() || (isVideo ? 'video-upload' : 'image-upload');
  const extension = originalFileName.includes('.') ? originalFileName.split('.').pop()?.toLowerCase() : undefined;
  return {
    kind: isVideo ? 'video' : 'image',
    buffer,
    contentType: resolveMediaContentType(metadata.contentType, extension, isVideo),
    fileName: ensureMediaFileName(originalFileName, extension, isVideo),
  };
}

