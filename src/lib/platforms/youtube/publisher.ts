import { getAdminDb, admin } from '@/lib/firebase-admin';
import type { ScheduledPost, SocialAccount } from '@/types/database';
import { constructPlatformUrl } from '../common/url-constructor';
import { refreshYouTubeToken, isYouTubeTokenExpired } from './token';
import { isPathMediaType, resolveMediaContentType, extractFirebaseStorageUrl } from '../common/media-specs';
import { checkVideoDuration } from '../common/video-duration-check';
import { PreflightRejectionError } from '../common/error-parser';

const adminDb = getAdminDb();

/**
 * Publish to YouTube Shorts
 *
 * Shorts wants a vertical 9:16 video. The duration ceiling is NOT stated here —
 * it lives in `platform-rules.json` as `maxDurationSeconds`, which every guard
 * and the MCP server read. This comment used to say 60 seconds, which stopped
 * being true when YouTube raised the cutoff to three minutes in October 2024,
 * and nothing failed because nothing reads a comment.
 *
 * That ceiling is a *classification* boundary rather than an upload limit: a
 * longer video still uploads to YouTube, it is simply not categorised as a
 * Short. There is no Shorts flag in the API — YouTube infers it from aspect
 * ratio and duration. See the note in `platforms/common/media-specs.ts`.
 *
 * We upload the first video from mediaUrls and add the #Shorts hashtag. If no
 * video is provided we throw, because Shorts requires video content.
 */
export async function publishToYouTube(account: SocialAccount, post: ScheduledPost): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  // Proactively refresh token if expired or about to expire
  if (isYouTubeTokenExpired(account) && account.refreshToken) {
    console.log(`YouTube access token expired or expiring soon for account ${account.accountName}, refreshing...`);
    try {
      await refreshYouTubeToken(account);
      console.log(`✓ Proactively refreshed YouTube token for account ${account.accountName}`);
    } catch (refreshError) {
      // error-reporting: log-only — the 401 handler on the call below performs
      // the real refresh and marks the account for reconnection
      // If proactive refresh fails, we'll still try to publish and let the 401 handler deal with it
      // This prevents issues if the refresh fails but the token is still valid
      console.warn(`Proactive YouTube token refresh failed, will attempt publish with current token:`, refreshError);
    }
  }

  console.log('Publishing to YouTube Shorts:', {
    accountName: account.accountName,
    accountId: account.accountId,
    hasAccessToken: !!account.accessToken,
    contentLength: post.content?.text?.length || 0,
    mediaCount: post.content?.mediaUrls?.length || 0
  });

  if (!account.accessToken) {
    console.error('No access token for YouTube Shorts account:', account.accountName);
    throw new Error(`No YouTube Shorts access token found for account: ${account.accountName}`);
  }

  const postText = post.content?.text?.trim() || '';
  const shortsHashtagRegex = /#shorts\b/i;
  const ensureShortsInTitle = (title: string) => {
    const baseTitle = title || `Short from ${new Date().toLocaleDateString()}`;
    return shortsHashtagRegex.test(baseTitle) ? baseTitle : `${baseTitle} #Shorts`.trim();
  };
  const ensureShortsInDescription = (description: string) => {
    if (!description) {
      return '#Shorts';
    }
    return shortsHashtagRegex.test(description) ? description : `${description}\n\n#Shorts`;
  };
  
  // YouTube Shorts requires video content - check if we have video media
  if (!post.content?.mediaUrls || post.content.mediaUrls.length === 0) {
    throw new Error('YouTube Shorts requires video content. Please add a video file to your post.');
  }

  // Find the first video file
  let videoPath: string | null = null;
  let videoContentType: string = 'video/mp4';

  for (const mediaUrl of post.content.mediaUrls) {
    try {
      // Extract Firebase Storage URL (handles both direct URLs and proxy URLs)
      const firebaseStorageUrl = extractFirebaseStorageUrl(mediaUrl);
      if (!firebaseStorageUrl) {
        console.warn(`Invalid Firebase Storage URL format: ${mediaUrl}`);
        continue;
      }

      // Extract the path from the Firebase Storage URL
      const pathMatch = firebaseStorageUrl.match(/\/o\/(.+?)\?/);
      if (!pathMatch || !pathMatch[1]) {
        console.warn(`Invalid Firebase Storage URL format: ${firebaseStorageUrl}`);
        continue;
      }

      const path = decodeURIComponent(pathMatch[1]);
      
      // Download from Firebase Storage to verify it exists and get metadata
      const bucket = admin.storage().bucket();
      const file = bucket.file(path);

      const [exists] = await file.exists();
      if (!exists) {
        console.warn(`File not found in storage: ${path}`);
        continue;
      }

      // Get metadata to check content type (files may not have extensions)
      const [metadata] = await file.getMetadata();
      
      // Check if this is a video file using both path detection and metadata contentType
      const isVideoFromPath = isPathMediaType(path, 'video');
      const isVideoFromContentType = metadata.contentType?.startsWith('video/') ?? false;
      const isVideo = isVideoFromPath || isVideoFromContentType;
      
      if (!isVideo) {
        console.log(`Skipping non-video file: ${path} (contentType: ${metadata.contentType || 'unknown'})`);
        continue;
      }

      const extension = path.split('.').pop();
      const contentType = resolveMediaContentType(metadata.contentType, extension, true);

      // Use the first video file found
      videoPath = path;
      videoContentType = contentType;
      break;
    } catch (error) {
      // error-reporting: log-only — per-item media failure; it is collected into
      // mediaErrors and surfaced to the user, and the top-level publish outcome
      // is tiered in the publish route
      console.error(`Error checking media file ${mediaUrl}:`, error);
      continue;
    }
  }

  if (!videoPath) {
    throw new Error('No video file found in post media. YouTube Shorts requires video content.');
  }

  console.log('Found video file:', { videoPath, videoContentType });

  // Download video from Firebase Storage
  const bucket = admin.storage().bucket();
  const file = bucket.file(videoPath);
  const [fileBuffer] = await file.download();

  console.log('Downloaded video:', {
    path: videoPath,
    size: fileBuffer.length,
    contentType: videoContentType
  });

  // Shorts are classified by YouTube from aspect ratio and duration — there is
  // no flag to set. Over three minutes it is simply uploaded as a regular
  // video, which is not what anyone posting through a "Shorts" flow expects
  // and is invisible until they look at their channel.
  const durationError = checkVideoDuration('youtube', fileBuffer, {
    displayName: 'YouTube Shorts',
  });
  if (durationError) {
    throw new PreflightRejectionError(
      `${durationError} Longer videos still upload to YouTube, but they are not published as Shorts.`
    );
  }

  // Prepare video metadata for YouTube Shorts
  const videoTitle = ensureShortsInTitle(postText);
  const videoDescription = ensureShortsInDescription(postText);
  const normalizedTags =
    post.content?.hashtags
      ?.map(tag => tag.replace(/^#/, '').trim().substring(0, 30))
      .filter(Boolean) ?? [];
  if (!normalizedTags.some(tag => tag.toLowerCase() === 'shorts')) {
    normalizedTags.push('Shorts');
  }

  // Extract YouTube configuration from post metadata (set by user in compose sidebar)
  let privacyStatus = 'public'; // Default to public
  
  if (post.platformMetadata && typeof post.platformMetadata === 'object') {
    const metadata = post.platformMetadata as Record<string, { privacyStatus?: string }>;
    const accountMetadata = metadata[account.id];
    if (accountMetadata?.privacyStatus) {
      privacyStatus = accountMetadata.privacyStatus;
      console.log('Using privacy status from post platformMetadata:', privacyStatus);
    }
  }

  // YouTube Data API v3 - Resumable upload
  // Step 1: Initialize resumable upload
  const videoMetadata = {
    snippet: {
      title: videoTitle.substring(0, 100), // YouTube title limit is 100 chars
      description: videoDescription.substring(0, 5000), // YouTube description limit is 5000 chars
      tags: normalizedTags,
      categoryId: '22', // People & Blogs category
    },
    status: {
      privacyStatus: privacyStatus, // Uses user-configured privacy setting
    },
  };

  // Initialize resumable upload session
  const initiateResponse = await fetch(
    `https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status`,
    {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${account.accessToken}`,
        'Content-Type': 'application/json',
        'X-Upload-Content-Type': videoContentType,
        'X-Upload-Content-Length': fileBuffer.length.toString(),
      },
      body: JSON.stringify(videoMetadata),
    }
  );

  if (!initiateResponse.ok) {
    const errorText = await initiateResponse.text();
    console.error('YouTube upload initiation failed:', {
      status: initiateResponse.status,
      statusText: initiateResponse.statusText,
      error: errorText,
    });

    // Check for expired token error - try refresh first
    if (initiateResponse.status === 401 || initiateResponse.status === 403) {
      const errorTextLower = errorText.toLowerCase();
      if (errorTextLower.includes('token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid'))) {
        // Try to refresh token before marking as needing reconnection
        if (account.refreshToken) {
          try {
            console.log('YouTube token expired, attempting refresh...');
            await refreshYouTubeToken(account);
            // Retry the request with new token
            const retryResponse = await fetch(
              `https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status`,
              {
                method: 'POST',
                headers: {
                  'Authorization': `Bearer ${account.accessToken}`,
                  'Content-Type': 'application/json',
                  'X-Upload-Content-Type': videoContentType,
                  'X-Upload-Content-Length': fileBuffer.length.toString(),
                },
                body: JSON.stringify(videoMetadata),
              }
            );
            if (retryResponse.ok) {
              const retryUploadUrl = retryResponse.headers.get('Location');
              if (retryUploadUrl) {
                // Continue with upload using retryUploadUrl
                const arrayBuffer = fileBuffer.buffer.slice(
                  fileBuffer.byteOffset,
                  fileBuffer.byteOffset + fileBuffer.byteLength
                ) as ArrayBuffer;
                const uploadResponse = await fetch(retryUploadUrl, {
                  method: 'PUT',
                  headers: {
                    'Content-Type': videoContentType,
                    'Content-Length': fileBuffer.length.toString(),
                  },
                  body: arrayBuffer,
                });
                if (uploadResponse.ok) {
                  const uploadResult = await uploadResponse.json();
                  const videoId = uploadResult.id;
                  const publishedUrl = videoId ? constructPlatformUrl('youtube', videoId, account) : undefined;
                  console.log(`✓ Successfully published to YouTube channel: ${account.accountName} (after token refresh), video ID: ${videoId}`);
                  return videoId ? { postId: videoId, publishedUrl } : undefined;
                }
              }
            }
          } catch (refreshError) {
            // error-reporting: log-only — the 401 handler on the call below
            // performs the real refresh and marks the account for reconnection
            console.error('YouTube token refresh failed:', refreshError);
          }
        }
        // If refresh failed or no refresh token, mark as needing reconnection
        const accountRef = adminDb.collection('social_accounts').doc(account.id);
        await accountRef.update({
          isActive: false,
          accessToken: admin.firestore.FieldValue.delete(),
          expiresAt: admin.firestore.FieldValue.delete(),
        });
        
        throw new Error('YouTube Shorts access token has expired. Please reconnect your YouTube Shorts account in Settings > Social Connections.');
      }
    }

    throw new Error(`YouTube API error (${initiateResponse.status}): ${errorText}`);
  }

  // Get the upload URL from Location header
  const uploadUrl = initiateResponse.headers.get('Location');
  if (!uploadUrl) {
    throw new Error('YouTube did not return an upload URL');
  }

  console.log('Initiated YouTube resumable upload, uploading video data...');

  // Step 2: Upload the video file
  // Convert Buffer to ArrayBuffer for fetch body
  const arrayBuffer = fileBuffer.buffer.slice(
    fileBuffer.byteOffset,
    fileBuffer.byteOffset + fileBuffer.byteLength
  ) as ArrayBuffer;

  const uploadResponse = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': videoContentType,
      'Content-Length': fileBuffer.length.toString(),
    },
    body: arrayBuffer,
  });

  if (!uploadResponse.ok) {
    const errorText = await uploadResponse.text();
    console.error('YouTube video upload failed:', {
      status: uploadResponse.status,
      statusText: uploadResponse.statusText,
      error: errorText,
    });
    throw new Error(`YouTube video upload failed (${uploadResponse.status}): ${errorText}`);
  }

  const uploadResult = await uploadResponse.json();
  const videoId = uploadResult.id;
  const publishedUrl = videoId ? constructPlatformUrl('youtube', videoId, account) : undefined;

  console.log(`✓ Successfully published to YouTube channel: ${account.accountName}, video ID: ${videoId}`);
  
  return videoId ? { postId: videoId, publishedUrl } : undefined;
}

