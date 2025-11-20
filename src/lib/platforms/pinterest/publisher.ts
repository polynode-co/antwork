import { getAdminDb, admin, canSignUrls } from '@/lib/firebase-admin';
import type { ScheduledPost, SocialAccount } from '@/types/database';
import { constructPlatformUrl } from '../common/url-constructor';
import { refreshPinterestToken, getPinterestApiBaseUrl } from './token';
import { isPathMediaType, extractFirebaseStorageUrl } from '../common/media-specs';

const adminDb = getAdminDb();

/**
 * Publish to Pinterest
 * Pinterest API v5 requires image or video media
 */
export async function publishToPinterest(account: SocialAccount, post: ScheduledPost): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  // Check if we're using sandbox API
  const apiBaseUrl = getPinterestApiBaseUrl();
  const isSandbox = apiBaseUrl.includes('sandbox');
  
  // In sandbox mode, try to refresh token to ensure we have a sandbox-compatible token
  // Production tokens won't work with sandbox API
  // If refresh fails with token mismatch error, we'll handle it below
  if (isSandbox && account.refreshToken) {
    try {
      console.log('Sandbox mode detected, refreshing token to ensure sandbox compatibility...');
      await refreshPinterestToken(account);
      console.log('✓ Token refreshed for sandbox API');
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      // If it's a token mismatch error, don't continue - the account needs reconnection
      if (errorMessage.includes('sandbox-compatible') || errorMessage.includes('authorization grant is invalid')) {
        throw error; // Re-throw to be handled by error handler below
      }
      console.warn('Pinterest token refresh failed in sandbox mode:', error);
      // Continue - will try with current token and handle 401 below
    }
  } else {
    // In production mode, check if token needs refresh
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
          console.warn('Pinterest token refresh failed, will attempt publish with current token:', refreshError);
        }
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
  
  // Pinterest requires an image or video - check if we have media files
  if (!post.content?.mediaUrls || post.content.mediaUrls.length === 0) {
    throw new Error('Pinterest requires an image or video. Please add media to your post.');
  }

  // Find the first image or video file
  let mediaUrl: string | null = null;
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
      const bucket = admin.storage().bucket();
      const file = bucket.file(path);
      
      const [exists] = await file.exists();
      if (!exists) {
        console.warn(`File not found in storage: ${path}`);
        continue;
      }

      // Try to get signed URL first (if credentials are available)
      // For videos, use longer expiration since Pinterest needs time to download and process
      if (canSignUrls()) {
        try {
          const expirationTime = isVideo 
            ? Date.now() + 7200000 // 2 hours for videos (Pinterest needs more time)
            : Date.now() + 3600000; // 1 hour for images
          const [signedUrl] = await file.getSignedUrl({
            action: 'read',
            expires: expirationTime,
          });
          mediaUrl = signedUrl;
          if (isVideo) {
            console.log('Generated 2-hour signed URL for Pinterest video (Pinterest needs time to download and process)');
          }
        } catch (signError: unknown) {
          // Only log if it's not a credential error
          const error = signError as Error;
          if (!error?.message?.includes('client_email') && 
              !error?.message?.includes('Cannot sign data')) {
            console.warn(`Could not generate signed URL for Pinterest ${isVideo ? 'video' : 'image'}: ${signError}`);
          }
          // Fall through to try making file public
        }
      }
      
      // If we don't have a signed URL, try making the file public
      if (!mediaUrl) {
        try {
          await file.makePublic();
          // Get public URL
          mediaUrl = `https://storage.googleapis.com/${bucket.name}/${encodeURIComponent(path)}`;
          console.log(`Made Pinterest ${isVideo ? 'video' : 'image'} file public, using public URL`);
        } catch (publicError: unknown) {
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
      console.error(`Error processing media file ${mediaUrlItem}:`, error);
      continue;
    }
  }

  if (!mediaUrl) {
    throw new Error('No image or video file found in post media. Pinterest requires an image or video to create a pin.');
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
  // Note: The board_id must be stored with the account or extracted from account data
  // For now, we'll use the accountId as board_id (assuming it's a board ID)
  // In a future enhancement, users can specify board_id in post metadata or account settings
  
  // Extract board_id from account
  // Pinterest requires numeric board_id, not username
  // Check if account has a stored boardId (could be in accountId if it's numeric, or in metadata)
  let boardId: string | undefined;
  
  // Check if accountId is numeric (it might be a board ID)
  if (/^\d+$/.test(account.accountId)) {
    boardId = account.accountId;
    console.log('Using board ID from accountId:', boardId);
  } else {
    // Try to get from account metadata if it exists
    // Note: accountMetadata is not in the base SocialAccount type, but may be extended
    const accountWithMetadata = account as SocialAccount & { accountMetadata?: { boardId?: string } };
    boardId = accountWithMetadata.accountMetadata?.boardId;
    if (boardId) {
      console.log('Using board ID from accountMetadata:', boardId);
    }
  }
  
  // If no boardId stored, try to fetch user's boards
  if (!boardId) {
    try {
      console.log('Fetching Pinterest boards for account:', account.accountName, 'using API:', apiBaseUrl);
      const boardsResponse = await fetch(`${apiBaseUrl}/v5/boards`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${account.accessToken}`,
          'Content-Type': 'application/json',
        },
      });

      if (!boardsResponse.ok) {
        const errorText = await boardsResponse.text();
        console.error(`Failed to fetch Pinterest boards (${boardsResponse.status}):`, errorText);
        throw new Error(`Pinterest boards API error (${boardsResponse.status}): ${errorText}`);
      }

      const boardsData = await boardsResponse.json();
      console.log('Pinterest boards response:', {
        hasItems: !!boardsData.items,
        itemsLength: boardsData.items?.length || 0,
        responseKeys: Object.keys(boardsData),
      });

      // Pinterest API v5 returns boards in different formats - check both items array and direct array
      // Also handle pagination - if there's a bookmark, try to fetch more boards
      let boards = boardsData.items || boardsData || [];
      const bookmark = boardsData.bookmark;
      
      // If we have a bookmark and no boards, try fetching the next page
      if (bookmark && (!Array.isArray(boards) || boards.length === 0)) {
        console.log('Fetching next page of Pinterest boards with bookmark...');
        const nextPageResponse = await fetch(`${apiBaseUrl}/v5/boards?bookmark=${encodeURIComponent(bookmark)}`, {
          method: 'GET',
          headers: {
            'Authorization': `Bearer ${account.accessToken}`,
            'Content-Type': 'application/json',
          },
        });
        
        if (nextPageResponse.ok) {
          const nextPageData = await nextPageResponse.json();
          boards = nextPageData.items || nextPageData || [];
          console.log(`Found ${boards.length} boards on next page`);
        }
      }
      
      if (Array.isArray(boards) && boards.length > 0) {
        // Use the first board's ID
        boardId = boards[0].id;
        console.log('Using first available Pinterest board:', boardId, 'from board:', boards[0].name || 'unnamed');
        
        // Store the board ID in the account document for future use
        try {
          const accountRef = adminDb.collection('social_accounts').doc(account.id);
          await accountRef.update({
            accountMetadata: {
              boardId: boardId,
            },
          });
          console.log('✓ Stored board ID in account metadata for future use');
        } catch (updateError) {
          console.warn('Could not store board ID in account metadata:', updateError);
          // Continue anyway - we have the board ID for this publish
        }
      } else {
        // No boards found - try to create a default board
        console.log('No boards found, attempting to create a default board using API:', apiBaseUrl);
        try {
          const createBoardResponse = await fetch(`${apiBaseUrl}/v5/boards`, {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${account.accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              name: 'My Pins',
              description: 'Default board for pins',
              privacy: 'PUBLIC',
            }),
          });

          if (createBoardResponse.ok) {
            const newBoardData = await createBoardResponse.json();
            boardId = newBoardData.id;
            console.log('✓ Created default Pinterest board:', boardId);
            
            // Store the board ID in the account document for future use
            try {
              const accountRef = adminDb.collection('social_accounts').doc(account.id);
              await accountRef.update({
                accountMetadata: {
                  boardId: boardId,
                },
              });
              console.log('✓ Stored newly created board ID in account metadata');
            } catch (updateError) {
              console.warn('Could not store board ID in account metadata:', updateError);
              // Continue anyway - we have the board ID for this publish
            }
          } else {
            const errorText = await createBoardResponse.text();
            console.error(`Failed to create Pinterest board (${createBoardResponse.status}):`, errorText);
            throw new Error(`Could not create Pinterest board: ${errorText}`);
          }
        } catch (createError) {
          console.error('Error creating Pinterest board:', createError);
          // Will throw error below if boardId is still missing
        }
      }
    } catch (error) {
      console.error('Error fetching Pinterest boards:', error);
      // Don't throw here - we'll throw below if boardId is still missing
    }
  }

  // If still no boardId, throw error with helpful message
  if (!boardId) {
    throw new Error('Pinterest board ID is required. Please create at least one board in your Pinterest account, or reconnect your Pinterest account to automatically create a default board.');
  }

  const pinData: Record<string, unknown> = {
    board_id: boardId,
    description: postText.substring(0, 500), // Pinterest description limit is 800 chars, but keeping shorter for safety
  };

  if (isVideo && mediaId) {
    // For videos, use video_id source type with media_id
    pinData.media_source = {
      source_type: 'video_id',
      media_id: mediaId,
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
      const isSandboxMode = apiBaseUrl.includes('sandbox');
      
      // Check for authentication failed - could be token mismatch (production token with sandbox API)
      if (response.status === 401 && isSandboxMode && account.refreshToken) {
        // Try refreshing token - this will get a sandbox token
        // But if refresh fails with token mismatch, we'll handle it below
        try {
          console.log('401 in sandbox mode - refreshing token to get sandbox-compatible token...');
          await refreshPinterestToken(account);
          // Retry the request with new sandbox token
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
          // If retry still fails, fall through to error handling below
        } catch (refreshError) {
          const refreshErrorMessage = refreshError instanceof Error ? refreshError.message : String(refreshError);
          // If refresh failed due to token mismatch, mark account and throw appropriate error
          if (refreshErrorMessage.includes('sandbox-compatible') || refreshErrorMessage.includes('authorization grant is invalid')) {
            // Account already marked as inactive in refreshPinterestToken, just throw the error
            throw refreshError;
          }
          console.error('Pinterest token refresh failed:', refreshError);
        }
      }
      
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
            console.error('Pinterest token refresh failed:', refreshError);
          }
        }
        // If refresh failed or no refresh token, mark as needing reconnection
        const accountRef = adminDb.collection('social_accounts').doc(account.id);
        await accountRef.update({
          isActive: false,
          accessToken: admin.firestore.FieldValue.delete(),
          expiresAt: admin.firestore.FieldValue.delete(),
        });
        
        const errorMsg = isSandboxMode 
          ? 'Pinterest access token is not compatible with sandbox API. Please reconnect your Pinterest account in Settings > Social Connections to get a sandbox token.'
          : 'Pinterest access token has expired. Please reconnect your Pinterest account in Settings > Social Connections.';
        throw new Error(errorMsg);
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

