import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import type { SocialAccount, ScheduledPost, PlatformError, PlatformSuccess } from '@/types/database';
import { verifyAuthAndSubscription } from '@/lib/api-auth';

const adminDb = getAdminDb();

export async function GET(
  request: NextRequest,
  { params }: { params: { accountId: string } }
) {
  try {
    // Verify authentication
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const authenticatedUserId = authResult.userId;

    const { searchParams } = new URL(request.url);
    const workspaceId = searchParams.get('workspaceId');

    if (!workspaceId) {
      return NextResponse.json(
        { error: 'Missing workspaceId' },
        { status: 400 }
      );
    }

    // Use authenticated user ID
    const userId = authenticatedUserId;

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
        scheduledFor: data.scheduledFor?.toDate ? data.scheduledFor.toDate() : data.scheduledFor ? new Date(data.scheduledFor) : undefined,
        createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : data.createdAt ? new Date(data.createdAt) : undefined,
        updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate() : data.updatedAt ? new Date(data.updatedAt) : undefined,
        publishedAt: data.publishedAt?.toDate ? data.publishedAt.toDate() : data.publishedAt ? new Date(data.publishedAt) : undefined,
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

    // Calculate statistics based on platform-specific status
    const now = new Date();
    
    // For each post, check its platform-specific status
    const publishedPosts = posts.filter(p => {
      const platformStatus = p.platformStatus?.[account.platform as keyof ScheduledPost['platformStatus']];
      
      // If draft, it's not published
      if (p.status === 'draft') return false;
      
      // Check if successfully published to this platform
      if (typeof platformStatus === 'object' && platformStatus !== null && 'status' in platformStatus) {
        const statusObj = platformStatus as PlatformError | PlatformSuccess;
        return statusObj.status === 'success';
      }
      if (platformStatus === 'success') return true;
      
      // If post is published/scheduled in the past and no explicit failure, count as published
      if ((p.status === 'published' || (p.status === 'scheduled' && p.scheduledFor <= now)) && !platformStatus) {
        return true;
      }
      
      return false;
    });

    const scheduledPosts = posts.filter(p => {
      return p.status === 'scheduled' && p.scheduledFor > now;
    });

    const draftPosts = posts.filter(p => {
      return p.status === 'draft';
    });

    const failedPosts = posts.filter(p => {
      const platformStatus = p.platformStatus?.[account.platform as keyof ScheduledPost['platformStatus']];
      
      // Check if post failed for this specific platform
      if (typeof platformStatus === 'object' && platformStatus !== null && 'status' in platformStatus) {
        const statusObj = platformStatus as PlatformError | PlatformSuccess;
        return statusObj.status === 'failed';
      }
      if (platformStatus === 'failed') return true;
      
      // Also check general failed status
      if (p.status === 'failed') return true;
      
      return false;
    });

    const stats = {
      total: posts.length,
      published: publishedPosts.length,
      scheduled: scheduledPosts.length,
      draft: draftPosts.length,
      failed: failedPosts.length,
      successful: publishedPosts.length,
    };

    return NextResponse.json({
      account,
      posts,
      stats,
    });
  } catch (error) {
    console.error('Error fetching social account details:', error);
    return NextResponse.json(
      { error: 'Failed to fetch social account details' },
      { status: 500 }
    );
  }
}

