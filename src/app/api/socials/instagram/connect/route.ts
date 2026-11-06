import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { connectAuthFailureResponse, resolveConnectPrincipal } from '@/lib/socials/connect-auth';
import { signConnectState } from '@/lib/socials/oauth-state';
import { captureSocialConnectStarted } from '@/lib/social-connect-analytics';
import { forceLoginParams } from '@/lib/socials/switch-account';
import { connectOriginFor, markConnectOrigin } from '@/lib/socials/connect-origin';
import { INSTAGRAM_COMMENTS_SCOPES, metaCommentsRequestedFor } from '@/lib/socials/meta-comments-scopes';
import {
  INSTAGRAM_UNIFIED_HANDOFF_PARAM,
  instagramLoginVariant,
  signUnifiedHandoff,
} from '@/lib/socials/instagram-login-variant';

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const auth = await resolveConnectPrincipal(searchParams);
  if (!auth.ok) {
    return connectAuthFailureResponse(auth, request.nextUrl);
  }
  const { userId, workspaceId, surface, clientLinkId } = auth.principal;
  const onboarding = searchParams.get('onboarding') === 'true';
  const reauthenticate = searchParams.get('reauthenticate') === 'true';
  const reauthAccountId = reauthenticate ? searchParams.get('accountId') || null : null;
  // "Use a different account": the one case that asks Instagram for a fresh
  // login. See src/lib/socials/switch-account.ts.
  const switchAccount = searchParams.get('switchAccount') === 'true';

  // A connect where Instagram is already connected used to force the login
  // screen too. It cost more than it saved: a forced login is a password
  // screen a connect can stall on, where the fast path has none. So every connect
  // takes the fast path. If Instagram hands back the
  // account already connected, the callback says so (`already=`) and
  // Connections offers "Use a different account", which is the explicit
  // switch above.


  // Check account limit during onboarding (5 accounts max)
  if (onboarding) {
    try {
      const adminDb = getAdminDb();
      const activeAccountsSnapshot = await adminDb
        .collection('social_accounts')
        .where('workspaceId', '==', workspaceId)
        .where('isActive', '==', true)
        .get();

      if (activeAccountsSnapshot.size >= 5) {
        const redirectUrl = `${process.env.APP_URL}/home?error=account_limit_reached`;
        return NextResponse.redirect(redirectUrl);
      }
    } catch (error) {
      // error-reporting: log-only — an advisory pre-check that fails open; the
      // limit is enforced again at the point of connection
      console.error('Error checking account limit:', error);
      // Continue with OAuth flow if check fails (fail open)
    }
  }

  // Instagram Login or Meta's Unified Login (`instagram-login-variant.ts`):
  // testers, a reconnect's own flow, or the 50/50 flag for a new connect.
  // Every entry point (Connections, MCP and REST connect links, reconnect)
  // lands here, so this is the one place it is decided. The Unified Login
  // connect takes the decision from the signed handoff rather than deciding
  // again, so a second evaluation can never bounce the user back.
  const decision = await instagramLoginVariant(userId, {
    workspaceId,
    clientLinkId,
    isReconnect: reauthenticate,
    reauthAccountId,
  });
  if (decision.variant === 'unified') {
    const handoff = signUnifiedHandoff(userId, decision.source);
    if (!handoff) {
      return NextResponse.json({ error: 'Server not configured' }, { status: 500 });
    }
    const forward = new URLSearchParams(searchParams);
    forward.set(INSTAGRAM_UNIFIED_HANDOFF_PARAM, handoff);
    return NextResponse.redirect(`${process.env.APP_URL}/api/socials/instagram/unified/connect?${forward}`);
  }

  // Use Instagram App ID if configured, otherwise fall back to Facebook Client ID
  // Both work since Instagram uses Meta's OAuth system
  const clientId = process.env.INSTAGRAM_CLIENT_ID || process.env.FACEBOOK_CLIENT_ID;
  const redirectUri = `${process.env.APP_URL}/api/socials/instagram/callback`;
  
  if (!clientId) {
    return NextResponse.json(
      { error: 'Instagram/Facebook client ID not configured. Please set INSTAGRAM_CLIENT_ID or FACEBOOK_CLIENT_ID' },
      { status: 500 }
    );
  }

  // Store state in query params for verification in callback
  const state = signConnectState({
    clientLinkId,
    workspaceId,
    userId,
    onboarding,
    reauthAccountId,
  })
  if (!state) {
    return NextResponse.json({ error: 'Server not configured' }, { status: 500 })
  }
  
  // Instagram Business Login permissions (Business Login for Instagram)
  // These permissions allow direct Instagram authentication without requiring Facebook account
  // Reference: https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/business-login
  // - instagram_business_basic: Required for basic Instagram account info
  // - instagram_business_content_publish: Required for publishing content to Instagram
  // - instagram_business_manage_insights: Required for post insights (impressions, reach, saves)
  // - instagram_business_manage_comments: read and answer comments;
  //   asked only of the listed accounts (meta-comments-scopes.ts)
  const scope = [
    'instagram_business_basic',
    'instagram_business_content_publish',
    'instagram_business_manage_insights',
    ...(metaCommentsRequestedFor(userId) ? INSTAGRAM_COMMENTS_SCOPES : []),
  ].join(',');
  
  // Use Instagram-specific OAuth endpoint for Business Login
  // Reference: https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/business-login#step-1--get-authorization
  // Business Login for Instagram uses https://www.instagram.com/oauth/authorize, not Facebook's OAuth endpoint
  //
  // No `auth_type=reauthenticate`. It forced a password re-entry on every
  // attempt, including for a user already logged in — the intent was to let
  // someone pick a different account, but the cost is the whole flow on mobile,
  // where the password lives in a manager the in-app browser cannot reach.
  // LinkedIn's connect sends no auth_type either.
  //
  // The exception is an explicit account switch, where the login screen is the
  // point: without `force_reauth` Instagram hands back whoever is logged in,
  // and there is no other way to reach a second account.
  const forceLogin = switchAccount ? forceLoginParams('instagram') : {};
  const authUrl = `https://www.instagram.com/oauth/authorize?` +
    `client_id=${clientId}&` +
    `redirect_uri=${encodeURIComponent(redirectUri)}&` +
    `response_type=code&` +
    `scope=${encodeURIComponent(scope)}&` +
    `state=${encodeURIComponent(state)}` +
    Object.entries(forceLogin).map(([key, value]) => `&${key}=${value}`).join('');

  // Intent, recorded before we hand off to instagram. Without this the
  // consent-screen drop-off is invisible: a user who never clicked and a
  // user who clicked and bailed both produce no event at all.
  await captureSocialConnectStarted({
    userId,
    workspaceId,
    platform: 'instagram',
    isReconnect: reauthenticate,
    surface,
    switchAccount,
    loginType: 'instagram',
    loginVariantSource: decision.source,
  });

  return markConnectOrigin(NextResponse.redirect(authUrl), connectOriginFor(surface, searchParams));
}

