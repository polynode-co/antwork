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
    console.error('Facebook OAuth error:', error);
    return NextResponse.redirect(
      `${process.env.NEXT_PUBLIC_APP_URL}/home?error=facebook_auth_failed`
    );
  }

  if (!code || !state) {
    return NextResponse.redirect(
      `${process.env.NEXT_PUBLIC_APP_URL}/home?error=facebook_auth_failed`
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
    const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/socials/facebook/callback`;

    if (!clientId || !clientSecret) {
      throw new Error('Facebook credentials not configured');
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

    // Get user profile information
    const profileResponse = await fetch(
      `https://graph.facebook.com/v18.0/me?fields=id,name,email,picture&access_token=${access_token}`
    );

    if (!profileResponse.ok) {
      throw new Error('Failed to fetch user profile');
    }

    const profileData = await profileResponse.json();

    // Get user's pages (for business accounts)
    const pagesResponse = await fetch(
      `https://graph.facebook.com/v18.0/me/accounts?access_token=${access_token}`
    );

    let pages = [];
    if (pagesResponse.ok) {
      const pagesData = await pagesResponse.json();
      pages = pagesData.data || [];
    }

    // Calculate expiration time
    const expiresAt = expires_in 
      ? new Date(Date.now() + expires_in * 1000)
      : new Date(Date.now() + 60 * 24 * 60 * 60 * 1000); // Default 60 days

    // Check if social account already exists
    const existingAccountQuery = await adminDb
      .collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .where('ownerId', '==', userId)
      .where('platform', '==', 'facebook')
      .where('accountId', '==', profileData.id)
      .limit(1)
      .get();

    if (!existingAccountQuery.empty) {
      // Update existing account
      const existingAccount = existingAccountQuery.docs[0];
      const updateData: Record<string, unknown> = {
        accountName: profileData.name,
        accountHandle: profileData.email || profileData.id,
        isActive: true,
        lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
        accessToken: access_token, // TODO: Encrypt in production
        expiresAt,
      };
      
      // Only add profileImageUrl if it exists
      if (profileData.picture?.data?.url) {
        updateData.profileImageUrl = profileData.picture.data.url;
      }
      
      await existingAccount.ref.update(updateData);
    } else {
      // Create new social account record
      const newAccountData: Record<string, unknown> = {
        workspaceId: workspaceId,
        ownerId: userId,
        platform: 'facebook',
        accountId: profileData.id,
        accountName: profileData.name,
        accountHandle: profileData.email || profileData.id,
        accountType: 'personal',
        isActive: true,
        connectedAt: admin.firestore.FieldValue.serverTimestamp(),
        lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
        accessToken: access_token, // TODO: Encrypt in production
        expiresAt,
      };
      
      // Only add profileImageUrl if it exists
      if (profileData.picture?.data?.url) {
        newAccountData.profileImageUrl = profileData.picture.data.url;
      }

      await adminDb.collection('social_accounts').add(newAccountData);
    }

    // Sync page accounts (always check for new/updated pages)
    const currentPageIds = pages.map((p: { id: string }) => p.id);
    
    for (const page of pages) {
      // Check if page account already exists
      const existingPageQuery = await adminDb
        .collection('social_accounts')
        .where('workspaceId', '==', workspaceId)
        .where('ownerId', '==', userId)
        .where('platform', '==', 'facebook')
        .where('accountId', '==', page.id)
        .limit(1)
        .get();

      const pageAccountData: Record<string, unknown> = {
        workspaceId: workspaceId,
        accountName: page.name,
        accountHandle: page.name,
        accountType: 'page',
        isActive: true,
        lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
        accessToken: page.access_token, // TODO: Encrypt in production
        expiresAt,
      };
      
      // Only add profileImageUrl if it exists
      if (page.picture?.data?.url) {
        pageAccountData.profileImageUrl = page.picture.data.url;
      }

      if (!existingPageQuery.empty) {
        // Update existing page account
        const existingPage = existingPageQuery.docs[0];
        await existingPage.ref.update(pageAccountData);
      } else {
        // Create new page account
        await adminDb.collection('social_accounts').add({
          ...pageAccountData,
          ownerId: userId,
          platform: 'facebook',
          accountId: page.id,
          connectedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
    }

    // Deactivate pages that are no longer managed by this user
    const allPagesQuery = await adminDb
      .collection('social_accounts')
      .where('ownerId', '==', userId)
      .where('platform', '==', 'facebook')
      .where('accountType', '==', 'page')
      .get();

    for (const pageDoc of allPagesQuery.docs) {
      const pageData = pageDoc.data();
      if (!currentPageIds.includes(pageData.accountId)) {
        // Page no longer managed - mark as inactive
        await pageDoc.ref.update({
          isActive: false,
          lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
    }

    // Update workspace settings to mark Facebook as connected
    await adminDb.collection('workspaces').doc(workspaceId).update({
      'settings.socialMediaConnections.facebook': true,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // Redirect to workspace socials page with success
    return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?success=facebook_connected`);
  } catch (error) {
    console.error('Error in Facebook OAuth callback:', error);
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
      ? `${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=connection_failed`
      : `${process.env.NEXT_PUBLIC_APP_URL}/home?error=connection_failed`;
    return NextResponse.redirect(redirectUrl);
  }
}
