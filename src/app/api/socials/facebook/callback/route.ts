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

    // Skip user profile fetch since we only need pages

    // Get user's pages (for business accounts)
    // Request picture field with width/height to get high-quality page logo
    const pagesResponse = await fetch(
      `https://graph.facebook.com/v18.0/me/accounts?fields=id,name,access_token,picture.width(500).height(500){url}&access_token=${access_token}`
    );

    let pages = [];
    if (pagesResponse.ok) {
      const pagesData = await pagesResponse.json();
      pages = pagesData.data || [];
    } else {
      const errorData = await pagesResponse.text();
      console.error('Failed to fetch Facebook pages:', errorData);
      throw new Error('Failed to fetch Facebook pages. Please ensure you have pages to manage.');
    }

    // Exchange short-lived token for long-lived token (60 days)
    // Facebook provides long-lived tokens that last 60 days
    // Reference: https://developers.facebook.com/docs/facebook-login/guides/access-tokens/get-long-lived
    let longLivedToken = access_token;
    let longLivedExpiresIn = expires_in || 5184000; // Default to 60 days (5184000 seconds)
    
    try {
      const longLivedTokenResponse = await fetch(
        `https://graph.facebook.com/v18.0/oauth/access_token?grant_type=fb_exchange_token&client_id=${clientId}&client_secret=${clientSecret}&fb_exchange_token=${access_token}`,
        {
          method: 'GET',
        }
      );

      if (longLivedTokenResponse.ok) {
        const longLivedTokenData = await longLivedTokenResponse.json();
        if (longLivedTokenData.access_token) {
          longLivedToken = longLivedTokenData.access_token;
          longLivedExpiresIn = longLivedTokenData.expires_in || 5184000; // 60 days
          console.log(`Successfully exchanged for long-lived Facebook token, expires in ${longLivedExpiresIn} seconds (${(longLivedExpiresIn / 86400).toFixed(1)} days)`);
        }
      } else {
        const errorText = await longLivedTokenResponse.text();
        console.warn(`Failed to exchange for long-lived Facebook token (${longLivedTokenResponse.status}): ${errorText}. Using short-lived token.`);
      }
    } catch (error) {
      console.warn('Error exchanging for long-lived Facebook token:', error);
    }

    // Calculate expiration time (use long-lived token expiration)
    const expiresAt = new Date(Date.now() + longLivedExpiresIn * 1000);

    // Check if user has any pages to manage
    if (pages.length === 0) {
      throw new Error('No Facebook pages found. Please ensure you have pages to manage and try again.');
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
        // Store the main user access token (long-lived) for future API calls and token refresh
        mainAccessToken: longLivedToken, // TODO: Encrypt in production
      };
      
      // Only add profileImageUrl if it exists
      // Handle different picture response formats from Facebook Graph API
      if (page.picture?.data?.url) {
        pageAccountData.profileImageUrl = page.picture.data.url;
      } else if (page.picture?.url) {
        // Fallback for direct url structure
        pageAccountData.profileImageUrl = page.picture.url;
      }

      if (!existingPageQuery.empty) {
        // Update existing page account (reconnection - update connectedAt)
        const existingPage = existingPageQuery.docs[0];
        await existingPage.ref.update({
          ...pageAccountData,
          connectedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      } else {
        // Check social account limit before creating new account
        try {
          const { checkSocialAccountLimit } = await import('@/lib/quota-helpers');
          await checkSocialAccountLimit(userId);
        } catch (error) {
          console.error('Social account limit reached:', error);
          // Skip this page but continue with others
          continue;
        }
        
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

    // Redirect based on onboarding flag
    const redirectPath = stateData.onboarding 
      ? `/onboarding?success=facebook_connected`
      : `/workspace/${workspaceId}/socials?success=facebook_connected`;
    return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}${redirectPath}`);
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
