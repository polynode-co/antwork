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

    // Get the campaign to find the workspace
    const campaignRef = adminDb.collection('campaigns').doc(post.campaignId);
    const campaignSnap = await campaignRef.get();
    
    if (!campaignSnap.exists) {
      return NextResponse.json(
        { error: 'Campaign not found' },
        { status: 404 }
      );
    }

    const campaign = campaignSnap.data();
    const workspaceId = campaign?.workspaceId;

    if (!workspaceId) {
      return NextResponse.json(
        { error: 'Workspace ID not found in campaign' },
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

    // Publish to each platform
    const supportedPlatforms = ['linkedin', 'x', 'youtube', 'threads', 'facebook'] as const;
    type SupportedPlatform = typeof supportedPlatforms[number];

    const filteredPlatforms = (post.platforms as string[])
      .filter((p) => (supportedPlatforms as readonly string[]).includes(p)) as SupportedPlatform[];

    if (filteredPlatforms.length === 0) {
      return NextResponse.json(
        { error: 'No supported platforms selected' },
        { status: 400 }
      );
    }

    const results = await Promise.allSettled(
      filteredPlatforms.map((platform) => 
        publishToSocialMedia(platform, post, (selectedAccounts as Record<string, string[]>)[platform] || [])
      )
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

    console.log('Publishing results:', {
      platformStatus,
      failures: failures.length,
      successes: successes.length
    });

    if (failures.length > 0 && successes.length === 0) {
      // All platforms failed
      await postRef.update({
        status: 'failed',
        errorMessage: `Failed to publish to all platform(s)`,
        platformStatus,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      return NextResponse.json(
        { 
          error: 'Failed to publish to all platforms', 
          failures: failures.map(f => f.reason),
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
  platform: 'linkedin' | 'x' | 'youtube' | 'threads' | 'facebook',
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

  // Get social accounts
  const accountsRef = adminDb.collection('social_accounts');
  const accounts: SocialAccount[] = [];
  for (const id of selectedAccountIds) {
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
    }
  }
}

/**
 * Publish to LinkedIn
 */
async function publishToLinkedIn(account: SocialAccount, post: ScheduledPost): Promise<void> {
  const author = account.accountType === 'organization' 
    ? `urn:li:organization:${account.accountId}`
    : `urn:li:person:${account.accountId}`;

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

  const response = await fetch('https://api.linkedin.com/v2/ugcPosts', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${account.accessToken}`,
      'Content-Type': 'application/json',
      'X-Restli-Protocol-Version': '2.0.0'
    },
    body: JSON.stringify(shareData)
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`LinkedIn API error: ${error}`);
  }

  console.log(`Published to LinkedIn account: ${account.accountName}`);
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
 * Publish to YouTube (placeholder)
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
async function publishToYouTube(account: SocialAccount, post: ScheduledPost): Promise<void> {
  console.log(`Publishing to YouTube account: ${account.accountName}`);
  // TODO: Implement YouTube API publishing
  throw new Error('YouTube publishing not yet implemented');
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
  // accountType can be 'page', 'personal', 'organization', or undefined
  // For Facebook, we check if it's a page or personal account
  const endpoint = (account.accountType as string) === 'page' 
    ? `https://graph.facebook.com/v18.0/${account.accountId}/feed`
    : `https://graph.facebook.com/v18.0/me/feed`;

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
  console.log(`✓ Successfully published to Facebook ${account.accountType || 'account'}: ${account.accountName}, post ID: ${data.id || ''}`);
}

