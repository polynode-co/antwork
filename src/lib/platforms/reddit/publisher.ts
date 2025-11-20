import { getAdminDb, admin } from '@/lib/firebase-admin';
import type { ScheduledPost, SocialAccount } from '@/types/database';
import { constructPlatformUrl } from '../common/url-constructor';
import { refreshRedditToken, isRedditTokenExpired } from './token';
import { isPathMediaType, resolveMediaContentType, extractFirebaseStorageUrl } from '../common/media-specs';

const adminDb = getAdminDb();

/**
 * Publish to Reddit
 * Reddit API allows posting to subreddits. We'll post as a text post.
 * Note: Reddit requires the subreddit to be specified. For now, we'll use the user's profile
 * or allow it to be configured later via post content metadata.
 */
export async function publishToReddit(account: SocialAccount, post: ScheduledPost): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  // Proactively refresh token if expired or about to expire
  if (isRedditTokenExpired(account) && account.refreshToken) {
    console.log(`Reddit access token expired or expiring soon for account ${account.accountName}, refreshing...`);
    try {
      await refreshRedditToken(account);
      console.log(`✓ Proactively refreshed Reddit token for account ${account.accountName}`);
    } catch (refreshError) {
      // If proactive refresh fails, we'll still try to publish and let the 401 handler deal with it
      // This prevents issues if the refresh fails but the token is still valid
      console.warn(`Proactive Reddit token refresh failed, will attempt publish with current token:`, refreshError);
    }
  }

  console.log('Publishing to Reddit:', {
    accountName: account.accountName,
    accountId: account.accountId,
    hasAccessToken: !!account.accessToken,
    contentLength: post.content?.text?.length || 0
  });

  if (!account.accessToken) {
    console.error('No access token for Reddit account:', account.accountName);
    throw new Error(`No Reddit access token found for account: ${account.accountName}`);
  }

  const postText = post.content?.text?.trim();
  if (!postText) {
    throw new Error('Post text is required for Reddit');
  }

  // Extract subreddit from post content if mentioned (format: r/subreddit)
  // For now, we'll post to the user's profile subreddit (u_username)
  // In a future enhancement, users can specify subreddit in the post content
  let subreddit = `u_${account.accountName}`; // Post to user profile as default
  
  // Try to extract subreddit from text (look for r/subreddit pattern)
  const subredditMatch = postText.match(/\br\/(\w+)/i);
  if (subredditMatch && subredditMatch[1]) {
    subreddit = subredditMatch[1];
  }

  const clientId = process.env.REDDIT_CLIENT_ID || '';
  const userAgent = `${process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'}/1.0 by ${clientId}`;

  // Check if we have media files - Reddit supports images and videos
  let hasImage = false;
  let hasVideo = false;
  let imageData: { buffer: Buffer; contentType: string; path: string } | null = null;
  let videoData: { buffer: Buffer; contentType: string; path: string } | null = null;
  
  if (post.content?.mediaUrls && post.content.mediaUrls.length > 0) {
    // Find the first media file (prioritize video over image)
    for (const mediaUrl of post.content.mediaUrls) {
      try {
        // Extract Firebase Storage URL (handles both direct URLs and proxy URLs)
        const firebaseStorageUrl = extractFirebaseStorageUrl(mediaUrl);
        if (!firebaseStorageUrl) {
          continue;
        }

        // Extract the path from the Firebase Storage URL
        const pathMatch = firebaseStorageUrl.match(/\/o\/(.+?)\?/);
        if (!pathMatch || !pathMatch[1]) {
          continue;
        }

        const path = decodeURIComponent(pathMatch[1]);
        const isImage = isPathMediaType(path, 'image');
        const isVideo = isPathMediaType(path, 'video');
        
        if (!isImage && !isVideo) {
          continue;
        }

        const bucket = admin.storage().bucket();
        const file = bucket.file(path);
        
        const [exists] = await file.exists();
        if (!exists) {
          continue;
        }

        // Download media as buffer
        const [fileBuffer] = await file.download();
        const [metadata] = await file.getMetadata();
        const extension = path.split('.').pop();
        const contentType = resolveMediaContentType(metadata.contentType, extension, isVideo);

        if (isVideo) {
          videoData = { buffer: fileBuffer, contentType, path };
          hasVideo = true;
          break; // Use first video
        } else if (isImage && !hasVideo) {
          imageData = { buffer: fileBuffer, contentType, path };
          hasImage = true;
        }
      } catch (error) {
        console.error(`Error processing media file ${mediaUrl} for Reddit:`, error);
        continue;
      }
    }
  }

  // Reddit API endpoint for submitting a post
  // For images/videos, we need to use imgur API or upload directly to Reddit
  // Reddit doesn't allow direct media URLs from external domains (they get banned)
  // We'll use Reddit's image upload endpoint or video upload
  let submitData: URLSearchParams;
  
  if (hasVideo && videoData) {
    // Upload video to Reddit (similar to image upload)
    try {
      // Convert video to base64 (for smaller videos) or use hosting service
      // Reddit video upload requires using Reddit's video upload API
      // For now, we'll use Imgur or make public and use URL
      let videoUrl: string | null = null;
      
      // Try Imgur if API key is available (Imgur supports videos)
      if (process.env.IMGUR_CLIENT_ID && videoData.buffer.length < 200 * 1024 * 1024) { // 200MB limit
        try {
          const base64Video = videoData.buffer.toString('base64');
          const imgurResponse = await fetch('https://api.imgur.com/3/video', {
            method: 'POST',
            headers: {
              'Authorization': `Client-ID ${process.env.IMGUR_CLIENT_ID}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              video: base64Video,
              type: 'base64'
            })
          });

          if (imgurResponse.ok) {
            const imgurData = await imgurResponse.json();
            videoUrl = imgurData.data?.link;
          }
        } catch (imgurError) {
          console.warn('Imgur video upload failed:', imgurError);
        }
      }
      
      // If Imgur failed or not available, make file public and use public URL
      if (!videoUrl && videoData) {
        try {
          const bucket = admin.storage().bucket();
          const file = bucket.file(videoData.path);
          
          // Make file public
          await file.makePublic();
          videoUrl = `https://storage.googleapis.com/${bucket.name}/${encodeURIComponent(videoData.path)}`;
          console.log('Made Reddit video public, using public URL');
        } catch (error: unknown) {
          // Check if it's a uniform bucket-level access error
          const errorMessage = error instanceof Error ? error.message : String(error);
          if (errorMessage.includes('uniform bucket-level access')) {
            console.warn('Cannot make Reddit video public (uniform bucket-level access enabled). Video upload may fail.');
          } else {
            console.error('Error creating public video URL for Reddit:', error);
          }
          hasVideo = false;
        }
      }
      
      if (videoUrl) {
        submitData = new URLSearchParams({
          sr: subreddit,
          kind: 'link',
          title: postText.substring(0, 300),
          url: videoUrl,
          api_type: 'json',
        });
      } else {
        // If video upload failed, fall back to text post
        hasVideo = false;
      }
    } catch (error) {
      console.error('Error uploading video to Imgur for Reddit:', error);
      hasVideo = false;
    }
  }
  
  if (!hasVideo && hasImage && imageData) {
    // Upload image to Reddit first using imgur API (free alternative) or Reddit's own image hosting
    // For now, we'll convert to base64 and use Reddit's image upload
    try {
      // Convert image to base64
      const base64Image = imageData.buffer.toString('base64');
      
      // Reddit requires uploading image to a hosting service
      // Try Imgur first (if API key is available), otherwise use a temporary public URL
      let imageUrl: string | null = null;
      
      // Try Imgur if API key is available
      if (process.env.IMGUR_CLIENT_ID) {
        try {
          const imgurResponse = await fetch('https://api.imgur.com/3/image', {
            method: 'POST',
            headers: {
              'Authorization': `Client-ID ${process.env.IMGUR_CLIENT_ID}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              image: base64Image,
              type: 'base64'
            })
          });

          if (imgurResponse.ok) {
            const imgurData = await imgurResponse.json();
            imageUrl = imgurData.data?.link;
          }
        } catch (imgurError) {
          console.warn('Imgur upload failed:', imgurError);
        }
      }
      
      // If Imgur failed or not available, make file public and use public URL
      if (!imageUrl && imageData) {
        try {
          const bucket = admin.storage().bucket();
          const file = bucket.file(imageData.path);
          
          // Make file public
          await file.makePublic();
          imageUrl = `https://storage.googleapis.com/${bucket.name}/${encodeURIComponent(imageData.path)}`;
          console.log('Made Reddit image public, using public URL');
        } catch (error: unknown) {
          // Check if it's a uniform bucket-level access error
          const errorMessage = error instanceof Error ? error.message : String(error);
          if (errorMessage.includes('uniform bucket-level access')) {
            console.warn('Cannot make Reddit image public (uniform bucket-level access enabled). Image upload may fail.');
          } else {
            console.error('Error creating public image URL for Reddit:', error);
          }
          hasImage = false;
        }
      }
      
      if (imageUrl) {
        submitData = new URLSearchParams({
          sr: subreddit,
          kind: 'link',
          title: postText.substring(0, 300),
          url: imageUrl,
          api_type: 'json',
        });
      }
    } catch (error) {
      console.error('Error uploading image to Imgur for Reddit:', error);
      hasImage = false;
    }
  }

  if (!hasImage) {
    // Text-only post
    submitData = new URLSearchParams({
      sr: subreddit,
      kind: 'self',
      title: postText.substring(0, 300),
      text: postText.substring(0, 40000),
      api_type: 'json',
    });
  }

  // Helper function to make API request with token refresh on 401
  const makeRedditRequest = async (accessToken: string) => {
    const response = await fetch('https://oauth.reddit.com/api/submit', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': userAgent,
      },
      body: submitData.toString(),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Reddit API error:', {
        status: response.status,
        statusText: response.statusText,
        error: errorText,
        accountName: account.accountName,
      });
      
      // Try token refresh on 401 errors
      if (response.status === 401 && account.refreshToken) {
        console.log('Reddit token expired, attempting refresh...');
        const newToken = await refreshRedditToken(account);
        // Retry with new token
        return await makeRedditRequest(newToken);
      }
      
      if (response.status === 401 || response.status === 403) {
        const errorTextLower = errorText.toLowerCase();
        // Check for expired token error (after refresh attempt failed)
        if (errorTextLower.includes('token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid'))) {
          // Mark account as needing reconnection
          const accountRef = adminDb.collection('social_accounts').doc(account.id);
          await accountRef.update({
            isActive: false,
            accessToken: admin.firestore.FieldValue.delete(),
            expiresAt: admin.firestore.FieldValue.delete(),
          });
          
          throw new Error('Reddit access token has expired. Please reconnect your Reddit account in Settings > Social Connections.');
        }
        throw new Error(`Reddit API auth error (${response.status}): token may be expired or missing permissions. ${errorText}`);
      }
      throw new Error(`Reddit API error (${response.status}): ${errorText}`);
    }

    return response;
  };

  const response = await makeRedditRequest(account.accessToken);

  const data = await response.json();
  
  // Reddit API returns {json: {data: {id: ...}}}
  const postId = data?.json?.data?.id || data?.data?.id;
  const publishedUrl = postId ? constructPlatformUrl('reddit', postId, account, subreddit) : undefined;
  
  console.log(`✓ Successfully published to Reddit (${subreddit}): ${account.accountName}, post ID: ${postId || ''}`);
  
  return postId ? { postId, publishedUrl } : undefined;
}

