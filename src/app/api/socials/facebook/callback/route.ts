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
    const expiresAt = admin.firestore.Timestamp.fromDate(new Date(Date.now() + longLivedExpiresIn * 1000));

    // Check if user has any pages to manage
    if (pages.length === 0) {
      throw new Error('No Facebook pages found. Please ensure you have pages to manage and try again.');
    }

    // Prepare accounts array for selection page
    const accounts = pages.map((page: { id: string | number; name: string; access_token: string; picture?: { data?: { url?: string }; url?: string } }) => ({
      id: String(page.id), // Ensure ID is always a string
      name: page.name,
      handle: page.name,
      type: 'page',
      accessToken: page.access_token,
      profileImageUrl: page.picture?.data?.url || page.picture?.url || null,
    }));

    // Generate a unique session ID for storing temporary OAuth data
    const sessionId = `facebook_${Date.now()}_${Math.random().toString(36).substring(2, 15)}`;

    // Store OAuth data temporarily in Firestore (expires in 10 minutes)
    const sessionData = {
      platform: 'facebook',
      userId,
      workspaceId,
      accessToken: longLivedToken,
      expiresAt,
      expiresIn: longLivedExpiresIn,
      accounts,
      onboarding: stateData.onboarding || false,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      expiresAtTimestamp: admin.firestore.Timestamp.fromDate(new Date(Date.now() + 10 * 60 * 1000)), // 10 minutes
    };

    await adminDb.collection('oauth_sessions').doc(sessionId).set(sessionData);

    // Redirect to account selection page (onboarding or workspace)
    const isOnboarding = stateData.onboarding || false;
    const redirectPath = isOnboarding
      ? `/onboarding/socials/facebook/select?sessionId=${sessionId}`
      : `/workspace/${workspaceId}/socials/facebook/select?sessionId=${sessionId}`;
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
    // Try to get onboarding flag from state for better error redirect
    let isOnboarding = false;
    try {
      if (state) {
        const decoded = JSON.parse(Buffer.from(state, 'base64').toString('utf-8'));
        isOnboarding = decoded.onboarding || false;
      }
    } catch (err) {
      console.error('Failed to decode state in error handler:', err);
    }
    
    const redirectUrl = isOnboarding
      ? `${process.env.NEXT_PUBLIC_APP_URL}/onboarding?error=connection_failed`
      : workspaceId 
        ? `${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=connection_failed`
        : `${process.env.NEXT_PUBLIC_APP_URL}/home?error=connection_failed`;
    return NextResponse.redirect(redirectUrl);
  }
}
