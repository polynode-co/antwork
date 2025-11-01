import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';

const adminDb = getAdminDb();

/**
 * Sync Instagram accounts for an existing connection
 * This endpoint re-fetches Instagram accounts from Facebook Pages and updates the database
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { userId, workspaceId } = body;

    if (!userId || !workspaceId) {
      return NextResponse.json(
        { error: 'Missing userId or workspaceId' },
        { status: 400 }
      );
    }

    // Get any Instagram account to get the main access token
    const instagramAccountQuery = await adminDb
      .collection('social_accounts')
      .where('ownerId', '==', userId)
      .where('platform', '==', 'instagram')
      .where('isActive', '==', true)
      .limit(1)
      .get();

    if (instagramAccountQuery.empty) {
      return NextResponse.json(
        { error: 'No Instagram accounts found. Please connect Instagram first.' },
        { status: 404 }
      );
    }

    const instagramAccount = instagramAccountQuery.docs[0].data();
    const mainAccessToken = instagramAccount.mainAccessToken;

    if (!mainAccessToken) {
      return NextResponse.json(
        { error: 'No access token found. Please reconnect your Instagram account.' },
        { status: 401 }
      );
    }

    // Fetch user's Facebook Pages (Instagram accounts must be linked to Facebook Pages)
    const pagesResponse = await fetch(
      `https://graph.facebook.com/v18.0/me/accounts?access_token=${mainAccessToken}&fields=id,name,access_token,picture`
    );

    if (!pagesResponse.ok) {
      const errorData = await pagesResponse.text();
      console.error('Failed to fetch Facebook pages:', errorData);
      return NextResponse.json(
        { error: 'Failed to fetch pages from Facebook. Your access token may have expired.' },
        { status: pagesResponse.status }
      );
    }

    const pagesData = await pagesResponse.json();
    const pages = pagesData.data || [];

    if (pages.length === 0) {
      return NextResponse.json(
        { error: 'No Facebook pages found.' },
        { status: 404 }
      );
    }

    // Calculate expiration time (default 60 days)
    const expiresAt = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000);

    // For each Facebook Page, check if it has a linked Instagram Business account
    const instagramAccounts: Array<{
      id: string;
      username: string;
      account_type: string;
      pageId: string;
      pageAccessToken: string;
      pageName: string;
      profilePictureUrl?: string;
    }> = [];

    for (const page of pages) {
      try {
        // Get Instagram Business account linked to this Facebook Page
        const instagramResponse = await fetch(
          `https://graph.facebook.com/v18.0/${page.id}?fields=instagram_business_account&access_token=${page.access_token}`
        );

        if (instagramResponse.ok) {
          const instagramData = await instagramResponse.json();
          const instagramBusinessAccount = instagramData.instagram_business_account;

          if (instagramBusinessAccount?.id) {
            // Get Instagram account details
            const accountDetailsResponse = await fetch(
              `https://graph.facebook.com/v18.0/${instagramBusinessAccount.id}?fields=username,account_type,profile_picture_url&access_token=${page.access_token}`
            );

            if (accountDetailsResponse.ok) {
              const accountDetails = await accountDetailsResponse.json();
              instagramAccounts.push({
                id: instagramBusinessAccount.id,
                username: accountDetails.username || 'Unknown',
                account_type: accountDetails.account_type || 'BUSINESS',
                pageId: page.id,
                pageAccessToken: page.access_token,
                pageName: page.name,
                profilePictureUrl: accountDetails.profile_picture_url,
              });
            }
          }
        }
      } catch (error) {
        console.error(`Error fetching Instagram account for page ${page.id}:`, error);
        // Continue with other pages even if one fails
        continue;
      }
    }

    // Update or create Instagram accounts
    const currentInstagramIds = instagramAccounts.map(acc => acc.id);

    for (const instagramAccount of instagramAccounts) {
      // Check if Instagram account already exists
      const existingQuery = await adminDb
        .collection('social_accounts')
        .where('workspaceId', '==', workspaceId)
        .where('ownerId', '==', userId)
        .where('platform', '==', 'instagram')
        .where('accountId', '==', instagramAccount.id)
        .limit(1)
        .get();

      const accountData: Record<string, unknown> = {
        workspaceId: workspaceId,
        accountName: instagramAccount.username,
        accountHandle: `@${instagramAccount.username}`,
        accountType: 'organization',
        isActive: true,
        lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
        accessToken: instagramAccount.pageAccessToken,
        expiresAt,
        facebookPageId: instagramAccount.pageId,
        facebookPageName: instagramAccount.pageName,
        mainAccessToken: mainAccessToken,
      };

      if (instagramAccount.profilePictureUrl) {
        accountData.profileImageUrl = instagramAccount.profilePictureUrl;
      }

      if (!existingQuery.empty) {
        // Update existing account
        const accountId = existingQuery.docs[0].id;
        await adminDb.collection('social_accounts').doc(accountId).update(accountData);
      } else {
        // Check social account limit before creating new account
        try {
          const { checkSocialAccountLimit } = await import('@/lib/quota-helpers');
          await checkSocialAccountLimit(userId);
        } catch (error) {
          console.error('Social account limit reached:', error);
          continue;
        }

        // Create new account
        await adminDb.collection('social_accounts').add({
          ...accountData,
          ownerId: userId,
          platform: 'instagram',
          accountId: instagramAccount.id,
          connectedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
    }

    // Deactivate Instagram accounts that are no longer available
    const allInstagramQuery = await adminDb
      .collection('social_accounts')
      .where('ownerId', '==', userId)
      .where('platform', '==', 'instagram')
      .get();

    for (const accountDoc of allInstagramQuery.docs) {
      const accountData = accountDoc.data();
      if (!currentInstagramIds.includes(accountData.accountId)) {
        await accountDoc.ref.update({
          isActive: false,
          lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
    }

    return NextResponse.json({
      success: true,
      message: `Synced ${instagramAccounts.length} Instagram account(s)`,
      count: instagramAccounts.length,
    });
  } catch (error) {
    console.error('Error syncing Instagram accounts:', error);
    return NextResponse.json(
      { error: 'Failed to sync Instagram accounts' },
      { status: 500 }
    );
  }
}

