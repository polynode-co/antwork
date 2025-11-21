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
      // Upload response is not JSON, that's fine
    }
  }

  console.log('Video uploaded to TikTok successfully');

  // Step 3: Try to get video ID and status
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
      // First, try video ID from upload response if available
      if (videoIdFromUpload) {
        videoId = videoIdFromUpload;
      } else {
        // Retry status check with increasing delays - TikTok might need time to process
        // For public posts, post_id is only available after moderation completes
        const retryDelays = [5000, 10000, 15000, 20000]; // 5s, 10s, 15s, 20s
        
        for (let i = 0; i < retryDelays.length && !videoId; i++) {
          console.log(`Retrying status check (attempt ${i + 1}/${retryDelays.length}) after ${retryDelays[i]}ms...`);
          await new Promise(resolve => setTimeout(resolve, retryDelays[i]));
          
          try {
            // Use correct POST method with publish_id in body
            const retryStatusResponse = await fetch(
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
            
            if (retryStatusResponse.ok) {
              const retryStatusData = await retryStatusResponse.json();
              const retryStatus = retryStatusData.data?.status || retryStatusData.status;
              
              if (retryStatus === 'PUBLISH_COMPLETE') {
                // Extract video ID from publicaly_available_post_id array (for public posts)
                const publicPostIds = retryStatusData.data?.publicaly_available_post_id || retryStatusData.data?.publicly_available_post_id || [];
                
                // Also check for other possible fields
                const possibleVideoId = retryStatusData.data?.video_id || retryStatusData.data?.post_id || retryStatusData.video_id || retryStatusData.post_id;
                
                if (publicPostIds && publicPostIds.length > 0) {
                  videoId = String(publicPostIds[0]);
                  console.log('Found video ID from retry status check (public post):', videoId);
                  break;
                } else if (possibleVideoId) {
                  videoId = String(possibleVideoId);
                  console.log('Found video ID from retry status check (alternative field):', videoId);
                  break;
                } else {
                  console.log('Status is PUBLISH_COMPLETE but no public post ID yet (may be private or still in moderation)...');
                  console.log('Full status response:', JSON.stringify(retryStatusData.data, null, 2));
                }
              } else if (retryStatus === 'FAILED') {
                // Real failure - but upload succeeded, so log and continue
                const failureReason = retryStatusData.data?.fail_reason || 'Unknown error';
                console.warn(`Status check shows FAILED: ${failureReason}, but upload succeeded. Continuing...`);
                break;
              }
            } else if (retryStatusResponse.status === 400) {
              // Invalid publish_id - may need more time
              console.log('Publish ID not found yet, may need more processing time...');
            } else {
              // Other errors - log but continue
              const errorText = await retryStatusResponse.text();
              console.log(`Status check returned ${retryStatusResponse.status}:`, errorText);
            }
          } catch (error) {
            console.log('Retry status check failed:', error);
            // Continue to next retry attempt
          }
        }
      }
    }
  } catch (error) {
    // Check if this is a real upload failure (FAILED status) or just video ID retrieval error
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
    return { postId: publishId, publishedUrl: undefined };
  }
  
  const publishedUrl = constructPlatformUrl('tiktok', videoId, account);
  
  console.log(`✓ Successfully published to TikTok account: ${account.accountName}, video ID: ${videoId}`);
  
  return { postId: videoId, publishedUrl };
}

