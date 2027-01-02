import { NextRequest, NextResponse } from 'next/server';
import { connectActorId } from '@/lib/client-links/actor';
import { verifyConnectState } from '@/lib/socials/oauth-state';
import { respondToBadConnectState } from '@/lib/socials/bad-connect-state';
import { oncePerCode } from '@/lib/socials/callback-once';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { storeSocialProfileImage } from '@/lib/storage-admin';
import { reconnectWrongAccountUrl, resolveReauthTargetDoc } from '@/lib/socials/reauth-target';
import { isSameInstagramAccount } from '@/lib/socials/instagram-unified-login';
import { parkReturnedInstagramAccounts, withAddReturnedOffer } from '@/lib/socials/instagram-returned-accounts';
import {
  captureSocialConnected,
  captureSocialConnectFailed,
  redirectWithConnectFailure,
  reportSocialCallbackError,
} from '@/lib/social-connect-analytics';
import { nameWorkspaceAfterAccount } from '@/lib/workspace-naming';
import { newAccountBillingFields, reconnectedAccountBillingFields } from '@/lib/socials/account-billing';
import { gateReconnect, provisionPaidAccount } from '@/lib/socials/provision-over-allowance';
import { isAccountPaymentRequired } from '@/lib/quota-helpers';
import { accountLimitErrorCode } from '@/lib/quota-helpers';
import { respondToTokenExchangeFailure } from '@/lib/socials/token-exchange-failure';
import { respondToProviderError } from '@/lib/socials/provider-error';
import { isInstagramPersonalAccountError } from '@/lib/socials/instagram-errors';
import { workspaceBillingOwner } from '@/lib/workspace-access';
import type { InstagramLoginType } from '@/lib/socials/instagram-login-type';

/** This callback's flow, on every connect event it sends (`login_type`). */
const LOGIN_TYPE: InstagramLoginType = 'instagram';

/**
 * The fields that tie a doc to its flow. An Instagram Login token only works
 * on graph.instagram.com and a Unified Login token only on graph.facebook.com
 * (`graph-host.ts`), and the host is picked from `loginType`, so the token and
 * `loginType` move together or not at all.
 */
const FLOW_FIELDS = [
  'accountId',
  'accessToken',
  'mainAccessToken',
  'expiresAt',
  'tokenHealthStatus',
  'loginType',
  'facebookPageId',
  'facebookPageName',
  'appScopedUserId',
  'grantedPermissions',
] as const;

/**
 * A plain connect (not a reconnect) that Instagram answered with an account
 * already connected here through Facebook (Unified Login) and still working:
 * that doc keeps its flow and token, and only its profile is refreshed. New
 * connects no longer follow the workspace's existing accounts onto Facebook's
 * dialog, so this callback now meets such accounts. A reconnect through here
 * is the user moving the account to Instagram Login (`loginVia=instagram`),
 * and a Unified doc whose token is gone or failing gains the working token.
 */
function keepsUnifiedFlow(doc: { get: (field: string) => unknown }, isReconnect: boolean): boolean {
  if (isReconnect) return false;
  if (doc.get('loginType') !== 'unified_login') return false;
  if (doc.get('isActive') !== true || !doc.get('accessToken')) return false;
  const health = doc.get('tokenHealthStatus');
  return health !== 'expired' && health !== 'needs_reconnection';
}

const bareHandle = (value: unknown) => (typeof value === 'string' ? value : '').replace(/^@/, '').trim().toLowerCase();

async function findUnifiedDocByUsername(workspaceId: string, ownerId: string, username: string) {
  const name = bareHandle(username);
  if (!name) return undefined;
  const snap = await adminDb
    .collection('social_accounts')
    .where('workspaceId', '==', workspaceId)
    .where('ownerId', '==', ownerId)
    .where('platform', '==', 'instagram')
    .get();
  return snap.docs.find((d) => d.get('loginType') === 'unified_login' && (bareHandle(d.get('accountHandle')) === name || bareHandle(d.get('accountName')) === name));
}

const adminDb = getAdminDb();

export const GET = oncePerCode('instagram', handleCallback);

async function handleCallback(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const error = searchParams.get('error');

  if (error) {
    const errorReason = searchParams.get('error_reason');
    const errorDescription = searchParams.get('error_description');
    // Meta also sends a human `message` param on some errors.
    const urlMessage = searchParams.get('message');

    // "Insufficient developer role" is Meta refusing a user who is not a tester
    // on an app still in development mode. Worth its own message: nothing the
    // user retries will change it.
    const insufficientRole =
      errorReason === 'insufficient_developer_role' ||
      error === 'insufficient_developer_role' ||
      (urlMessage?.toLowerCase().includes('insufficient developer role') ?? false) ||
      (errorDescription?.toLowerCase().includes('insufficient developer role') ?? false);

    return respondToProviderError({
      platform: 'instagram',
      loginType: LOGIN_TYPE,
      state,
      error,
      errorReason,
      failureCode: insufficientRole ? 'instagram_insufficient_role' : 'instagram_auth_failed',
    });
  }

  if (!code || !state) {
    return NextResponse.redirect(
      `${process.env.APP_URL}/home?error=instagram_auth_failed`
    );
  }

  try {
    // Signed state we minted in /connect; forged or expired is refused here.
    const stateData = verifyConnectState<{
      workspaceId: string;
      userId: string;
      onboarding?: boolean;
      reauthAccountId?: string;
    }>(state);
    if (!stateData || !stateData.workspaceId || !stateData.userId) {
      return respondToBadConnectState('instagram', state);
    }
    const { workspaceId } = stateData;
    // A client link's connect is `client:<linkId>`; the state's userId is then the owner.
    const actorId = connectActorId(stateData);
    // Members are free: the workspace owner pays for every account, so billing,
    // the allowance and the duplicate checks below all run as the owner. The
    // signed-in member who connected it is `connectedBy`.
    const userId = await workspaceBillingOwner(workspaceId, actorId);

    // Use Instagram App credentials if configured, otherwise fall back to Facebook credentials
    const clientId = process.env.INSTAGRAM_CLIENT_ID || process.env.FACEBOOK_CLIENT_ID;
    const clientSecret = process.env.INSTAGRAM_CLIENT_SECRET || process.env.FACEBOOK_CLIENT_SECRET;
    const redirectUri = `${process.env.APP_URL}/api/socials/instagram/callback`;

    if (!clientId || !clientSecret) {
      throw new Error('Instagram/Facebook credentials not configured. Please set INSTAGRAM_CLIENT_ID/INSTAGRAM_CLIENT_SECRET or FACEBOOK_CLIENT_ID/FACEBOOK_CLIENT_SECRET');
    }

    // Exchange authorization code for Instagram User access token
    // Business Login for Instagram uses Instagram-specific OAuth endpoint
    // Reference: https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/business-login#step-2---exchange-the-code-for-a-token
    const tokenResponse = await fetch('https://api.instagram.com/oauth/access_token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'authorization_code',
        redirect_uri: redirectUri,
        code: code,
      }),
    });

    if (!tokenResponse.ok) {
      return respondToTokenExchangeFailure({
        status: tokenResponse.status,
        body: await tokenResponse.text(),
        platform: 'instagram',
        loginType: LOGIN_TYPE,
        userId,
        workspaceId,
      });
    }

    const tokenData = await tokenResponse.json();
    
    // Business Login for Instagram returns data in a different format:
    // { "data": [{ "access_token": "...", "user_id": "...", "permissions": "..." }] }
    // Reference: https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/business-login#step-2---exchange-the-code-for-a-token
    let access_token: string;
    // What the user actually granted, which can be less than `scope` asked for.
    // Without it, an insights 403 leaves no record of whether
    // `instagram_business_manage_insights` was ever granted.
    let grantedPermissions: string[] | undefined;
    
    if (tokenData.data && Array.isArray(tokenData.data) && tokenData.data.length > 0) {
      // Business Login format - data array
      access_token = tokenData.data[0].access_token;
      const perms = tokenData.data[0].permissions;
      if (typeof perms === 'string') grantedPermissions = perms.split(',').map((p: string) => p.trim()).filter(Boolean);
      else if (Array.isArray(perms)) grantedPermissions = perms.map(String);
    } else if (tokenData.access_token) {
      // Fallback to direct format (shouldn't happen with Business Login, but handle it)
      access_token = tokenData.access_token;
      const perms = tokenData.permissions;
      if (typeof perms === 'string') grantedPermissions = perms.split(',').map((p: string) => p.trim()).filter(Boolean);
      else if (Array.isArray(perms)) grantedPermissions = perms.map(String);
    } else {
      console.error('Unexpected token response format:', JSON.stringify(tokenData, null, 2));
      throw new Error('No access token received in expected format');
    }

    if (!access_token) {
      throw new Error('No access token received');
    }
    
    console.log('Short-lived access token received, exchanging for long-lived token...');
    
    // Exchange short-lived token (1 hour) for long-lived token (60 days)
    // Reference: https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/business-login#step-3---exchange-for-a-long-lived-token
    const longLivedTokenResponse = await fetch(
      `https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=${clientSecret}&access_token=${access_token}`,
      {
        method: 'GET',
      }
    );

    let longLivedToken = access_token;
    let expires_in = 3600; // Default to 1 hour if exchange fails
    
    if (longLivedTokenResponse.ok) {
      const longLivedTokenData = await longLivedTokenResponse.json();
      
      if (longLivedTokenData.access_token) {
        longLivedToken = longLivedTokenData.access_token;
        expires_in = longLivedTokenData.expires_in || 5184000; // Default to 60 days (5184000 seconds) if not provided
        console.log(`Successfully exchanged for long-lived token, expires in ${expires_in} seconds (${(expires_in / 86400).toFixed(1)} days)`);
      } else {
        console.warn('Long-lived token exchange response missing access_token, using short-lived token');
      }
    } else {
      const errorText = await longLivedTokenResponse.text();
      console.warn(`Failed to exchange for long-lived token (${longLivedTokenResponse.status}): ${errorText}. Using short-lived token.`);
      // Continue with short-lived token - it will work for 1 hour
    }

    console.log('Fetching Instagram account...');

    // Calculate expiration time
    const expiresAt = expires_in 
      ? new Date(Date.now() + expires_in * 1000)
      : new Date(Date.now() + 60 * 24 * 60 * 60 * 1000); // Default 60 days

    // With Business Login for Instagram, we can directly access the Instagram account
    // using graph.instagram.com API with the Instagram User access token
    // Reference: https://developers.facebook.com/docs/instagram-platform/content-publishing/
    
    // First, get the user's Instagram Business Account ID
    // Use graph.instagram.com for Instagram API calls with Business Login tokens
    // Reference: https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/get-started#get-the-app-user-id---username
    // Note: For Business Login, we use 'user_id' field, not 'id'
    // Use the long-lived token for API calls
    const instagramAccountResponse = await fetch(
      `https://graph.instagram.com/v18.0/me?fields=user_id,username,account_type,profile_picture_url&access_token=${longLivedToken}`
    );

    if (!instagramAccountResponse.ok) {
      const errorData = await instagramAccountResponse.text();
      console.error('Failed to fetch Instagram account:', errorData);

      // A Personal account, said plainly by Meta (`IGApiException` code 10:
      // "the instagram account type is not business or creator"). Instagram's
      // API never serves one, so this is the user's to fix in the Instagram
      // app, not ours: a product event and a toast that says how, not an
      // `$exception`. It used to be filed as a server error and left the user
      // with a generic "connection failed".
      if (isInstagramPersonalAccountError(errorData)) {
        return redirectWithConnectFailure({
          userId: actorId,
          workspaceId,
          platform: 'instagram',
          loginType: LOGIN_TYPE,
          reason: 'instagram_personal_account',
          redirectUrl: `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=instagram_personal_account`,
        });
      }
      
      // If this fails, the user might need to complete Page Publishing Authorization (PPA)
      // or the account might not be a Business/Creator account
      throw new Error(
        'Failed to access Instagram account. Please ensure:\n' +
        '1. Your Instagram account is a Business or Creator account (not Personal)\n' +
        '2. You have completed any required Page Publishing Authorization (PPA)\n' +
        '3. You have granted all requested permissions'
      );
    }

    const instagramAccountData = await instagramAccountResponse.json();
    
    // Business Login returns:
    // - user_id: Instagram account ID (for API calls)
    // - id: app-scoped user ID (for data deletion matching)
    // We store both: accountId = user_id, appScopedUserId = id
    const instagramUserId = instagramAccountData.user_id || instagramAccountData.id;
    const appScopedUserId = instagramAccountData.id; // This is what Meta sends in deletion requests
    
    if (!instagramUserId || !instagramAccountData.username) {
      console.error('Invalid Instagram account data received:', JSON.stringify(instagramAccountData, null, 2));
      throw new Error('Invalid Instagram account data received');
    }

    console.log('Successfully fetched Instagram account:', {
      accountId: instagramUserId,
      appScopedUserId: appScopedUserId,
      user_id: instagramAccountData.user_id,
      username: instagramAccountData.username,
      account_type: instagramAccountData.account_type
    });

    // With Business Login for Instagram, we store the Instagram User access token directly
    // The account structure is simpler - no need for Facebook Page association
    const instagramAccounts = [{
      id: instagramUserId, // Use user_id as the Instagram account ID
      username: instagramAccountData.username,
      account_type: instagramAccountData.account_type || 'Business',
      pageId: '', // Not needed for Instagram Business Login
      pageAccessToken: '', // Not needed - we use Instagram User access token
      pageName: '', // Not needed
      profilePictureUrl: instagramAccountData.profile_picture_url,
    }];

    // Verify we successfully got the Instagram account
    if (instagramAccounts.length === 0) {
      throw new Error(
        'Failed to access Instagram account. Please ensure:\n' +
        '1. Your Instagram account is a Business or Creator account (not Personal)\n' +
        '2. You have completed any required Page Publishing Authorization (PPA)\n' +
        '3. You have granted all requested permissions (instagram_business_basic, instagram_business_content_publish)'
      );
    }

    // Re-auth target: when reconnecting a specific account, update that exact
    // doc, also when Instagram answers another id for it (same username), so
    // its posts don't orphan.
    const reauthTarget = await resolveReauthTargetDoc(adminDb, {
      reauthAccountId: stateData.reauthAccountId,
      workspaceId,
      userId,
      platform: 'instagram',
    });

    // Instagram signed in as someone else (#3520). With no forced login it
    // hands back whichever account the browser is logged into. When that was
    // another account connected here, its doc won the id match below, the
    // account being reconnected was never touched, and the redirect still
    // said "connected": one person reconnected three times and stayed broken.
    // When it was an account not connected here, the target took its id and
    // token, so the target's posts would have gone out on that account. So
    // nothing is written, and Connections names both and offers the login
    // screen.
    const returned = { id: String(instagramUserId), username: String(instagramAccountData.username) };
    if (reauthTarget && !isSameInstagramAccount(reauthTarget, returned)) {
      // Not connected here, it may be the account the person wanted (#158):
      // kept for Connections to offer "Add @B", never written onto the target.
      const hereSnap = await adminDb
        .collection('social_accounts')
        .where('workspaceId', '==', workspaceId)
        .where('platform', '==', 'instagram')
        .get();
      const connectedHere = hereSnap.docs.some((d) =>
        isSameInstagramAccount(
          { accountId: d.get('accountId'), accountHandle: d.get('accountHandle'), accountName: d.get('accountName') },
          returned,
        ),
      );
      const sessionId = connectedHere
        ? null
        : await parkReturnedInstagramAccounts(adminDb, {
            workspaceId,
            userId,
            actorId,
            loginType: LOGIN_TYPE,
            accounts: [
              {
                username: returned.username,
                profilePictureUrl: instagramAccountData.profile_picture_url ?? null,
                fields: {
                  workspaceId,
                  accountId: returned.id,
                  accountName: returned.username,
                  accountHandle: `@${returned.username}`,
                  accountType: String(instagramAccountData.account_type || 'business').toLowerCase(),
                  isActive: true,
                  accessToken: longLivedToken,
                  mainAccessToken: longLivedToken,
                  expiresAt,
                  tokenHealthStatus: 'healthy',
                  facebookPageId: '',
                  facebookPageName: '',
                  loginType: 'instagram_business_login',
                  appScopedUserId,
                  ...(grantedPermissions ? { grantedPermissions } : {}),
                },
              },
            ],
          });
      console.warn(
        `[instagram] reconnect of ${reauthTarget.id} came back signed in as another account${connectedHere ? ' connected here' : ''}; nothing written`,
      );
      return redirectWithConnectFailure({
        userId: actorId,
        workspaceId,
        platform: 'instagram',
        loginType: LOGIN_TYPE,
        reason: 'reconnect_wrong_account',
        redirectUrl: withAddReturnedOffer(
          reconnectWrongAccountUrl({
            workspaceId,
            platform: 'instagram',
            target: reauthTarget,
            signedInAs: [instagramAccountData.username],
          }),
          sessionId,
          [returned.username],
        ),
      });
    }
    let reauthConsumed = false;
    // Instagram handed back an account that was already live here, unasked:
    // the user wanted another one and Instagram's session decided for them.
    // Connections says so instead of "connected".
    let alreadyConnectedAs: string | null = null;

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
      // A plain connect that Instagram answered with an account connected here
      // through Facebook under another id: the same username lands on that doc,
      // as `pickUnifiedTargetDoc` does the other way, never a second doc.
      const existingDoc =
        existingQuery.docs[0] ??
        (reauthTarget ? undefined : await findUnifiedDocByUsername(workspaceId, userId, instagramAccount.username));

      // Download and store the profile image in Firebase Storage
      // This prevents 403 errors when the original CDN URL expires
      const storedProfileImageUrl = await storeSocialProfileImage(
        instagramAccount.profilePictureUrl,
        workspaceId,
        'instagram',
        instagramAccount.id
      );

      const accountData: Record<string, unknown> = {
        workspaceId: workspaceId,
        accountId: instagramAccount.id, // re-normalize stored id to current value (matters on reauth)
        accountName: instagramAccount.username,
        accountHandle: `@${instagramAccount.username}`,
        accountType: instagramAccount.account_type?.toLowerCase() || 'scale',
        isActive: true,
        lastSyncAt: Timestamp.now(),
        accessToken: longLivedToken, // Store long-lived Instagram User access token (60 days)
        expiresAt,
        tokenHealthStatus: 'healthy',
        // For Business Login for Instagram, we don't need Facebook Page association
        // Store empty values or omit these fields
        facebookPageId: instagramAccount.pageId || '',
        facebookPageName: instagramAccount.pageName || '',
        // Note: mainAccessToken is the same as accessToken for Business Login
        mainAccessToken: longLivedToken,
        // Add flag to indicate this uses Business Login (graph.instagram.com)
        loginType: 'instagram_business_login',
        // Store app-scoped user ID for data deletion matching
        // Meta sends this ID in deletion requests, not the Instagram account ID
        appScopedUserId: appScopedUserId,
        ...(grantedPermissions ? { grantedPermissions } : {}),
      };

      // Add profile image if available (now stored in Firebase Storage)
      if (storedProfileImageUrl) {
        accountData.profileImageUrl = storedProfileImageUrl;
      }

      // Pick the doc to update: exact id match, else the reauth target (once).
      let updateDocId: string | null = null;
      if (existingDoc) {
        updateDocId = existingDoc.id;
        if (!stateData.reauthAccountId && existingDoc.get('isActive') === true) {
          alreadyConnectedAs = instagramAccount.username;
        }
        if (keepsUnifiedFlow(existingDoc, !!stateData.reauthAccountId)) {
          for (const field of FLOW_FIELDS) delete accountData[field];
        }
      } else if (reauthTarget && !reauthConsumed) {
        updateDocId = reauthTarget.id;
        reauthConsumed = true;
      }

      if (updateDocId) {
      // A reconnect is free only when the account is ALREADY being paid for.
      // This branch used to skip the allowance entirely, so a document the user
      // had disconnected, abandoned a checkout on, or never paid for came back
      // live for nothing. `gateReconnect` answers with `null` when it is free
      // and owns the write when it is not.
        const gated = await gateReconnect({
          userId,
          actorId,
          workspaceId,
          platform: 'instagram',
          loginType: LOGIN_TYPE,
          accountFields: accountData,
          existingAccountId: updateDocId,
        });
        if (gated) return gated;
        // Update existing account (reconnection - update connectedAt)
        await adminDb.collection('social_accounts').doc(updateDocId).update({
          ...accountData,
          connectedAt: Timestamp.now(),
          ...reconnectedAccountBillingFields(),
        });
      } else {
        // Check social account limit before creating new account
        try {
          const { checkSocialAccountLimit } = await import('@/lib/quota-helpers');
          await checkSocialAccountLimit(userId, 1, 'instagram', actorId);
        } catch (limitError) {
        // error-reporting: log-only — both branches below are product
        // outcomes, not defects: either the user is billed for this account
        // or they are refused, and each emits its own event.
        //
        // Per-account billing: the allowance is a price, not a wall. Park the
        // account and send them to checkout instead of refusing.
        if (isAccountPaymentRequired(limitError)) {
          return provisionPaidAccount({
            userId,
            workspaceId,
            platform: 'instagram',
            loginType: LOGIN_TYPE,
            accountFields: accountData,
          });
        }
          // error-reporting: log-only — a plan-limit refusal answered with a 403
          // — a product outcome, not a defect
          // A stable code, not the thrown prose. `SocialsTab` used to sniff this
        // message for the substring "social account limit", which meant the
        // refusal could never be translated without breaking the match.
          await captureSocialConnectFailed({
            userId,
            workspaceId,
            platform: 'instagram',
            loginType: LOGIN_TYPE,
            reason: 'account_limit_reached',
          });
          return NextResponse.redirect(
            `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=${accountLimitErrorCode(limitError)}`
          );
        }

        // Create new account
        await adminDb.collection('social_accounts').add({
          ...accountData,
          ownerId: userId,
          connectedBy: actorId,
          platform: 'instagram',
          connectedAt: Timestamp.now(),
          ...newAccountBillingFields(),
        });
      }
    }

    // No "deactivate the accounts this login didn't return" sweep. It came from
    // the Facebook-login era, when one consent listed every Instagram account
    // behind the user's Pages. Business Login returns exactly ONE account, so
    // the sweep switched off every other Instagram account the user owned, in
    // every workspace, each time they connected one. The switched-off account
    // stayed billable, so it went on holding a free slot while showing as
    // disconnected: on 2026-10-10 a user with one visible account
    // was sent to checkout for their second, and every post scheduled on the
    // account they connected first would have failed.

    // Update workspace settings to mark Instagram as connected
    await adminDb.collection('workspaces').doc(workspaceId).update({
      'settings.socialMediaConnections.instagram': true,
      connectionsModifiedAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });


    await captureSocialConnected({
      userId,
      workspaceId,
      platform: 'instagram',
      loginType: LOGIN_TYPE,
      isReconnect: !!stateData.reauthAccountId,
      via: 'oauth_callback',
    })
    await nameWorkspaceAfterAccount(workspaceId);

    // Redirect based on onboarding flag
    const already = alreadyConnectedAs ? `&already=${encodeURIComponent(alreadyConnectedAs)}` : '';
    const redirectPath = stateData.onboarding
      ? `/workspace/${workspaceId}/analytics?success=instagram_connected${already}`
      : `/workspace/${workspaceId}/connections?success=instagram_connected${already}`;
    return NextResponse.redirect(`${process.env.APP_URL}${redirectPath}`);
  } catch (error) {
    console.error('Error in Instagram OAuth callback:', error);
    await reportSocialCallbackError({ error: error, platform: 'instagram', stage: 'callback' });
    // Try to extract workspaceId from state for better error redirect
    let workspaceId = '';
    let catchUserId: string | undefined;
    try {
      if (state) {
        const decoded = verifyConnectState<{ workspaceId?: string; userId?: string }>(state);
        workspaceId = decoded?.workspaceId || '';
        catchUserId = decoded?.userId || undefined;
      }
    } catch (err) {
      // error-reporting: log-only — the state blob is only read to pick a nicer
      // redirect; the error redirect below works without it
      console.error('Failed to decode state in error handler:', err);
    }
    const redirectUrl = workspaceId 
      // A code the UI can translate, with the raw message in `details` — the
      // same shape linkedin/callback uses. Passing `error.message` as the code
      // put untranslated internal text in front of the user.
      ? `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=connection_failed&details=${encodeURIComponent(error instanceof Error ? error.message : 'Unknown error')}`
      : `${process.env.APP_URL}/home?error=connection_failed`;
    // Both tiers — see facebook/callback for why the $exception and the funnel
    // event are not alternatives.
    return redirectWithConnectFailure({
      userId: catchUserId,
      workspaceId: workspaceId || undefined,
      platform: 'instagram',
      loginType: LOGIN_TYPE,
      reason: 'connection_failed',
      redirectUrl,
    });
  }
}
