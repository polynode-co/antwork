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

    // Get the campaign to find the project
    const campaignRef = adminDb.collection('campaigns').doc(post.campaignId);
    const campaignSnap = await campaignRef.get();
    
    if (!campaignSnap.exists) {
      return NextResponse.json(
        { error: 'Campaign not found' },
        { status: 404 }
      );
    }

    const campaign = campaignSnap.data();
    const projectId = campaign?.projectId;

    if (!projectId) {
      return NextResponse.json(
        { error: 'Project ID not found in campaign' },
        { status: 404 }
      );
    }

    // Get the selected social accounts from the project
    const projectRef = adminDb.collection('projects').doc(projectId);
    const projectSnap = await projectRef.get();
    
    if (!projectSnap.exists) {
      return NextResponse.json(
        { error: 'Project not found' },
        { status: 404 }
      );
    }

    const selectedAccounts = projectSnap.data()?.settings?.selectedSocialAccounts || {};

    console.log('Publishing post:', {
      postId,
      platforms: post.platforms,
      selectedAccounts,
      projectId
    });

    // Publish to each platform
    const supportedPlatforms = ['linkedin', 'x', 'youtube'] as const;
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

    // Check if any failed
    const failures = results.filter(r => r.status === 'rejected');

    if (failures.length > 0) {
      // Update status to failed
      await postRef.update({
        status: 'failed',
        errorMessage: `Failed to publish to ${failures.length} platform(s)`,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      return NextResponse.json(
        { 
          error: 'Failed to publish to some platforms', 
          failures: failures.map(f => f.reason) 
        },
        { status: 500 }
      );
    }

    // Update status to published
    await postRef.update({
      status: 'published',
      publishedAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return NextResponse.json({
      message: 'Post published successfully',
      postId,
      platforms: post.platforms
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
  platform: 'linkedin' | 'x' | 'youtube',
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
    contentLength: post.content?.text?.length || 0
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

  const response = await fetch('https://api.x.com/2/tweets', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${account.accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ text: tweetText })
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

