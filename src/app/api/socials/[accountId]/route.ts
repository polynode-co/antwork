import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import type { SocialAccount, ScheduledPost } from '@/types/database';

const adminDb = getAdminDb();

export async function GET(
  request: NextRequest,
  { params }: { params: { accountId: string } }
) {
  try {
    const { searchParams } = new URL(request.url);
    const workspaceId = searchParams.get('workspaceId');
    const userId = searchParams.get('userId');

    if (!workspaceId || !userId) {
      return NextResponse.json(
        { error: 'Missing workspaceId or userId' },
        { status: 400 }
      );
    }

    const accountId = params.accountId;

    // Fetch the social account
    const accountDoc = await adminDb.collection('social_accounts').doc(accountId).get();

    if (!accountDoc.exists) {
      return NextResponse.json(
        { error: 'Social account not found' },
        { status: 404 }
      );
    }

    const accountData = accountDoc.data();
    
    // Verify ownership
    if (accountData?.workspaceId !== workspaceId || accountData?.ownerId !== userId) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 403 }
      );
    }

    const account: SocialAccount = {
      id: accountDoc.id,
      ...accountData,
      connectedAt: accountData?.connectedAt?.toDate(),
      lastSyncAt: accountData?.lastSyncAt?.toDate(),
      expiresAt: accountData?.expiresAt?.toDate(),
    } as SocialAccount;

    // Fetch posts related to this account
    // Posts can have the account ID in platforms array OR have the platform name with platformStatus
    const postsRef = adminDb.collection('posts');
    
    // Query 1: Posts where accountId is in platforms array (when platforms contains account IDs)
    const postsWithAccountId = await postsRef
      .where('workspaceId', '==', workspaceId)
      .where('platforms', 'array-contains', accountId)
      .get();

    // Query 2: Posts where platform name matches and has platformStatus for that platform
    const postsWithPlatform = await postsRef
      .where('workspaceId', '==', workspaceId)
      .where('platforms', 'array-contains', account.platform)
      .get();

    // Combine and deduplicate posts
    const postMap = new Map<string, ScheduledPost>();
    
    [...postsWithAccountId.docs, ...postsWithPlatform.docs].forEach((doc) => {
      const data = doc.data();
      const post: ScheduledPost = {
        id: doc.id,
        ...data,
        scheduledFor: data.scheduledFor?.toDate(),
        createdAt: data.createdAt?.toDate(),
        updatedAt: data.updatedAt?.toDate(),
        publishedAt: data.publishedAt?.toDate(),
      } as ScheduledPost;

      // Only include posts that are actually related to this account
      // Either accountId is in platforms, or platform matches and platformStatus exists
      const isRelated = 
        (post.platforms as string[]).includes(accountId) ||
        (post.platforms.includes(account.platform) && 
         post.platformStatus?.[account.platform as keyof typeof post.platformStatus] !== undefined);

      if (isRelated) {
        postMap.set(post.id, post);
      }
    });

    const posts = Array.from(postMap.values());

    // Calculate statistics
    const stats = {
      total: posts.length,
      published: posts.filter(p => p.status === 'published' || (p.status === 'scheduled' && p.scheduledFor <= new Date())).length,
      scheduled: posts.filter(p => p.status === 'scheduled' && p.scheduledFor > new Date()).length,
      draft: posts.filter(p => p.status === 'draft').length,
      failed: posts.filter(p => p.status === 'failed').length,
    };

    // Check if account has successful/failed posts for this platform
    const successfulPosts = posts.filter(p => {
      const platformStatus = p.platformStatus?.[account.platform as keyof ScheduledPost['platformStatus']];
      return (
        p.status === 'published' || 
        (p.status === 'scheduled' && p.scheduledFor <= new Date()) ||
        platformStatus === 'success'
      );
    });

    const failedPosts = posts.filter(p => {
      const platformStatus = p.platformStatus?.[account.platform as keyof ScheduledPost['platformStatus']];
      return p.status === 'failed' || platformStatus === 'failed';
    });

    return NextResponse.json({
      account,
      posts,
      stats: {
        ...stats,
        successful: successfulPosts.length,
        failed: failedPosts.length,
      },
    });
  } catch (error) {
    console.error('Error fetching social account details:', error);
    return NextResponse.json(
      { error: 'Failed to fetch social account details' },
      { status: 500 }
    );
  }
}

