import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import * as admin from 'firebase-admin';

const adminDb = getAdminDb();

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const error = searchParams.get('error');

  if (error) {
    console.error('Instagram OAuth error:', error);
    return NextResponse.redirect(
      `${process.env.NEXT_PUBLIC_APP_URL}/home?error=instagram_auth_failed`
    );
  }

  if (!code || !state) {
    return NextResponse.redirect(
      `${process.env.NEXT_PUBLIC_APP_URL}/home?error=instagram_auth_failed`
    );
  }

  try {
    // Decode state to get workspaceId and userId
    const stateData = JSON.parse(Buffer.from(state, 'base64').toString());
    const { workspaceId, userId } = stateData;

    if (!workspaceId || !userId) {
      throw new Error('Invalid state data');
    }

    const clientId = process.env.FACEBOOK_CLIENT_ID;
    const clientSecret = process.env.FACEBOOK_CLIENT_SECRET;
    const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/socials/instagram/callback`;

    if (!clientId || !clientSecret) {
      throw new Error('Facebook credentials not configured (Instagram uses Facebook OAuth)');
    }

    // Exchange authorization code for access token
    const tokenResponse = await fetch('https://graph.facebook.com/v18.0/oauth/access_token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        code: code,
      }),
    });

    if (!tokenResponse.ok) {
      const errorData = await tokenResponse.text();
      console.error('Token exchange failed:', errorData);
      throw new Error('Token exchange failed');
    }

    const tokenData = await tokenResponse.json();
    const { access_token, expires_in } = tokenData;

    if (!access_token) {
      throw new Error('No access token received');
    }

    // Get user's Facebook Pages (Instagram accounts must be linked to Facebook Pages)
    const pagesResponse = await fetch(
      `https://graph.facebook.com/v18.0/me/accounts?access_token=${access_token}&fields=id,name,access_token,picture`
    );

    if (!pagesResponse.ok) {
      const errorData = await pagesResponse.text();
      console.error('Failed to fetch Facebook pages:', errorData);
      throw new Error('Failed to fetch Facebook pages. Please ensure you have pages to manage.');
    }

    const pagesData = await pagesResponse.json();
    const pages = pagesData.data || [];

    if (pages.length === 0) {
      throw new Error('No Facebook pages found. Instagram Business accounts must be linked to a Facebook Page.');
    }

    // Calculate expiration time
    const expiresAt = expires_in 
      ? new Date(Date.now() + expires_in * 1000)
      : new Date(Date.now() + 60 * 24 * 60 * 60 * 1000); // Default 60 days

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

    if (instagramAccounts.length === 0) {
      throw new Error(
        'No Instagram Business accounts found. Please ensure:\n' +
        '1. You have an Instagram Business account (not Personal)\n' +
        '2. Your Instagram account is linked to a Facebook Page\n' +
        '3. The Facebook Page is managed by your Facebook account'
      );
    }

    // Store Instagram accounts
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
        accountType: 'organization', // Instagram Business accounts
        isActive: true,
        lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
        accessToken: instagramAccount.pageAccessToken, // Use page access token for API calls
        expiresAt,
        // Store additional metadata for Instagram
        facebookPageId: instagramAccount.pageId,
        facebookPageName: instagramAccount.pageName,
        mainAccessToken: access_token, // Store main user access token for future operations
      };
      
      // Add profile image if available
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
          // Skip this account but continue with others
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
        // Account no longer available - mark as inactive
        await accountDoc.ref.update({
          isActive: false,
          lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
    }

    // Update workspace settings to mark Instagram as connected
    await adminDb.collection('workspaces').doc(workspaceId).update({
      'settings.socialMediaConnections.instagram': true,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // Redirect based on onboarding flag
    const redirectPath = stateData.onboarding 
      ? `/onboarding?success=instagram_connected`
      : `/workspace/${workspaceId}/socials?success=instagram_connected`;
    return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}${redirectPath}`);
  } catch (error) {
    console.error('Error in Instagram OAuth callback:', error);
    // Try to extract workspaceId from state for better error redirect
    let workspaceId = '';
    try {
      if (state) {
        const decoded = JSON.parse(Buffer.from(state, 'base64').toString('utf-8'));
        workspaceId = decoded.workspaceId || '';
      }
    } catch (err) {
      console.error('Failed to decode state in error handler:', err);
    }
    const redirectUrl = workspaceId 
      ? `${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=${encodeURIComponent(error instanceof Error ? error.message : 'connection_failed')}`
      : `${process.env.NEXT_PUBLIC_APP_URL}/home?error=connection_failed`;
    return NextResponse.redirect(redirectUrl);
  }
}

