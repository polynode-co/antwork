import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import * as admin from 'firebase-admin';

const adminDb = getAdminDb();

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  // Facebook can return errors in different formats:
  // 1. error, error_reason, error_description (standard OAuth)
  // 2. error_code, error_message (Facebook-specific)
  const error = searchParams.get('error');
  const errorCode = searchParams.get('error_code');
  const errorMessage = searchParams.get('error_message');
  const errorReason = searchParams.get('error_reason');
  const errorDescription = searchParams.get('error_description');

  // Check if we have an authorization code - if yes, proceed despite warnings
  // Facebook may return error_code=100 for invalid scopes but still provide a code
  // The message says "Users of your app will ignore these permissions if present"
  if (code && state) {
    // We have a code, proceed with OAuth flow even if there's an error_code
    // Log the warning but continue
    if (errorCode || error) {
      const fbError = error || errorCode;
      const fbErrorMessage = errorMessage || errorDescription || '';
      
      console.warn('Facebook OAuth warning (proceeding anyway):', {
        error: fbError,
        errorCode,
        errorMessage: fbErrorMessage,
        errorReason,
        errorDescription,
        note: 'Proceeding with OAuth flow despite warning - users will ignore invalid permissions'
      });
    }
    // Continue to the OAuth flow below
  } else if (error || errorCode) {
    // No code provided, but check if this is the pages_read_engagement warning
    // If scope is disabled in app but Facebook still complains, try to proceed anyway
    const fbError = error || errorCode;
    const fbErrorMessage = errorMessage || errorDescription || '';
    const isPagesReadEngagementError = fbErrorMessage?.toLowerCase().includes('pages_read_engagement') || 
                                       fbError === '100';
    
    if (isPagesReadEngagementError && state) {
      // This is the pages_read_engagement error - scope is disabled in app but Facebook still complains
      // Try to extract workspaceId and show a more helpful message
      let workspaceId = '';
      let isOnboarding = false;
      try {
        if (state) {
          const decoded = JSON.parse(Buffer.from(state, 'base64').toString('utf-8'));
          workspaceId = decoded.workspaceId || '';
          isOnboarding = decoded.onboarding || false;
        }
      } catch (err) {
        console.error('Failed to decode state in error handler:', err);
      }
      
      console.warn('Facebook OAuth: pages_read_engagement scope error (scope is disabled in app):', {
        errorCode: fbError,
        errorMessage: fbErrorMessage,
        note: 'Scope is disabled in app configuration, but Facebook is still blocking. This may be due to app use case configuration.',
        suggestion: 'Consider using separate Facebook apps for Facebook, Instagram, and Threads'
      });
      
      // Redirect with a more specific error that suggests the workaround
      const redirectUrl = isOnboarding
        ? `${process.env.NEXT_PUBLIC_APP_URL}/onboarding?error=facebook_invalid_scope`
        : workspaceId 
          ? `${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=facebook_invalid_scope`
          : `${process.env.NEXT_PUBLIC_APP_URL}/home?error=facebook_invalid_scope`;
      
      return NextResponse.redirect(redirectUrl);
    }
    
    // Other errors - handle normally
    console.error('Facebook OAuth error:', {
      error: fbError,
      errorCode,
      errorMessage: fbErrorMessage,
      errorReason,
      errorDescription,
      fullUrl: request.url
    });
    
    // Try to extract workspaceId from state for better error redirect
    let workspaceId = '';
    let isOnboarding = false;
    try {
      if (state) {
        const decoded = JSON.parse(Buffer.from(state, 'base64').toString('utf-8'));
        workspaceId = decoded.workspaceId || '';
        isOnboarding = decoded.onboarding || false;
      }
    } catch (err) {
      console.error('Failed to decode state in error handler:', err);
    }
    
    // Handle specific Facebook error codes
    let redirectErrorCode = 'facebook_auth_failed';
    if (errorReason === 'user_denied' || fbError === 'user_denied') {
      redirectErrorCode = 'facebook_user_denied';
    } else if (fbErrorMessage?.toLowerCase().includes('invalid scope')) {
      redirectErrorCode = 'facebook_invalid_scope';
    }
    
    const redirectUrl = isOnboarding
      ? `${process.env.NEXT_PUBLIC_APP_URL}/onboarding?error=${redirectErrorCode}`
      : workspaceId 
        ? `${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=${redirectErrorCode}`
        : `${process.env.NEXT_PUBLIC_APP_URL}/home?error=${redirectErrorCode}`;
    
    return NextResponse.redirect(redirectUrl);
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

    // Get app-scoped user ID for deletion callback matching
    // Meta sends this ID in deletion requests
    let appScopedUserId: string | null = null;
    try {
      const meResponse = await fetch(
        `https://graph.facebook.com/v18.0/me?fields=id&access_token=${access_token}`
      );
      if (meResponse.ok) {
        const meData = await meResponse.json();
        appScopedUserId = meData.id;
        console.log(`Facebook app-scoped user ID: ${appScopedUserId}`);
      }
    } catch (error) {
      console.warn('Failed to fetch Facebook app-scoped user ID:', error);
      // Continue without it - deletion matching will fall back to accountId
    }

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
      appScopedUserId: appScopedUserId || null, // Store app-scoped user ID for deletion callback matching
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
