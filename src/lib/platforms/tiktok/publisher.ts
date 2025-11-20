import { getAdminDb, admin } from '@/lib/firebase-admin';
import type { ScheduledPost, SocialAccount } from '@/types/database';
import { constructPlatformUrl } from '../common/url-constructor';
import { refreshTikTokToken } from './token';
import { isPathMediaType, resolveMediaContentType, extractFirebaseStorageUrl } from '../common/media-specs';

const adminDb = getAdminDb();

/**
 * Publish to TikTok
 * TikTok Content Posting API requires video upload
 * Docs: https://developers.tiktok.com/doc/content-posting-api-overview/
 */
export async function publishToTikTok(account: SocialAccount, post: ScheduledPost): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  // Proactively refresh token if expired or about to expire
  // TikTok tokens expire in 24 hours, refresh proactively 1 hour before expiration
  if (account.expiresAt && account.refreshToken) {
    const expiresAt = account.expiresAt instanceof Date 
      ? account.expiresAt 
      : (account.expiresAt as unknown as { toDate?: () => Date })?.toDate?.() || null;
    
    if (expiresAt) {
      const oneHourFromNow = new Date(Date.now() + 60 * 60 * 1000);
      if (expiresAt <= oneHourFromNow) {
        try {
          console.log(`TikTok token expiring soon for account ${account.accountName}, refreshing...`);
          await refreshTikTokToken(account);
          console.log(`✓ Proactively refreshed TikTok token for account ${account.accountName}`);
        } catch (refreshError) {
          console.warn('TikTok token refresh failed, will attempt publish with current token:', refreshError);
        }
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
  
  // TikTok requires video content - check if we have video media
  if (!post.content?.mediaUrls || post.content.mediaUrls.length === 0) {
    throw new Error('TikTok requires video content. Please add a video file to your post.');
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
      
      // Check if this is a video file using centralized detection
      const isVideo = isPathMediaType(path, 'video');
      if (!isVideo) {
        console.log(`Skipping non-video file: ${path}`);
        continue;
      }

      // Download from Firebase Storage to verify it exists and get metadata
      const bucket = admin.storage().bucket();
      const file = bucket.file(path);

      const [exists] = await file.exists();
      if (!exists) {
        console.warn(`File not found in storage: ${path}`);
        continue;
      }

      const [metadata] = await file.getMetadata();
      const extension = path.split('.').pop();
      const contentType = resolveMediaContentType(metadata.contentType, extension, true);

      // Use the first video file found
      videoPath = path;
      videoContentType = contentType;
      break;
    } catch (error) {
      console.error(`Error checking media file ${mediaUrl}:`, error);
      continue;
    }
  }

  if (!videoPath) {
    throw new Error('No video file found in post media. TikTok requires video content.');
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
          title: postText.substring(0, 150), // TikTok title limit is 150 chars
          privacy_level: 'SELF_ONLY', // TikTok's required level for an unaudited client
          disable_duet: false,
          disable_comment: false,
          disable_stitch: false,
          video_cover_timestamp_ms: 1000, // First second of video
        },
      }),
    }
  );

  if (!initUploadResponse.ok) {
    const errorText = await initUploadResponse.text();
    console.error('TikTok upload initialization failed:', {
      status: initUploadResponse.status,
      statusText: initUploadResponse.statusText,
      error: errorText,
    });

    // Check for expired token error
    if (initUploadResponse.status === 401 || initUploadResponse.status === 403) {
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
          accessToken: admin.firestore.FieldValue.delete(),
          expiresAt: admin.firestore.FieldValue.delete(),
        });
        
        throw new Error('TikTok access token has expired. Please reconnect your TikTok account in Settings > Social Connections.');
      }
    }

    throw new Error(`TikTok API error (${initUploadResponse.status}): ${errorText}`);
  }

  const initData = await initUploadResponse.json();
  const uploadUrl = initData.data?.upload_url || initData.upload_url;
  const publishId = initData.data?.publish_id || initData.publish_id;

  if (!uploadUrl || !publishId) {
    throw new Error('TikTok did not return upload URL or publish ID');
  }

  console.log('TikTok upload initialized:', { uploadUrl, publishId });

  // Step 2: Upload the video file in chunks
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
    console.error('TikTok video upload failed:', {
      status: uploadResponse.status,
      statusText: uploadResponse.statusText,
      error: errorText,
    });
    throw new Error(`TikTok video upload failed (${uploadResponse.status}): ${errorText}`);
  }

  console.log('Video uploaded to TikTok successfully');

  // Step 3: Query upload status until ready
  // Docs: https://developers.tiktok.com/doc/content-posting-api-v2-query-video/
  let uploadStatus = 'PROCESSING';
  let attempts = 0;
  const maxAttempts = 30; // Wait up to 5 minutes (30 * 10 seconds)

  while (uploadStatus === 'PROCESSING' && attempts < maxAttempts) {
    await new Promise(resolve => setTimeout(resolve, 10000)); // Wait 10 seconds
    attempts++;

    const statusResponse = await fetch(
      `https://open.tiktokapis.com/v2/post/publish/status/fetch/?publish_id=${publishId}`,
      {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${account.accessToken}`,
        },
      }
    );

    if (!statusResponse.ok) {
      const errorText = await statusResponse.text();
      console.error('TikTok status check failed:', errorText);
      throw new Error(`TikTok status check failed (${statusResponse.status}): ${errorText}`);
    }

    const statusData = await statusResponse.json();
    uploadStatus = statusData.data?.status || statusData.status;

    console.log(`TikTok upload status (attempt ${attempts}):`, uploadStatus);

    if (uploadStatus === 'PUBLISHED') {
      const videoId = statusData.data?.video_id || statusData.video_id || publishId;
      const publishedUrl = videoId ? constructPlatformUrl('tiktok', videoId, account) : undefined;
      
      console.log(`✓ Successfully published to TikTok account: ${account.accountName}, video ID: ${videoId}`);
      
      return videoId ? { postId: videoId, publishedUrl } : undefined;
    } else if (uploadStatus === 'FAILED') {
      const failureReason = statusData.data?.fail_reason || statusData.fail_reason || 'Unknown error';
      throw new Error(`TikTok upload failed: ${failureReason}`);
    }
  }

  if (uploadStatus === 'PROCESSING') {
    throw new Error('TikTok video processing timed out. The video may still be processing.');
  }

  throw new Error(`Unexpected TikTok upload status: ${uploadStatus}`);
}

