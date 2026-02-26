import { admin } from '@/lib/firebase-admin';
import type { ScheduledPost, SocialAccount } from '@/types/database';
import { constructPlatformUrl } from '../common/url-constructor';
import { refreshXToken, isXTokenExpired } from './token';
import { isPathMediaType, resolveMediaContentType, extractFirebaseStorageUrl } from '../common/media-specs';
import { adaptImageForPlatform } from '../common/image-processor';

/**
 * Publish to X via API v2 using user-context OAuth 2.0 token
 */
export async function publishToX(account: SocialAccount, post: ScheduledPost): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  // Proactively refresh token if expired or about to expire
  if (isXTokenExpired(account) && account.refreshToken) {
    console.log(`X access token expired or expiring soon for account ${account.accountName}, refreshing...`);
    try {
      await refreshXToken(account);
      console.log(`✓ Proactively refreshed X token for account ${account.accountName}`);
    } catch (refreshError) {
      // If proactive refresh fails, we'll still try to publish and let the 401 handler deal with it
      // This prevents issues if the refresh fails but the token is still valid
      console.warn(`Proactive X token refresh failed, will attempt publish with current token:`, refreshError);
    }
  }
  console.log('Publishing to X:', {
    accountName: account.accountName,
    accountId: account.accountId,
    hasAccessToken: !!account.accessToken,
    contentLength: post.content?.text?.length || 0,
    mediaCount: post.content?.mediaUrls?.length || 0
  });

  if (!account.accessToken) {
    console.error('No access token for X account:', account.accountName);
    throw new Error(`No X access token found for account: ${account.accountName}`);
  }

  const tweetText = post.content?.text?.trim();
  if (!tweetText) {
    throw new Error('Tweet text is required');
  }

  console.log('Posting tweet:', { text: tweetText.substring(0, 50) + '...' });

  // Upload media if any
  const mediaIds: string[] = [];
  const mediaErrors: string[] = [];
  
  if (post.content?.mediaUrls && post.content.mediaUrls.length > 0) {
    console.log('🖼️  Uploading media to X:', post.content.mediaUrls.length, 'files');
    console.log('Media URLs:', post.content.mediaUrls);
    
    for (const mediaUrl of post.content.mediaUrls) {
      try {
        // Extract Firebase Storage URL (handles both direct URLs and proxy URLs)
        const firebaseStorageUrl = extractFirebaseStorageUrl(mediaUrl);
        if (!firebaseStorageUrl) {
          const error = `Invalid Firebase Storage URL format: ${mediaUrl}`;
          console.error('❌', error);
          mediaErrors.push(error);
          continue;
        }

        // Extract the path from the Firebase Storage URL
        const pathMatch = firebaseStorageUrl.match(/\/o\/(.+?)\?/);
        if (!pathMatch || !pathMatch[1]) {
          const error = `Invalid Firebase Storage URL format: ${firebaseStorageUrl}`;
          console.error('❌', error);
          mediaErrors.push(error);
          continue;
        }
        
        const path = decodeURIComponent(pathMatch[1]);
        console.log('📥 Downloading media from Firebase Storage:', path);
        
        // Download media from Firebase Storage using Admin SDK
        const bucket = admin.storage().bucket();
        const file = bucket.file(path);
        
        // Check if file exists
        const [exists] = await file.exists();
        if (!exists) {
          const error = `File not found in storage: ${path}`;
          console.error('❌', error);
          mediaErrors.push(error);
          continue;
        }
        
        // Download file as buffer
        let [fileBuffer] = await file.download();

        // Get file metadata to determine content type
        const [metadata] = await file.getMetadata();
        const isVideo = isPathMediaType(path, 'video');
        const extension = path.split('.').pop();
        let contentType = resolveMediaContentType(metadata.contentType, extension, isVideo);

        console.log('✓ Downloaded media:', {
          path,
          size: fileBuffer.length,
          contentType,
          isVideo
        });

        // Adapt image for platform (resize/convert/compress) — skip videos
        const isImage = isPathMediaType(path, 'image') || isPathMediaType(path, 'gif');
        if (isImage && !isVideo) {
          const adapted = await adaptImageForPlatform(fileBuffer, 'x', contentType);
          if (adapted.wasProcessed) {
            fileBuffer = adapted.buffer;
            contentType = adapted.contentType;
            console.log(`✓ Image adapted for X: ${fileBuffer.length} bytes, ${contentType}`);
          }
        }

        // Upload to X Media API v2 (designed for OAuth 2.0)
        // Docs: https://docs.x.com/x-api/media/upload-media
        // Convert Buffer to ArrayBuffer for Blob
        const arrayBuffer = fileBuffer.buffer.slice(
          fileBuffer.byteOffset,
          fileBuffer.byteOffset + fileBuffer.byteLength
        ) as ArrayBuffer;
        
        // Use appropriate media category based on file type
        // Per X API v2 docs: https://docs.x.com/x-api/media/upload-media
        // tweet_video for videos, tweet_image for images/GIFs
        const mediaCategory = isVideo ? 'tweet_video' : 'tweet_image';
        
        const formData = new FormData();
        formData.append('media', new Blob([arrayBuffer], { type: contentType }));
        formData.append('media_category', mediaCategory);
        if (contentType) {
          formData.append('media_type', contentType);
        }
        
        console.log('📤 Uploading to X Media API v2...', {
          mediaCategory,
          contentType,
          size: fileBuffer.length
        });
        
        // Helper function to upload media with token refresh on 401
        const uploadMedia = async (accessToken: string, formDataToUse: FormData): Promise<Response> => {
          const uploadResponse = await fetch('https://api.x.com/2/media/upload', {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${accessToken}`,
            },
            body: formDataToUse
          });

          console.log('X Media API response status:', uploadResponse.status, uploadResponse.statusText);

          if (!uploadResponse.ok) {
            const errorText = await uploadResponse.text();
            console.error('❌ X Media upload error:', {
              status: uploadResponse.status,
              statusText: uploadResponse.statusText,
              error: errorText
            });
            
            // Try token refresh on 401 errors
            if (uploadResponse.status === 401 && account.refreshToken) {
              console.log('X token expired during media upload, attempting refresh...');
              const newToken = await refreshXToken(account);
              // Retry with new token (need to recreate formData as it's been consumed)
              const retryFormData = new FormData();
              retryFormData.append('media', new Blob([arrayBuffer], { type: contentType }));
              retryFormData.append('media_category', mediaCategory);
              if (contentType) {
                retryFormData.append('media_type', contentType);
              }
              return await uploadMedia(newToken, retryFormData);
            }
            
            mediaErrors.push(`Failed to upload media to X (${uploadResponse.status}): ${errorText}`);
            
            // If it's an auth error, don't continue trying to upload more media
            if (uploadResponse.status === 401 || uploadResponse.status === 403) {
              console.error('⚠️  Authentication error - X OAuth token may be missing media upload scope');
              throw new Error(`X Media upload auth error: ${errorText}`);
            }
            throw new Error(`X Media upload error: ${errorText}`);
          }

          return uploadResponse;
        };

        let uploadResponse: Response;
        try {
          uploadResponse = await uploadMedia(account.accessToken, formData);
        } catch (error) {
          // If it's an auth error that couldn't be refreshed, break the loop
          if (error instanceof Error && error.message.includes('auth error')) {
            break;
          }
          // Otherwise continue with other media files
          continue;
        }

        const mediaData = await uploadResponse.json();
        console.log('X Media API response data:', mediaData);
        
        // v2 API returns data.id instead of media_id_string
        const mediaId = mediaData.data?.id || mediaData.media_id_string;
        if (mediaId) {
          mediaIds.push(mediaId);
          console.log('✅ Media uploaded to X successfully:', mediaId);
        } else {
          console.error('❌ No media ID in response:', mediaData);
          mediaErrors.push('No media ID returned from X API');
        }
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        console.error('❌ Error uploading media to X:', errorMsg, error);
        mediaErrors.push(errorMsg);
        // Continue with other media files or post without this media
      }
    }
    
    // Log summary
    if (mediaErrors.length > 0) {
      console.warn(`⚠️  Media upload issues: ${mediaErrors.length} error(s)`, mediaErrors);
    }
    console.log(`📊 Media upload summary: ${mediaIds.length} of ${post.content.mediaUrls.length} files uploaded successfully`);
  }

  // Check for community posting via platformMetadata
  let communityId: string | undefined;
  let shareWithFollowers = false;
  if (post.platformMetadata && typeof post.platformMetadata === 'object') {
    const metadata = post.platformMetadata as Record<string, { communityId?: string; shareWithFollowers?: boolean }>;
    const accountMetadata = metadata[account.id];
    if (accountMetadata?.communityId) {
      communityId = accountMetadata.communityId;
      shareWithFollowers = accountMetadata.shareWithFollowers ?? false;
      console.log(`📢 Posting to X Community ${communityId} (shareWithFollowers: ${shareWithFollowers})`);
    }
  }

  // Create tweet with optional media and community
  const tweetPayload: { text: string; media?: { media_ids: string[] }; community_id?: string; share_with_followers?: boolean } = {
    text: tweetText
  };

  if (mediaIds.length > 0) {
    tweetPayload.media = { media_ids: mediaIds };
    console.log('Including media in tweet:', mediaIds);
  }

  if (communityId) {
    tweetPayload.community_id = communityId;
    tweetPayload.share_with_followers = shareWithFollowers;
  }

  // Helper function to make API request with token refresh on 401
  const makeXRequest = async (accessToken: string) => {
    const response = await fetch('https://api.x.com/2/tweets', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(tweetPayload)
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('X API error:', {
        status: response.status,
        statusText: response.statusText,
        error: errorText,
        accountName: account.accountName
      });
      
      // Try token refresh on 401 errors
      if (response.status === 401 && account.refreshToken) {
        console.log('X token expired, attempting refresh...');
        const newToken = await refreshXToken(account);
        // Retry with new token
        return await makeXRequest(newToken);
      }
      
      // Surface common auth errors more clearly
      if (response.status === 401 || response.status === 403) {
        throw new Error(`X API auth error (${response.status}): token may be expired or missing scopes. ${errorText}`);
      }
      throw new Error(`X API error (${response.status}): ${errorText}`);
    }

    return response;
  };

  const response = await makeXRequest(account.accessToken);

  const data = await response.json();
  const postId = data?.data?.id;
  const publishedUrl = postId ? constructPlatformUrl('x', postId, account) : undefined;
  
  console.log(`✓ Successfully published tweet ${postId || ''} to X account: ${account.accountName}`);
  
  return postId ? { postId, publishedUrl } : undefined;
}

