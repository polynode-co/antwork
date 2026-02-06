import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import type { ScheduledPost, Campaign, SocialAccount } from '@/types/database';
import { verifyAuthAndSubscription } from '@/lib/api-auth';

const adminDb = getAdminDb();

export async function GET(
  request: NextRequest,
  { params }: { params: { postId: string } }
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

    const postId = params.postId;

    // Fetch the post
    const postDoc = await adminDb.collection('posts').doc(postId).get();

    if (!postDoc.exists) {
      return NextResponse.json(
        { error: 'Post not found' },
        { status: 404 }
      );
    }

    const postData = postDoc.data();

    // Verify workspace ownership
    if (postData?.workspaceId !== workspaceId) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 403 }
      );
    }

    // Check if user has access to this workspace
    const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
    if (!workspaceDoc.exists) {
      return NextResponse.json(
        { error: 'Workspace not found' },
        { status: 404 }
      );
    }

    const workspaceData = workspaceDoc.data();
    if (workspaceData?.isActive === false) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }
    const workspaceMembers = workspaceData?.members || [];

    // Check if user is owner or member
    if (workspaceData?.ownerId !== userId && !workspaceMembers.includes(userId)) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 403 }
      );
    }

    // Convert Firestore timestamps to Date objects
    const post: ScheduledPost = {
      id: postDoc.id,
      ...postData,
      scheduledFor: postData?.scheduledFor?.toDate() || new Date(),
      createdAt: postData?.createdAt?.toDate() || new Date(),
      updatedAt: postData?.updatedAt?.toDate() || new Date(),
      publishedAt: postData?.publishedAt?.toDate(),
    } as ScheduledPost;

    // Fetch campaign if campaignId exists
    let campaign: Campaign | null = null;
    if (post.campaignId) {
      const campaignDoc = await adminDb.collection('campaigns').doc(post.campaignId).get();
      if (campaignDoc.exists) {
        const campaignData = campaignDoc.data();
        campaign = {
          id: campaignDoc.id,
          ...campaignData,
          startDate: campaignData?.startDate?.toDate() || new Date(),
          endDate: campaignData?.endDate?.toDate() || new Date(),
          createdAt: campaignData?.createdAt?.toDate() || new Date(),
          updatedAt: campaignData?.updatedAt?.toDate() || new Date(),
        } as Campaign;
      }
    }

    // Fetch social accounts for the post's platforms
    // Platforms can be account IDs or platform names - we need to handle both
    const socialAccounts: SocialAccount[] = [];
    const platformNames = new Set(post.platforms);
    
    // Fetch all active social accounts for this workspace
    const accountsQuery = await adminDb.collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .where('isActive', '==', true)
      .get();

    accountsQuery.docs.forEach((doc) => {
      const accountData = doc.data();
      const account: SocialAccount = {
        id: doc.id,
        ...accountData,
        connectedAt: accountData?.connectedAt?.toDate(),
        lastSyncAt: accountData?.lastSyncAt?.toDate(),
        expiresAt: accountData?.expiresAt?.toDate(),
      } as SocialAccount;

      // Match if:
      // 1. Account ID is directly in the platforms array (when platforms contains account IDs)
      // 2. Platform name matches (when platforms contains platform names like 'reddit', 'linkedin', etc.)
      const accountIdInPlatforms = (post.platforms as string[]).includes(doc.id);
      const platformNameMatches = platformNames.has(account.platform);
      
      if (accountIdInPlatforms || platformNameMatches) {
        socialAccounts.push(account);
      }
    });

    return NextResponse.json({
      post,
      campaign,
      socialAccounts,
    });

  } catch (error) {
    console.error('Error fetching post:', error);
    return NextResponse.json(
      { 
        error: 'Failed to fetch post',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}

