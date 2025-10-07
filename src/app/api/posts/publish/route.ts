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

    // Get the selected social accounts for this project
    const projectRef = adminDb.collection('projects').doc(post.campaignId as unknown as string);
    const projectSnap = await projectRef.get();
    const selectedAccounts = projectSnap.data()?.settings?.selectedSocialAccounts || {};

    // Publish to each platform
    const supportedPlatforms = ['linkedin', 'twitter', 'youtube'] as const;
    type SupportedPlatform = typeof supportedPlatforms[number];

    const filteredPlatforms = (post.platforms as string[])
      .filter((p) => (supportedPlatforms as readonly string[]).includes(p)) as SupportedPlatform[];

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
  platform: 'linkedin' | 'twitter' | 'youtube',
  post: ScheduledPost,
  selectedAccountIds: string[]
): Promise<void> {
  // Get social accounts
  const accountsRef = adminDb.collection('social_accounts');
  const accounts: SocialAccount[] = [];
  for (const id of selectedAccountIds) {
    const accountSnap = await accountsRef.doc(id).get();
    if (accountSnap.exists) {
      accounts.push({ id: accountSnap.id, ...(accountSnap.data() as Omit<SocialAccount, 'id'>) });
    }
  }

  // Publish to each account
  for (const account of accounts) {
    if (platform === 'linkedin') {
      await publishToLinkedIn(account, post);
    } else if (platform === 'twitter') {
      await publishToTwitter(account, post);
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
 * Publish to X (Twitter) via API v2 using user-context OAuth 2.0 token
 */
async function publishToTwitter(account: SocialAccount, post: ScheduledPost): Promise<void> {
  if (!account.accessToken) {
    throw new Error('No X access token found for this account');
  }

  const tweetText = post.content?.text?.trim();
  if (!tweetText) {
    throw new Error('Tweet text is required');
  }

  const response = await fetch('https://api.twitter.com/2/tweets', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${account.accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ text: tweetText })
  });

  if (!response.ok) {
    const errorText = await response.text();
    // Surface common auth errors more clearly
    if (response.status === 401 || response.status === 403) {
      throw new Error(`X API auth error (${response.status}): token may be expired or missing scopes. ${errorText}`);
    }
    throw new Error(`X API error (${response.status}): ${errorText}`);
  }

  const data = await response.json();
  console.log(`Published tweet ${data?.data?.id || ''} to X account: ${account.accountName}`);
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

