import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import type { ScheduledPost, SocialAccount } from '@/types/database';

const adminDb = getAdminDb();

/**
 * Verify request is from Cloud Tasks
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function verifyCloudTasksRequest(request: NextRequest): boolean {
  const headersList = headers();
  const taskName = headersList.get('X-CloudTasks-TaskName');
  const queueName = headersList.get('X-CloudTasks-QueueName');
  
  // In production, also verify the OIDC token
  return !!(taskName && queueName);
}

/**
 * Publish post to social media platforms
 */

export async function POST(request: NextRequest) {
  try {
    // Verify request is from Cloud Tasks
    if (!verifyCloudTasksRequest(request)) {
      return NextResponse.json(
        { error: 'Unauthorized - must be called from Cloud Tasks' },
        { status: 401 }
      );
    }

    const { postId } = await request.json();

    if (!postId) {
      return NextResponse.json(
        { error: 'Post ID is required' },
        { status: 400 }
      );
    }

    // Fetch the post from Firestore (Admin SDK)
    const postRef = adminDb.collection('posts').doc(postId);
    const postSnap = await postRef.get();

    if (!postSnap.exists) {
      return NextResponse.json(
        { error: 'Post not found' },
        { status: 404 }
      );
    }

    const post = postSnap.data() as ScheduledPost;

    // Check if post is still scheduled
    if (post.status !== 'scheduled') {
      return NextResponse.json(
        { 
          message: 'Post is not in scheduled state', 
          status: post.status 
        },
        { status: 200 }
      );
    }

    // Get the workspace ID from the post
    const workspaceId = post.workspaceId;

    if (!workspaceId) {
      return NextResponse.json(
        { error: 'Workspace ID not found in post' },
        { status: 404 }
      );
    }

    // Get the selected social accounts from the workspace
    const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
    const workspaceSnap = await workspaceRef.get();
    
    if (!workspaceSnap.exists) {
      return NextResponse.json(
        { error: 'Workspace not found' },
        { status: 404 }
      );
    }

    const selectedAccounts = workspaceSnap.data()?.settings?.selectedSocialAccounts || {};

    console.log('Publishing post:', {
      postId,
      platforms: post.platforms,
      selectedAccounts,
      workspaceId
    });

    // If selectedAccounts is empty, this might be a legacy post or manual publish
    // We'll try to find active accounts automatically
    if (Object.keys(selectedAccounts).length === 0) {
      console.log('No accounts selected in workspace settings, will auto-discover active accounts');
    }

    // Publish to each platform
    const supportedPlatforms = ['linkedin', 'x', 'youtube', 'threads', 'facebook', 'instagram', 'reddit', 'tiktok', 'pinterest', 'discord'] as const;
    type SupportedPlatform = typeof supportedPlatforms[number];

    // Handle both cases: platforms can be platform names OR account IDs
    // First, try to filter as platform names
    let filteredPlatforms = (post.platforms as string[])
      .filter((p) => (supportedPlatforms as readonly string[]).includes(p)) as SupportedPlatform[];

    const accountIdsFromPlatforms: string[] = [];
    
    // If no platform names found, assume platforms array contains account IDs
    if (filteredPlatforms.length === 0 && post.platforms.length > 0) {
      console.log('Platforms array contains account IDs, looking up accounts and extracting platforms...');
      const accountsRef = adminDb.collection('social_accounts');
      const platformSet = new Set<SupportedPlatform>();
      
      // Look up each "platform" value - if it's an account ID, get its platform type
      for (const platformOrId of post.platforms as string[]) {
        try {
          const accountSnap = await accountsRef.doc(platformOrId).get();
          if (accountSnap.exists) {
            const accountData = accountSnap.data();
            if (accountData && accountData.workspaceId === workspaceId && accountData.isActive) {
              const platform = accountData.platform;
              if ((supportedPlatforms as readonly string[]).includes(platform)) {
                platformSet.add(platform as SupportedPlatform);
                accountIdsFromPlatforms.push(platformOrId);
                console.log(`Found active account: ${accountData.accountName} (${platform}) - ID: ${platformOrId}`);
              }
            }
          }
        } catch (error) {
          console.warn(`Could not look up account ${platformOrId}:`, error);
        }
      }
      
      // Get unique platforms from the set
      filteredPlatforms = Array.from(platformSet);
      console.log(`Converted ${post.platforms.length} account ID(s) to ${filteredPlatforms.length} platform(s):`, filteredPlatforms);
    }

    if (filteredPlatforms.length === 0) {
      return NextResponse.json(
        { error: 'No supported platforms found. Check that accounts are connected and active.' },
        { status: 400 }
      );
    }

    const results = await Promise.allSettled(
      filteredPlatforms.map(async (platform) => {
        // If we found account IDs from the platforms array, use those for this platform
        let validAccountIds: string[] = [];
        
        // First, check if we have account IDs from the platforms array for this platform
        if (accountIdsFromPlatforms.length > 0) {
          // Verify which account IDs belong to this platform
          for (const accountId of accountIdsFromPlatforms) {
            try {
              const accountSnap = await adminDb.collection('social_accounts').doc(accountId).get();
              if (accountSnap.exists) {
                const accountData = accountSnap.data();
                if (accountData?.platform === platform && accountData?.workspaceId === workspaceId && accountData?.isActive) {
                  validAccountIds.push(accountId);
                }
              }
            } catch (error) {
              console.warn(`Could not verify account ${accountId}:`, error);
            }
          }
        }
        
        // If still no accounts, try workspace settings
        if (validAccountIds.length === 0) {
          const accountIds = (selectedAccounts as Record<string, string[]>)[platform] || [];
          validAccountIds = accountIds.filter(id => id && typeof id === 'string' && id.trim().length > 0);
        }
        
        // If still no accounts, fallback to finding any active account for this platform
        if (validAccountIds.length === 0) {
          console.log(`No accounts found for ${platform}, searching for active accounts...`);
          const accountsRef = adminDb.collection('social_accounts');
          const accountsQuery = await accountsRef
            .where('workspaceId', '==', workspaceId)
            .where('platform', '==', platform)
            .where('isActive', '==', true)
            .limit(10)
            .get();
          
          if (!accountsQuery.empty) {
            validAccountIds = accountsQuery.docs.map(doc => doc.id);
            console.log(`Found ${validAccountIds.length} active ${platform} account(s):`, validAccountIds);
          } else {
            throw new Error(`No active ${platform} accounts found for workspace. Please connect a ${platform} account first.`);
          }
        }
        
        return publishToSocialMedia(platform, post, validAccountIds);
      })
    );

    // Build platform status object
    const platformStatus: { [key: string]: string } = {};
    filteredPlatforms.forEach((platform, index) => {
      platformStatus[platform] = results[index].status === 'fulfilled' ? 'success' : 'failed';
    });
    
    console.log('Built platformStatus object:', JSON.stringify(platformStatus));

    // Check if any failed
    const failures = results.filter(r => r.status === 'rejected');
    const successes = results.filter(r => r.status === 'fulfilled');

    // Log detailed failure reasons
    if (failures.length > 0) {
      console.error('Publishing failures:', failures.map(f => ({
        reason: f.reason instanceof Error ? f.reason.message : String(f.reason),
        stack: f.reason instanceof Error ? f.reason.stack : undefined
      })));
    }

    console.log('Publishing results:', {
      platformStatus,
      failures: failures.length,
      successes: successes.length,
      failureReasons: failures.map(f => f.reason instanceof Error ? f.reason.message : String(f.reason))
    });

    if (failures.length > 0 && successes.length === 0) {
      // All platforms failed
      await postRef.update({
        status: 'failed',
        errorMessage: `Failed to publish to all platform(s)`,
        platformStatus,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      const errorMessages = failures.map(f => {
        const reason = f.reason instanceof Error ? f.reason.message : String(f.reason);
        return reason;
      });
      
      return NextResponse.json(
        { 
          error: 'Failed to publish to all platforms', 
          failures: errorMessages,
          platformStatus 
        },
        { status: 500 }
      );
    } else if (failures.length > 0) {
      // Some platforms failed, some succeeded
      await postRef.update({
        status: 'published',
        publishedAt: admin.firestore.FieldValue.serverTimestamp(),
        platformStatus,
        errorMessage: `Failed to publish to ${failures.length} platform(s)`,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      return NextResponse.json({
        message: 'Post published with some failures',
        postId,
        platforms: post.platforms,
        platformStatus,
        warnings: failures.map(f => f.reason)
      });
    }

    // All platforms succeeded
    console.log('Updating post with platformStatus:', platformStatus);
    await postRef.update({
      status: 'published',
      publishedAt: admin.firestore.FieldValue.serverTimestamp(),
      platformStatus,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    console.log('Post updated successfully with status:', 'published');

    return NextResponse.json({
      message: 'Post published successfully',
      postId,
      platforms: post.platforms,
      platformStatus
    });

  } catch (error) {
    console.error('Error publishing post:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

/**
 * Publish to social media platform
 */
async function publishToSocialMedia(
  platform: 'linkedin' | 'x' | 'youtube' | 'threads' | 'facebook' | 'instagram' | 'reddit' | 'tiktok' | 'pinterest' | 'discord',
  post: ScheduledPost,
  selectedAccountIds: string[]
): Promise<void> {
  console.log(`Publishing to ${platform}:`, {
    selectedAccountIds,
    accountCount: selectedAccountIds.length
  });

  if (selectedAccountIds.length === 0) {
    console.warn(`No accounts selected for platform: ${platform}`);
    throw new Error(`No accounts selected for platform: ${platform}`);
  }

  // Get social accounts (filter out null/undefined/empty IDs)
  const accountsRef = adminDb.collection('social_accounts');
  const accounts: SocialAccount[] = [];
  const validAccountIds = selectedAccountIds.filter(id => id && typeof id === 'string' && id.trim().length > 0);
  
  for (const id of validAccountIds) {
    const accountSnap = await accountsRef.doc(id).get();
    if (accountSnap.exists) {
      const accountData = accountSnap.data() as Omit<SocialAccount, 'id'>;
      accounts.push({ id: accountSnap.id, ...accountData });
      console.log(`Found account: ${accountData.accountName} (${accountData.platform})`);
    } else {
      console.warn(`Account not found: ${id}`);
    }
  }

  if (accounts.length === 0) {
    throw new Error(`No valid accounts found for platform: ${platform}`);
  }

  // Publish to each account
  for (const account of accounts) {
    console.log(`Publishing to ${platform} account: ${account.accountName}`);
    if (platform === 'linkedin') {
      await publishToLinkedIn(account, post);
    } else if (platform === 'x') {
      await publishToX(account, post);
    } else if (platform === 'youtube') {
      await publishToYouTube(account, post);
    } else if (platform === 'threads') {
      await publishToThreads(account, post);
    } else if (platform === 'facebook') {
      await publishToFacebook(account, post);
    } else if (platform === 'instagram') {
      await publishToInstagram(account, post);
    } else if (platform === 'reddit') {
      await publishToReddit(account, post);
    } else if (platform === 'tiktok') {
      await publishToTikTok(account, post);
    } else if (platform === 'pinterest') {
      await publishToPinterest(account, post);
    } else if (platform === 'discord') {
      await publishToDiscord(account, post);
    }
  }
}

/**
 * Publish to LinkedIn
 */
async function publishToLinkedIn(account: SocialAccount, post: ScheduledPost): Promise<void> {
  // LinkedIn accountId might already be a URN (from OpenID Connect) or just an ID
  // Handle both cases: if it's already a URN, use it directly; otherwise construct it
  let author: string;
  if (account.accountId.startsWith('urn:li:')) {
    // Already a URN, use it directly
    author = account.accountId;
  } else {
    // Extract numeric ID or use as-is, then construct URN
    author = account.accountType === 'organization' 
      ? `urn:li:organization:${account.accountId}`
      : `urn:li:person:${account.accountId}`;
  }

  const shareData = {
    author,
    lifecycleState: 'PUBLISHED',
    specificContent: {
      'com.linkedin.ugc.ShareContent': {
        shareCommentary: {
          text: post.content.text
        },
        shareMediaCategory: 'NONE'
      }
    },
    visibility: {
      'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC'
    }
  };

  console.log('Publishing to LinkedIn:', {
    accountId: account.accountId,
    accountType: account.accountType,
    author: author,
    contentLength: post.content.text?.length || 0
  });

  const response = await fetch('https://api.linkedin.com/v2/ugcPosts', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${account.accessToken}`,
      'Content-Type': 'application/json',
      'X-Restli-Protocol-Version': '2.0.0',
      'LinkedIn-Version': '202401'
    },
    body: JSON.stringify(shareData)
  });

  if (!response.ok) {
    const errorText = await response.text();
    let errorMessage = `LinkedIn API error (${response.status}): ${errorText}`;
    let isDuplicate = false;
    
    // Try to parse error if it's JSON
    try {
      const errorJson = JSON.parse(errorText);
      if (errorJson.message) {
        errorMessage = `LinkedIn API error (${response.status}): ${errorJson.message}`;
        
        // Check for duplicate post error
        if (errorJson.message.includes('duplicate') || 
            errorJson.message.includes('Duplicate') ||
            errorJson.errorDetails?.inputErrors?.some((e: { code?: string }) => e.code === 'DUPLICATE_POST')) {
          isDuplicate = true;
          errorMessage = 'Content is a duplicate of an existing LinkedIn post';
        }
      }
      if (errorJson.serviceErrorCode) {
        errorMessage += ` | Code: ${errorJson.serviceErrorCode}`;
      }
    } catch {
      // Not JSON, use text as-is
      // Also check plain text for duplicate
      if (errorText.includes('duplicate') || errorText.includes('Duplicate')) {
        isDuplicate = true;
        errorMessage = 'Content is a duplicate of an existing LinkedIn post';
      }
    }
    
    // Handle duplicate posts gracefully - treat as success since content was already posted
    if (isDuplicate && response.status === 422) {
      console.log('LinkedIn duplicate post detected (content already posted):', {
        accountName: account.accountName,
        accountId: account.accountId,
        message: errorMessage
      });
      // Return success for duplicates - the content is already on LinkedIn
      console.log(`Published to LinkedIn account: ${account.accountName} (duplicate - already posted)`);
      return;
    }
    
    console.error('LinkedIn publish failed:', {
      status: response.status,
      statusText: response.statusText,
      error: errorText,
      author: author,
      accountId: account.accountId,
      accountType: account.accountType
    });
    
    throw new Error(errorMessage);
  }

  const responseData = await response.json();
  console.log(`Published to LinkedIn account: ${account.accountName}`, {
    postId: responseData.id || 'unknown'
  });
}

/**
 * Publish to X via API v2 using user-context OAuth 2.0 token
 */
async function publishToX(account: SocialAccount, post: ScheduledPost): Promise<void> {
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
        // Extract the path from the Firebase Storage URL
        const pathMatch = mediaUrl.match(/\/o\/(.+?)\?/);
        if (!pathMatch || !pathMatch[1]) {
          const error = `Invalid Firebase Storage URL format: ${mediaUrl}`;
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
        const [fileBuffer] = await file.download();
        
        // Get file metadata to determine content type
        const [metadata] = await file.getMetadata();
        const contentType = metadata.contentType || 'image/jpeg';
        
        console.log('✓ Downloaded media:', {
          path,
          size: fileBuffer.length,
          contentType
        });
        
        // Upload to X Media API v2 (designed for OAuth 2.0)
        // Docs: https://docs.x.com/x-api/media/upload-media
        // Convert Buffer to ArrayBuffer for Blob
        const arrayBuffer = fileBuffer.buffer.slice(
          fileBuffer.byteOffset,
          fileBuffer.byteOffset + fileBuffer.byteLength
        ) as ArrayBuffer;
        
        // Use tweet_image category for all tweet media (images, GIFs, videos)
        // Per X API v2 docs: https://docs.x.com/x-api/media/upload-media
        const mediaCategory = 'tweet_image';
        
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
        
        const uploadResponse = await fetch('https://api.x.com/2/media/upload', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${account.accessToken}`,
          },
          body: formData
        });

        console.log('X Media API response status:', uploadResponse.status, uploadResponse.statusText);

        if (!uploadResponse.ok) {
          const errorText = await uploadResponse.text();
          console.error('❌ X Media upload error:', {
            status: uploadResponse.status,
            statusText: uploadResponse.statusText,
            error: errorText
          });
          mediaErrors.push(`Failed to upload media to X (${uploadResponse.status}): ${errorText}`);
          
          // If it's an auth error, don't continue trying to upload more media
          if (uploadResponse.status === 401 || uploadResponse.status === 403) {
            console.error('⚠️  Authentication error - X OAuth token may be missing media upload scope');
            break;
          }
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

  // Create tweet with optional media
  const tweetPayload: { text: string; media?: { media_ids: string[] } } = {
    text: tweetText
  };

  if (mediaIds.length > 0) {
    tweetPayload.media = { media_ids: mediaIds };
    console.log('Including media in tweet:', mediaIds);
  }

  const response = await fetch('https://api.x.com/2/tweets', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${account.accessToken}`,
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
    
    // Surface common auth errors more clearly
    if (response.status === 401 || response.status === 403) {
      throw new Error(`X API auth error (${response.status}): token may be expired or missing scopes. ${errorText}`);
    }
    throw new Error(`X API error (${response.status}): ${errorText}`);
  }

  const data = await response.json();
  console.log(`✓ Successfully published tweet ${data?.data?.id || ''} to X account: ${account.accountName}`);
}

/**
 * Publish to YouTube
 * YouTube primarily supports video uploads, so we'll upload the first video from mediaUrls
 * If no video is provided, we'll throw an error explaining that YouTube requires video content
 */
async function publishToYouTube(account: SocialAccount, post: ScheduledPost): Promise<void> {
  console.log('Publishing to YouTube:', {
    accountName: account.accountName,
    accountId: account.accountId,
    hasAccessToken: !!account.accessToken,
    contentLength: post.content?.text?.length || 0,
    mediaCount: post.content?.mediaUrls?.length || 0
  });

  if (!account.accessToken) {
    console.error('No access token for YouTube account:', account.accountName);
    throw new Error(`No YouTube access token found for account: ${account.accountName}`);
  }

  const postText = post.content?.text?.trim() || '';
  
  // YouTube requires video content - check if we have video media
  if (!post.content?.mediaUrls || post.content.mediaUrls.length === 0) {
    throw new Error('YouTube requires video content. Please add a video file to your post.');
  }

  // Find the first video file
  let videoPath: string | null = null;
  let videoContentType: string = 'video/mp4';

  for (const mediaUrl of post.content.mediaUrls) {
    try {
      // Extract the path from the Firebase Storage URL
      const pathMatch = mediaUrl.match(/\/o\/(.+?)\?/);
      if (!pathMatch || !pathMatch[1]) {
        console.warn(`Invalid Firebase Storage URL format: ${mediaUrl}`);
        continue;
      }

      const path = decodeURIComponent(pathMatch[1]);
      
      // Check if this is a video file
      const isVideo = /\.(mp4|mov|avi|wmv|flv|webm|mkv)$/i.test(path);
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
      const contentType = metadata.contentType || 'video/mp4';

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
    throw new Error('No video file found in post media. YouTube requires video content.');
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

  // Prepare video metadata for YouTube
  const videoTitle = postText || `Post from ${new Date().toLocaleDateString()}`;
  const videoDescription = postText || '';
  const videoTags = post.content.hashtags?.join(',') || '';

  // YouTube Data API v3 - Resumable upload
  // Step 1: Initialize resumable upload
  const videoMetadata = {
    snippet: {
      title: videoTitle.substring(0, 100), // YouTube title limit is 100 chars
      description: videoDescription.substring(0, 5000), // YouTube description limit is 5000 chars
      tags: videoTags.split(',').map(tag => tag.trim().substring(0, 30)).filter(Boolean),
      categoryId: '22', // People & Blogs category
    },
    status: {
      privacyStatus: 'public', // Can be changed to 'unlisted' or 'private' if needed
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

    // Try to refresh token if expired
    if (initiateResponse.status === 401 && account.refreshToken) {
      throw new Error('YouTube access token expired. Please reconnect your YouTube account.');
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

  console.log(`✓ Successfully published to YouTube channel: ${account.accountName}, video ID: ${videoId}`);

  // Optional: Return video URL for reference
  return;
}

/**
 * Publish to Threads
 * Threads API uses a two-step process: create container, then publish
 */
async function publishToThreads(account: SocialAccount, post: ScheduledPost): Promise<void> {
  console.log('Publishing to Threads:', {
    accountName: account.accountName,
    accountId: account.accountId,
    hasAccessToken: !!account.accessToken,
    contentLength: post.content?.text?.length || 0
  });

  if (!account.accessToken) {
    console.error('No access token for Threads account:', account.accountName);
    throw new Error(`No Threads access token found for account: ${account.accountName}`);
  }

  const postText = post.content?.text?.trim();
  if (!postText) {
    throw new Error('Post text is required for Threads');
  }

  // Step 1: Create a media container
  const containerResponse = await fetch(`https://graph.threads.net/v1.0/${account.accountId}/threads`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      media_type: 'TEXT',
      text: postText,
      access_token: account.accessToken
    })
  });

  if (!containerResponse.ok) {
    const errorText = await containerResponse.text();
    console.error('Threads container creation error:', {
      status: containerResponse.status,
      statusText: containerResponse.statusText,
      error: errorText,
      accountName: account.accountName
    });
    throw new Error(`Threads API error (${containerResponse.status}): ${errorText}`);
  }

  const containerData = await containerResponse.json();
  const creationId = containerData.id;

  if (!creationId) {
    throw new Error('Failed to get container ID from Threads API');
  }

  // Step 2: Publish the container
  const publishResponse = await fetch(`https://graph.threads.net/v1.0/${account.accountId}/threads_publish`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      creation_id: creationId,
      access_token: account.accessToken
    })
  });

  if (!publishResponse.ok) {
    const errorText = await publishResponse.text();
    console.error('Threads publish error:', {
      status: publishResponse.status,
      statusText: publishResponse.statusText,
      error: errorText,
      accountName: account.accountName
    });
    throw new Error(`Threads publish error (${publishResponse.status}): ${errorText}`);
  }

  const publishData = await publishResponse.json();
  console.log(`✓ Successfully published to Threads account: ${account.accountName}, post ID: ${publishData.id || ''}`);
}

/**
 * Publish to Facebook Page
 */
async function publishToFacebook(account: SocialAccount, post: ScheduledPost): Promise<void> {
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

  const postText = post.content?.text?.trim();
  if (!postText) {
    throw new Error('Post text is required for Facebook');
  }

  // Publish to Facebook Page using the Graph API
  // All Facebook accounts are now pages only
  const endpoint = `https://graph.facebook.com/v18.0/${account.accountId}/feed`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: postText,
      access_token: account.accessToken
    })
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
      throw new Error(`Facebook API auth error (${response.status}): token may be expired or missing permissions. ${errorText}`);
    }
    throw new Error(`Facebook API error (${response.status}): ${errorText}`);
  }

  const data = await response.json();
  console.log(`✓ Successfully published to Facebook page: ${account.accountName}, post ID: ${data.id || ''}`);
}

/**
 * Publish to Instagram
 * Instagram Graph API uses a two-step process: create container, then publish
 */
async function publishToInstagram(account: SocialAccount, post: ScheduledPost): Promise<void> {
  console.log('Publishing to Instagram:', {
    accountName: account.accountName,
    accountId: account.accountId,
    hasAccessToken: !!account.accessToken,
    contentLength: post.content?.text?.length || 0,
    mediaCount: post.content?.mediaUrls?.length || 0
  });

  if (!account.accessToken) {
    console.error('No access token for Instagram account:', account.accountName);
    throw new Error(`No Instagram access token found for account: ${account.accountName}`);
  }

  const postText = post.content?.text?.trim() || '';
  const instagramAccountId = account.accountId;

  // Instagram supports photo and video posts
  // For photo posts: image_url is required
  // For video posts: media_type=VIDEO and video_url is required

  let mediaType = 'IMAGE';
  let imageUrl: string | null = null;
  let videoUrl: string | null = null;

  // Check if we have media files
  if (post.content?.mediaUrls && post.content.mediaUrls.length > 0) {
    // Find the first media file
    for (const mediaUrl of post.content.mediaUrls) {
      try {
        // Extract the path from the Firebase Storage URL
        const pathMatch = mediaUrl.match(/\/o\/(.+?)\?/);
        if (!pathMatch || !pathMatch[1]) {
          console.warn(`Invalid Firebase Storage URL format: ${mediaUrl}`);
          continue;
        }

        const path = decodeURIComponent(pathMatch[1]);
        
        // Check if this is a video file
        const isVideo = /\.(mp4|mov|avi|wmv|flv|webm|mkv)$/i.test(path);
        
        if (isVideo) {
          // Get a public URL for the video
          const bucket = admin.storage().bucket();
          const file = bucket.file(path);
          
          const [exists] = await file.exists();
          if (!exists) {
            console.warn(`File not found in storage: ${path}`);
            continue;
          }

          // Get signed URL for video (valid for 1 hour)
          const [signedUrl] = await file.getSignedUrl({
            action: 'read',
            expires: Date.now() + 3600000, // 1 hour
          });
          
          videoUrl = signedUrl;
          mediaType = 'VIDEO';
          break;
        } else {
          // Get a public URL for the image
          const bucket = admin.storage().bucket();
          const file = bucket.file(path);
          
          const [exists] = await file.exists();
          if (!exists) {
            console.warn(`File not found in storage: ${path}`);
            continue;
          }

          // Get signed URL for image (valid for 1 hour)
          const [signedUrl] = await file.getSignedUrl({
            action: 'read',
            expires: Date.now() + 3600000, // 1 hour
          });
          
          imageUrl = signedUrl;
          mediaType = 'IMAGE';
          break; // Use first image
        }
      } catch (error) {
        console.error(`Error processing media file ${mediaUrl}:`, error);
        continue;
      }
    }
  }

  // Instagram requires at least one image for IMAGE posts
  if (mediaType === 'IMAGE' && !imageUrl) {
    throw new Error('Instagram requires at least one image for photo posts. Please add an image to your post.');
  }

  // Instagram requires a video URL for VIDEO posts
  if (mediaType === 'VIDEO' && !videoUrl) {
    throw new Error('Instagram video posts require a video URL. Please check your media file.');
  }

  // Step 1: Create a media container
  const containerPayload: Record<string, string> = {
    access_token: account.accessToken,
  };

  if (mediaType === 'IMAGE') {
    containerPayload.image_url = imageUrl!;
    if (postText) {
      containerPayload.caption = postText;
    }
  } else {
    containerPayload.media_type = 'VIDEO';
    containerPayload.video_url = videoUrl!;
    if (postText) {
      containerPayload.caption = postText;
    }
  }

  // Determine which API endpoint to use based on login type
  // Business Login for Instagram uses graph.instagram.com
  // Facebook Login for Business uses graph.facebook.com
  // Reference: https://developers.facebook.com/docs/instagram-platform/content-publishing/
  const isBusinessLogin = account.loginType === 'instagram_business_login';
  const apiHost = isBusinessLogin ? 'https://graph.instagram.com' : 'https://graph.facebook.com';
  
  console.log('Creating Instagram media container...', {
    mediaType,
    hasCaption: !!postText,
    accountId: instagramAccountId,
    loginType: isBusinessLogin ? 'Business Login for Instagram' : 'Facebook Login for Business',
    apiHost
  });

  const containerResponse = await fetch(
    `${apiHost}/v18.0/${instagramAccountId}/media`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(containerPayload),
    }
  );

  if (!containerResponse.ok) {
    const errorText = await containerResponse.text();
    console.error('Instagram container creation error:', {
      status: containerResponse.status,
      statusText: containerResponse.statusText,
      error: errorText,
      accountName: account.accountName
    });
    
    if (containerResponse.status === 401 || containerResponse.status === 403) {
      throw new Error(`Instagram API auth error (${containerResponse.status}): token may be expired or missing permissions. ${errorText}`);
    }
    throw new Error(`Instagram API error (${containerResponse.status}): ${errorText}`);
  }

  const containerData = await containerResponse.json();
  const creationId = containerData.id;

  if (!creationId) {
    throw new Error('Failed to get container ID from Instagram API');
  }

  console.log('Instagram container created:', creationId);

  // Step 2: Publish the container
  const publishPayload = {
    creation_id: creationId,
    access_token: account.accessToken,
  };

  console.log('Publishing Instagram container...');

  const publishResponse = await fetch(
    `${apiHost}/v18.0/${instagramAccountId}/media_publish`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(publishPayload),
    }
  );

  if (!publishResponse.ok) {
    const errorText = await publishResponse.text();
    console.error('Instagram publish error:', {
      status: publishResponse.status,
      statusText: publishResponse.statusText,
      error: errorText,
      accountName: account.accountName,
      creationId
    });
    throw new Error(`Instagram publish error (${publishResponse.status}): ${errorText}`);
  }

  const publishData = await publishResponse.json();
  console.log(`✓ Successfully published to Instagram account: ${account.accountName}, post ID: ${publishData.id || ''}`);
}

/**
 * Publish to Reddit
 * Reddit API allows posting to subreddits. We'll post as a text post.
 * Note: Reddit requires the subreddit to be specified. For now, we'll use the user's profile
 * or allow it to be configured later via post content metadata.
 */
async function publishToReddit(account: SocialAccount, post: ScheduledPost): Promise<void> {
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

  // Reddit API endpoint for submitting a post
  // POST /api/submit requires: sr (subreddit), kind (self for text, link for link), title, text
  const submitData = new URLSearchParams({
    sr: subreddit,
    kind: 'self', // Text post
    title: postText.substring(0, 300), // Reddit title limit is 300 chars
    text: postText.substring(0, 40000), // Reddit text limit is 40000 chars
    api_type: 'json',
  });

  const response = await fetch('https://oauth.reddit.com/api/submit', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${account.accessToken}`,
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
    
    if (response.status === 401 || response.status === 403) {
      throw new Error(`Reddit API auth error (${response.status}): token may be expired or missing permissions. ${errorText}`);
    }
    throw new Error(`Reddit API error (${response.status}): ${errorText}`);
  }

  const data = await response.json();
  
  // Reddit API returns {json: {data: {id: ...}}}
  const postId = data?.json?.data?.id || data?.data?.id;
  console.log(`✓ Successfully published to Reddit (${subreddit}): ${account.accountName}, post ID: ${postId || ''}`);
}

/**
 * Publish to TikTok
 * TikTok Content Posting API requires video upload
 * Docs: https://developers.tiktok.com/doc/content-posting-api-overview/
 */
async function publishToTikTok(account: SocialAccount, post: ScheduledPost): Promise<void> {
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
      // Extract the path from the Firebase Storage URL
      const pathMatch = mediaUrl.match(/\/o\/(.+?)\?/);
      if (!pathMatch || !pathMatch[1]) {
        console.warn(`Invalid Firebase Storage URL format: ${mediaUrl}`);
        continue;
      }

      const path = decodeURIComponent(pathMatch[1]);
      
      // Check if this is a video file
      const isVideo = /\.(mp4|mov|avi|wmv|flv|webm|mkv)$/i.test(path);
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
      const contentType = metadata.contentType || 'video/mp4';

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
          chunk_size: 10000000, // 10MB chunks
          total_chunk_count: Math.ceil(fileBuffer.length / 10000000),
        },
        post_info: {
          title: postText.substring(0, 150), // TikTok title limit is 150 chars
          privacy_level: 'PUBLIC_TO_EVERYONE', // Can be 'PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'SELF_ONLY'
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

    // Try to refresh token if expired
    if (initUploadResponse.status === 401 && account.refreshToken) {
      throw new Error('TikTok access token expired. Please reconnect your TikTok account.');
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
      const videoId = statusData.data?.video_id || statusData.video_id;
      console.log(`✓ Successfully published to TikTok account: ${account.accountName}, video ID: ${videoId || publishId}`);
      return;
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

/**
 * Publish to Pinterest
 * Pinterest API allows creating pins on boards
 * Docs: https://developers.pinterest.com/docs/api/v5/#operation/pins/create
 * Note: Pinterest requires an image URL and a board ID
 */
async function publishToPinterest(account: SocialAccount, post: ScheduledPost): Promise<void> {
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
  
  // Pinterest requires an image - check if we have media files
  if (!post.content?.mediaUrls || post.content.mediaUrls.length === 0) {
    throw new Error('Pinterest requires an image. Please add an image to your post.');
  }

  // Find the first image file
  let imageUrl: string | null = null;

  for (const mediaUrl of post.content.mediaUrls) {
    try {
      // Extract the path from the Firebase Storage URL
      const pathMatch = mediaUrl.match(/\/o\/(.+?)\?/);
      if (!pathMatch || !pathMatch[1]) {
        console.warn(`Invalid Firebase Storage URL format: ${mediaUrl}`);
        continue;
      }

      const path = decodeURIComponent(pathMatch[1]);
      
      // Check if this is an image file
      const isImage = /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(path);
      if (!isImage) {
        console.log(`Skipping non-image file: ${path}`);
        continue;
      }

      // Get a signed URL for the image (valid for 1 hour)
      const bucket = admin.storage().bucket();
      const file = bucket.file(path);
      
      const [exists] = await file.exists();
      if (!exists) {
        console.warn(`File not found in storage: ${path}`);
        continue;
      }

      // Get signed URL for image (valid for 1 hour)
      const [signedUrl] = await file.getSignedUrl({
        action: 'read',
        expires: Date.now() + 3600000, // 1 hour
      });
      
      imageUrl = signedUrl;
      break; // Use first image
    } catch (error) {
      console.error(`Error processing media file ${mediaUrl}:`, error);
      continue;
    }
  }

  if (!imageUrl) {
    throw new Error('No image file found in post media. Pinterest requires an image to create a pin.');
  }

  console.log('Found image for Pinterest pin:', { imageUrl: imageUrl.substring(0, 100) + '...' });

  // Pinterest API v5 - Create Pin
  // Docs: https://developers.pinterest.com/docs/api/v5/#operation/pins/create
  // Note: The board_id must be stored with the account or extracted from account data
  // For now, we'll use the accountId as board_id (assuming it's a board ID)
  // In a future enhancement, users can specify board_id in post metadata or account settings
  
  // Extract board_id from account (could be stored in account metadata)
  // If accountId is the board ID, use it; otherwise, we need to fetch available boards
  // For simplicity, using accountId as board_id - this should be enhanced to store board info
  const boardId = account.accountId;

  const pinData = {
    board_id: boardId,
    media_source: {
      source_type: 'image_url',
      url: imageUrl,
    },
    description: postText.substring(0, 500), // Pinterest description limit is 800 chars, but keeping shorter for safety
  };

  const response = await fetch('https://api.pinterest.com/v5/pins', {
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
      throw new Error(`Pinterest API auth error (${response.status}): token may be expired or missing permissions. ${errorText}`);
    }
    throw new Error(`Pinterest API error (${response.status}): ${errorText}`);
  }

  const data = await response.json();
  const pinId = data?.id || '';
  console.log(`✓ Successfully published to Pinterest board: ${account.accountName}, pin ID: ${pinId}`);
}

/**
 * Publish to Discord
 * Discord supports posting via webhooks or bot tokens.
 * For simplicity, we'll use webhook URLs. Users need to provide webhook URLs for channels.
 * Webhook URLs are typically stored in the account metadata.
 * 
 * Note: If webhook URL is not available, we'll attempt to use OAuth token to post via API,
 * but this requires bot permissions and the bot to be in the server.
 */
async function publishToDiscord(account: SocialAccount, post: ScheduledPost): Promise<void> {
  console.log('Publishing to Discord:', {
    accountName: account.accountName,
    accountId: account.accountId,
    hasAccessToken: !!account.accessToken,
    contentLength: post.content?.text?.length || 0,
    mediaCount: post.content?.mediaUrls?.length || 0
  });

  const postText = post.content?.text?.trim();
  if (!postText) {
    throw new Error('Post text is required for Discord');
  }

  // Check for webhook URL in account metadata
  // Webhook URLs are stored in the webhookUrl field of the SocialAccount
  let webhookUrl: string | null = null;
  
  // First, check if webhookUrl is set in the account
  if (account.webhookUrl) {
    webhookUrl = account.webhookUrl;
  } 
  // Fallback: check if accountId looks like a webhook URL (for backward compatibility)
  else if (account.accountId && account.accountId.startsWith('https://discord.com/api/webhooks/')) {
    webhookUrl = account.accountId;
  } 
  // If no webhook URL is configured, throw an error
  else {
    throw new Error('Discord webhook URL not configured. Please configure a webhook URL for this Discord channel in your social account settings.');
  }

  // Discord webhook payload
  const webhookPayload: {
    content: string;
    embeds?: Array<{
      description?: string;
      image?: { url: string };
      color?: number;
    }>;
    username?: string;
    avatar_url?: string;
  } = {
    content: postText.substring(0, 2000), // Discord message limit is 2000 characters
    username: account.accountName,
  };

  // Add profile image as avatar if available
  if (account.profileImageUrl) {
    webhookPayload.avatar_url = account.profileImageUrl;
  }

  // Add media as embed if available (Discord webhooks support images in embeds)
  if (post.content?.mediaUrls && post.content.mediaUrls.length > 0) {
    // Use the first image URL
    const firstImageUrl = post.content.mediaUrls[0];
    webhookPayload.embeds = [
      {
        description: postText.length > 2000 ? postText.substring(2000) : undefined,
        image: {
          url: firstImageUrl,
        },
        color: 0x5865F2, // Discord brand color
      },
    ];
  }

  // Post to Discord webhook
  const response = await fetch(webhookUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(webhookPayload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error('Discord webhook error:', {
      status: response.status,
      statusText: response.statusText,
      error: errorText,
      accountName: account.accountName,
    });
    
    if (response.status === 404) {
      throw new Error(`Discord webhook not found. The webhook URL may be invalid or deleted.`);
    }
    throw new Error(`Discord webhook error (${response.status}): ${errorText}`);
  }

  const data = await response.json();
  console.log(`✓ Successfully published to Discord channel: ${account.accountName}, message ID: ${data?.id || ''}`);
}

