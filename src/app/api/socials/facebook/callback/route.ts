import { NextRequest, NextResponse } from 'next/server';
import { reportServerError } from '@/lib/server-error-reporting';
import { getAdminDb } from '@/lib/firebase-admin';
import * as admin from 'firebase-admin';
import { getPlanLimits, type PlanType } from '@/lib/plan-limits';
import { storeSocialProfileImage } from '@/lib/storage-admin';
import { resolveReauthTargetDoc } from '@/lib/socials/reauth-target';
import { captureSocialConnected } from '@/lib/social-connect-analytics'
import { reportSocialCallbackError } from '@/lib/social-connect-analytics';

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
        // error-reporting: log-only — the state blob is only read to pick a nicer
        // redirect; the error redirect below works without it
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
        ? `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=facebook_invalid_scope`
        : workspaceId 
          ? `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=facebook_invalid_scope`
          : `${process.env.APP_URL}/home?error=facebook_invalid_scope`;
      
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
      // error-reporting: log-only — the state blob is only read to pick a nicer
      // redirect; the error redirect below works without it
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
      ? `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=${redirectErrorCode}`
      : workspaceId 
        ? `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=${redirectErrorCode}`
        : `${process.env.APP_URL}/home?error=${redirectErrorCode}`;
    
    return NextResponse.redirect(redirectUrl);
  }

  if (!code || !state) {
    return NextResponse.redirect(
      `${process.env.APP_URL}/home?error=facebook_auth_failed`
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
    const redirectUri = `${process.env.APP_URL}/api/socials/facebook/callback`;

    if (!clientId || !clientSecret) {
      throw new Error('Facebook credentials not configured');
    }

    // Exchange authorization code for access token
    const tokenResponse = await fetch('https://graph.facebook.com/v21.0/oauth/access_token', {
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

    // Get app-scoped user ID for data deletion matching
    // Meta sends this ID in deletion requests
    let appScopedUserId: string | null = null;
    try {
      const meResponse = await fetch(
        `https://graph.facebook.com/v21.0/me?fields=id&access_token=${access_token}`
      );
      if (meResponse.ok) {
        const meData = await meResponse.json();
        appScopedUserId = meData.id;
        console.log(`Facebook app-scoped user ID: ${appScopedUserId}`);
      }
    } catch (error) {
      // error-reporting: log-only — optional profile enrichment; the connection
      // completes without it
      console.warn('Failed to fetch Facebook app-scoped user ID:', error);
      // Continue without it - deletion matching will fall back to accountId
    }

    // Get user's pages (for business accounts)
    // Request picture field with width/height to get high-quality page logo
    const pagesResponse = await fetch(
      `https://graph.facebook.com/v21.0/me/accounts?fields=id,name,access_token,picture.width(500).height(500){url}&access_token=${access_token}`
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
    // Short-lived until the exchange below succeeds. The default is ONE HOUR,
    // not sixty days: if Facebook omits `expires_in` and the exchange then
    // fails, a 60-day default records a token that dies this afternoon as
    // healthy for two months, so nothing reconnects the account and every
    // scheduled post fails silently until someone notices.
    const SHORT_LIVED_FALLBACK_SECONDS = 60 * 60;
    let longLivedExpiresIn = expires_in || SHORT_LIVED_FALLBACK_SECONDS;
    
    try {
      const longLivedTokenResponse = await fetch(
        `https://graph.facebook.com/v21.0/oauth/access_token?grant_type=fb_exchange_token&client_id=${clientId}&client_secret=${clientSecret}&fb_exchange_token=${access_token}`,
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
      // Reported. This is not "profile enrichment", which is what the previous
      // comment called it — it is the exchange that turns a ~1h token into a
      // 60-day one. When it fails the account still connects, so the user sees
      // success, and then publishing breaks within the hour.
      await reportServerError(error, 'socials.facebook.long_lived_token_exchange');
    }

    // Calculate expiration time (use long-lived token expiration)
    const expiresAt = admin.firestore.Timestamp.fromDate(new Date(Date.now() + longLivedExpiresIn * 1000));

    // The /me/accounts endpoint returns ONLY the pages the user selected during Facebook's OAuth flow
    // Facebook handles page selection in their OAuth screen, so we save all returned pages directly
    const isOnboarding = stateData.onboarding || false;
    
    // If no pages were returned, redirect with error
    if (pages.length === 0) {
      const redirectUrl = isOnboarding
        ? `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=no_facebook_pages`
        : `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=no_facebook_pages`;
      return NextResponse.redirect(redirectUrl);
    }

    // Check account limit before saving
    const existingFacebookAccounts = await adminDb.collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .where('ownerId', '==', userId)
      .where('platform', '==', 'facebook')
      .where('isActive', '==', true)
      .get();

    const existingAccountIds = new Set(existingFacebookAccounts.docs.map(doc => String(doc.data().accountId)));
    const newPagesCount = pages.filter((page: { id: string | number }) => !existingAccountIds.has(String(page.id))).length;

    if (newPagesCount > 0) {
      // Check total active social accounts
      const allAccountsSnapshot = await adminDb
        .collection('social_accounts')
        .where('ownerId', '==', userId)
        .where('isActive', '==', true)
        .get();
      
      const currentCount = allAccountsSnapshot.size;
      
      // Get user's plan and subscription status to determine limit
      const userDoc = await adminDb.collection('users').doc(userId).get();
      const userData = userDoc.data();
      const userPlan = (userData?.plan as PlanType) || 'pro';
      // Check subscription status (single source of truth for onboarding completion)
      const subscriptionStatus = userData?.subscriptionStatus as string | undefined;
      const hasSubscription = subscriptionStatus === 'active' || subscriptionStatus === 'trialing';

      // null = unlimited (paid tier). `getPlanLimits` falls back to
      // PLAN_LIMITS.pro for unknown plan strings — needed because legacy
      // user docs can still hold pre-rename values like 'solo' (renamed
      // to 'pro' in c97bbe53). Direct indexing would crash here.
      const limit = hasSubscription ? getPlanLimits(userPlan).socialAccounts : 5;

      if (limit !== null && currentCount + newPagesCount > limit) {
        const redirectUrl = isOnboarding
          ? `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=account_limit_reached`
          : `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=account_limit_reached`;
        return NextResponse.redirect(redirectUrl);
      }
    }

    // Re-auth target: when reconnecting a specific page, update that exact doc
    // even if Facebook returns a different page id (so posts don't orphan).
    const reauthTarget = await resolveReauthTargetDoc(adminDb, {
      reauthAccountId: stateData.reauthAccountId,
      workspaceId,
      userId,
      platform: 'facebook',
    });
    let reauthConsumed = false;

    // Save all selected pages directly to Firestore
    for (const page of pages) {
      const pageId = String(page.id);
      const pageName = page.name;
      const pageAccessToken = page.access_token;
      const originalProfileImage = page.picture?.data?.url || page.picture?.url || null;

      // Download and store the profile image in Firebase Storage
      // This prevents 403 errors when the original CDN URL expires
      const pageProfileImage = await storeSocialProfileImage(
        originalProfileImage,
        workspaceId,
        'facebook',
        pageId
      );

      // Check if page already exists
      const existingPageQuery = await adminDb.collection('social_accounts')
        .where('workspaceId', '==', workspaceId)
        .where('ownerId', '==', userId)
        .where('platform', '==', 'facebook')
        .where('accountId', '==', pageId)
        .limit(1)
        .get();

      const accountData = {
        accountId: pageId, // re-normalize stored id to current value (matters on reauth)
        accountName: pageName,
        accountHandle: pageName,
        accountType: 'page',
        profileImageUrl: pageProfileImage,
        isActive: true,
        lastSyncAt: admin.firestore.Timestamp.now(),
        accessToken: pageAccessToken,
        expiresAt,
        tokenHealthStatus: 'healthy',
        mainAccessToken: longLivedToken,
        appScopedUserId: appScopedUserId,
      };

      // Pick the doc to update: exact id match, else the reauth target (once,
      // matched by accountType so we don't grab the wrong page).
      let updateDocId: string | null = null;
      if (!existingPageQuery.empty) {
        updateDocId = existingPageQuery.docs[0].id;
      } else if (reauthTarget && !reauthConsumed && reauthTarget.accountType === 'page') {
        updateDocId = reauthTarget.id;
        reauthConsumed = true;
      }

      if (updateDocId) {
        // Update existing page
        await adminDb.collection('social_accounts').doc(updateDocId).update({
          ...accountData,
          connectedAt: admin.firestore.Timestamp.now(),
        });
      } else {
        // Create new page
        await adminDb.collection('social_accounts').add({
          workspaceId,
          ownerId: userId,
          platform: 'facebook',
          ...accountData,
          connectedAt: admin.firestore.Timestamp.now(),
        });
      }
    }

    // Update workspace settings to mark Facebook as connected
    await adminDb.collection('workspaces').doc(workspaceId).update({
      'settings.socialMediaConnections.facebook': true,
      connectionsModifiedAt: admin.firestore.Timestamp.now(),
      updatedAt: admin.firestore.Timestamp.now(),
    });

    // Redirect directly to success page (no selection page needed)
    await captureSocialConnected({
      userId,
      workspaceId,
      platform: 'facebook',
      isReconnect: !!stateData.reauthAccountId,
      via: 'oauth_callback',
    })

    const redirectUrl = isOnboarding
      ? `${process.env.APP_URL}/workspace/${workspaceId}/analytics?success=facebook_connected`
      : `${process.env.APP_URL}/workspace/${workspaceId}/connections?success=facebook_connected`;
    return NextResponse.redirect(redirectUrl);
  } catch (error) {
    console.error('Error in Facebook OAuth callback:', error);
    await reportSocialCallbackError({ error: error, platform: 'facebook', stage: 'callback' });
    // Try to extract workspaceId from state for better error redirect
    let workspaceId = '';
    try {
      if (state) {
        const decoded = JSON.parse(Buffer.from(state, 'base64').toString('utf-8'));
        workspaceId = decoded.workspaceId || '';
      }
    } catch (err) {
      // error-reporting: log-only — the state blob is only read to pick a nicer
      // redirect; the error redirect below works without it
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
      // error-reporting: log-only — the state blob is only read to pick a nicer
      // redirect; the error redirect below works without it
      console.error('Failed to decode state in error handler:', err);
    }
    
    const redirectUrl = isOnboarding
      ? `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=connection_failed`
      : workspaceId 
        ? `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=connection_failed`
        : `${process.env.APP_URL}/home?error=connection_failed`;
    return NextResponse.redirect(redirectUrl);
  }
}
