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
import { MEDIA_DELETED_MESSAGE, MEDIA_NOT_IN_LIBRARY_MESSAGE, PreflightRejectionError } from '../common/error-parser';
import { mediaFileAnswerError, mediaFileException, mediaFileLabel, mediaFileRefused } from '../common/media-file-failure';
import { uploadFacebookVideo } from './video-upload';
import { facebookPublishType, publishFacebookStory, storyMediaCountError, type StoryMedia } from './story';
import { publishFacebookReel } from './reel';
import { reelMediaProblem } from './reel-rules';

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

  if (publishType === 'reel') {
    // One video, through the Reels API, with the text as its caption.
    const mediaUrls = post.content?.mediaUrls ?? [];
    // The count here; the kind once the file is read.
    const countError = reelMediaProblem(mediaUrls.map(() => null));
    if (countError) throw new PreflightRejectionError(countError);
    const media = await downloadStoryMedia(mediaUrls[0], 'Reel');
    if (media.kind !== 'video') throw new PreflightRejectionError(reelMediaProblem(['image']) as string);
    const entry = (post.platformMetadata as Record<string, { coverUrl?: unknown } | undefined> | undefined)?.[account.id];
    return publishFacebookReel(account, media, {
      description: post.content?.text || '',
      coverUrl: typeof entry?.coverUrl === 'string' ? entry.coverUrl : null,
    });
  }

  // A photo or video post goes out without a message (`captionOptionalWithMedia`);
  // a text-only one needs it.
  const postText = post.content?.text?.trim() || '';
  if (!postText && !(post.content?.mediaUrls?.length)) {
    throw new Error('Post text is required for Facebook');
  }

  // A feed post is photos (attached_media on /feed) or one video (/videos),
  // never both. The loop below publishes the first video and returns, so a
  // mixed post used to go out as the video alone with its photos dropped and
  // no error. The composer, posts/create and the MCP guards refuse this
  // already; this is the backstop for a post that reached here anyway.
  const mix = findMediaMixProblemForUrls('facebook', post.content?.mediaUrls ?? []);
  if (mix) throw new PreflightRejectionError(mediaMixMessage('facebook', mix));

  // Process media if available: photos, or a single video. Every attached
  // file goes through before the post is created, or nothing is posted
  // (#3556, `media-file-failure.ts`): the first file that fails throws. Photos
  // upload unpublished, so one left behind by a failure is never seen.
  const photoIds: string[] = []; // Collect all photo IDs for carousel support
  let videoId: string | null = null;
  let videoPublished = false; // Track if we've already published a video
  const mediaUrls = post.content?.mediaUrls ?? [];
  if (mediaUrls.length > 0) {
    // Process all media files (prioritize video over image)
    for (const [index, mediaUrl] of mediaUrls.entries()) {
      const label = mediaFileLabel(mediaUrl, index, mediaUrls.length);
      try {
        // Extract Firebase Storage URL (handles both direct URLs and proxy URLs)
        const firebaseStorageUrl = extractFirebaseStorageUrl(mediaUrl);
        // Extract the path from the Firebase Storage URL
        const pathMatch = firebaseStorageUrl?.match(/\/o\/(.+?)\?/);
        if (!pathMatch || !pathMatch[1]) {
          throw new PreflightRejectionError(MEDIA_NOT_IN_LIBRARY_MESSAGE);
        }

        const path = decodeURIComponent(pathMatch[1]);
        const lastSegment = path.split('/').pop() || '';
        const isImage = isPathMediaType(path, 'image');
        const isVideo = isPathMediaType(path, 'video');
        const originalFileName = lastSegment || (isVideo ? 'video-upload' : 'image-upload');

        if (!isImage && !isVideo) {
          throw mediaFileRefused('Facebook', label, 'Facebook posts take photos or one video, not this file type');
        }

        const bucket = getAdminStorage().bucket();
        const file = bucket.file(path);

        const [exists] = await file.exists();
        if (!exists) throw new PreflightRejectionError(MEDIA_DELETED_MESSAGE);

        const [metadata] = await file.getMetadata();
        const extension = originalFileName.includes('.') ? originalFileName.split('.').pop()?.toLowerCase() : undefined;
        let contentType = resolveMediaContentType(metadata.contentType, extension, isVideo);
        const safeFileName = ensureMediaFileName(originalFileName, extension, isVideo);

        if (isVideo) {
          // Chunked upload on graph-video (`video-upload.ts`): the single
          // request this replaced answered 413 for 44-57 MB Reels. Published
          // with the post text as its description; Pages turn it into a Reel.
          videoId = await uploadFacebookVideo({
            pageId: account.accountId,
            accessToken: account.accessToken,
            file,
            size: Number(metadata.size ?? 0),
            fileName: safeFileName,
            contentType,
            description: postText,
          });
          videoPublished = true;
          console.log('✓ Facebook video uploaded and published:', videoId);
          const publishedUrl = constructPlatformUrl('facebook', videoId, account);
          return { postId: videoId, publishedUrl };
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

          if (!photoUploadResponse.ok) {
            const errorText = await photoUploadResponse.text();
            console.error('Facebook photo upload error:', errorText);
            throw mediaFileAnswerError('Facebook', label, photoUploadResponse.status, errorText);
          }
          const photoData = await photoUploadResponse.json();
          const uploadedPhotoId = photoData.id;
          if (!uploadedPhotoId) throw new Error('Facebook photo upload returned no photo id');
          photoIds.push(uploadedPhotoId);
          console.log('✓ Facebook photo uploaded successfully:', uploadedPhotoId, `(${photoIds.length}/${mediaUrls.length})`);
          // Don't break here - continue to process all images for carousel
        }
      } catch (error) {
        // error-reporting: log-only — rethrown to the publish route, which
        // classifies and reports it; nothing has been posted yet
        console.error(`Error processing media file ${mediaUrl} for Facebook:`, error);
        throw mediaFileException('Facebook', label, error);
      }
    }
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
    message?: string;
    access_token: string;
    attached_media?: Array<{ media_fbid: string }>;
  }
  
  const payload: FacebookPayload = {
    ...(postText ? { message: postText } : {}),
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
async function downloadStoryMedia(mediaUrl: string, kind: 'Story' | 'Reel' = 'Story'): Promise<StoryMedia> {
  const firebaseStorageUrl = extractFirebaseStorageUrl(mediaUrl);
  const pathMatch = firebaseStorageUrl?.match(/\/o\/(.+?)\?/);
  if (!pathMatch?.[1]) {
    throw new PreflightRejectionError(`This Facebook ${kind}'s media could not be read. Attach the ${kind === 'Reel' ? 'video' : 'photo or video'} again.`);
  }
  const path = decodeURIComponent(pathMatch[1]);
  const isVideo = isPathMediaType(path, 'video');
  const isImage = isPathMediaType(path, 'image');
  if (!isImage && !isVideo) {
    throw new PreflightRejectionError(kind === 'Reel' ? 'A Facebook Reel can only be a video.' : 'A Facebook Story can only be a photo or a video.');
  }
  // A reel never needs the photo downloaded: it is refused as a photo.
  if (kind === 'Reel' && !isVideo) throw new PreflightRejectionError(reelMediaProblem(['image']) as string);

  const file = getAdminStorage().bucket().file(path);
  const [exists] = await file.exists();
  if (!exists) {
    throw new PreflightRejectionError(`This Facebook ${kind}'s media is no longer in your library. Attach it again.`);
  }
  const [metadata] = await file.getMetadata();
  const originalFileName = path.split('/').pop() || (isVideo ? 'video-upload' : 'image-upload');
  const extension = originalFileName.includes('.') ? originalFileName.split('.').pop()?.toLowerCase() : undefined;
  const contentType = resolveMediaContentType(metadata.contentType, extension, isVideo);
  const fileName = ensureMediaFileName(originalFileName, extension, isVideo);
  // A video is streamed from storage at upload time, never downloaded whole (#2929).
  if (isVideo) {
    const size = Number(metadata.size) || 0;
    if (size <= 0) throw new PreflightRejectionError(`This Facebook ${kind}'s video is empty. Attach it again.`);
    return { kind: 'video', file, size, contentType, fileName };
  }
  const [buffer] = await file.download();
  return { kind: 'image', buffer, contentType, fileName };
}

