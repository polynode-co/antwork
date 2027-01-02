import { NextRequest, NextResponse } from 'next/server';
import { connectActorId } from '@/lib/client-links/actor';
import { verifyConnectState } from '@/lib/socials/oauth-state';
import { respondToBadConnectState } from '@/lib/socials/bad-connect-state';
import { oncePerCode } from '@/lib/socials/callback-once';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { storeSocialProfileImage } from '@/lib/storage-admin';
import {
  type ReauthTargetDoc,
  isReconnectTarget,
  reconnectWrongAccountUrl,
  resolveReauthTargetDoc,
} from '@/lib/socials/reauth-target';
import {
  captureSocialConnected,
  captureSocialConnectFailed,
  redirectWithConnectFailure,
  reportSocialCallbackError,
} from '@/lib/social-connect-analytics';
import { nameWorkspaceAfterAccount } from '@/lib/workspace-naming';
import { isSocialAccountLimitReached } from '@/lib/quota-helpers';
import { newAccountBillingFields, reconnectedAccountBillingFields } from '@/lib/socials/account-billing';
import { isAccountPaymentRequired } from '@/lib/quota-helpers';
import {
  AccountCheckoutNeeded,
  provisionPaidAccount,
  reconnectRequiresPayment,
} from '@/lib/socials/provision-over-allowance';
import {
  TokenExchangeError,
  isTokenExchangeError,
  respondToTokenExchangeFailure,
} from '@/lib/socials/token-exchange-failure';
import { respondToConnectFailure, respondToProviderError } from '@/lib/socials/provider-error';
import { workspaceBillingOwner } from '@/lib/workspace-access';

export const dynamic = 'force-dynamic';

interface ThreadsProfile {
  id: string;
  name?: string;
  username: string;
  threads_profile_picture_url?: string;
  threads_biography?: string;
}

interface ThreadsTokenResponse {
  access_token: string;
  user_id?: number;
  expires_in?: number;
}

// Define the Firestore document shape we will write for Threads accounts
interface ThreadsAccountDoc {
  workspaceId: string;
  ownerId: string;
  connectedBy: string;
  platform: 'threads';
  accountId: string;
  accountName: string;
  accountHandle: string;
  accountType: 'personal';
  accessToken: string;
  isActive: boolean;
  connectedAt: Date;
  lastSyncAt: Date;
  expiresAt?: Timestamp; // Firestore Timestamp for proper storage
  profileImageUrl?: string;
  appScopedUserId?: string; // App-scoped user ID for data deletion matching
  tokenHealthStatus?: 'healthy' | 'expiring_soon' | 'expired' | 'needs_reconnection'; // Token health status
}

/**
 * Threads OAuth callback endpoint
 * Handles the callback from Threads after user authorization
 */
export const GET = oncePerCode('threads', handleCallback);

async function handleCallback(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const error = searchParams.get('error');
  
  try {

    if (error) {
      return respondToProviderError({
        platform: 'threads',
        state,
        error,
        errorReason: searchParams.get('error_reason'),
        failureCode: 'threads_auth_failed',
      });
    }

    if (!code || !state) {
      return NextResponse.redirect(`${process.env.APP_URL}/home?error=threads_auth_invalid`);
    }

    // Signed state we minted in /connect; forged or expired is refused before
    // any token exchange or account write.
    const stateData = verifyConnectState<{
      userId: string;
      workspaceId: string;
      onboarding?: boolean;
      reauthAccountId?: string;
    }>(state);
    if (!stateData || !stateData.userId || !stateData.workspaceId) {
      return respondToBadConnectState('threads', state);
    }

    const { workspaceId } = stateData;

    // A client link's connect is `client:<linkId>`; the state's userId is then the owner.

    const actorId = connectActorId(stateData);
    // Members are free: the workspace owner pays for every account, so billing,
    // the allowance and the duplicate checks below all run as the owner. The
    // signed-in member who connected it is `connectedBy`.
    const userId = actorId && workspaceId ? await workspaceBillingOwner(workspaceId, actorId) : actorId;
    
    if (!userId || !workspaceId) {
      console.error('Missing userId or workspaceId in state');
      return NextResponse.redirect(`${process.env.APP_URL}/workspace/${workspaceId || ''}/connections?error=threads_auth_invalid`);
    }

    // Exchange code for access token
    let tokenResponse: ThreadsTokenResponse;
    try {
      tokenResponse = await exchangeCodeForToken(code);
    } catch (exchangeError) {
      if (isTokenExchangeError(exchangeError)) {
        return respondToTokenExchangeFailure({
          status: exchangeError.status,
          body: exchangeError.body,
          platform: 'threads',
          userId,
          workspaceId,
        });
      }
      throw exchangeError;
    }
    
    if (!tokenResponse.access_token) {
      console.error('Failed to get access token from Threads');
      return respondToConnectFailure({ platform: 'threads', workspaceId, userId, code: 'threads_auth_failed' });
    }

    // Get user profile from Threads
    const profileResponse = await getThreadsProfile(tokenResponse.access_token);
    
    if (!profileResponse.id) {
      console.error('Failed to get Threads profile');
      return respondToConnectFailure({ platform: 'threads', workspaceId, userId, code: 'threads_auth_failed' });
    }

    // Re-auth target: the exact doc being reconnected, so posts bound to it
    // don't orphan.
    const reauthTarget = await resolveReauthTargetDoc(getAdminDb(), {
      reauthAccountId: stateData.reauthAccountId,
      workspaceId,
      userId,
      platform: 'threads',
    });

    // Threads signed in as someone else (#3523). It has no forced login and
    // hands back whichever account is logged in at threads.net, so another
    // account connected here was refreshed while the one being reconnected
    // stayed broken, or the target took the other account's id and token and
    // its posts went out there. Nothing is written; Connections names both.
    if (reauthTarget && !isReconnectTarget(reauthTarget, { id: profileResponse.id, handle: profileResponse.username })) {
      console.warn(`[threads] reconnect of ${reauthTarget.id} came back signed in as another account; nothing written`);
      return redirectWithConnectFailure({
        userId,
        workspaceId,
        platform: 'threads',
        reason: 'reconnect_wrong_account',
        redirectUrl: reconnectWrongAccountUrl({
          workspaceId,
          platform: 'threads',
          target: reauthTarget,
          signedInAs: [profileResponse.username || profileResponse.id],
        }),
      });
    }

    // Get app-scoped user ID for data deletion matching
    // Meta sends this ID in deletion requests, not the Threads user ID
    // For Threads, the 'id' field from /me is the app-scoped user ID (what Meta sends in deletion requests)
    // Note: For Threads, the accountId and appScopedUserId might be the same or very similar
    // This is expected behavior - Meta uses the app-scoped user ID for deletion callbacks
    const appScopedUserId = profileResponse.appScopedUserId || profileResponse.id || (tokenResponse.user_id ? String(tokenResponse.user_id) : null);
    
    if (appScopedUserId) {
      console.log(`Threads app-scoped user ID: ${appScopedUserId}, Threads profile ID: ${profileResponse.id}`);
    } else {
      console.warn('Failed to get Threads app-scoped user ID');
    }

    // Save Threads account to database
    await saveThreadsAccount(userId, actorId, workspaceId, profileResponse, tokenResponse, appScopedUserId, reauthTarget);


    await captureSocialConnected({
      userId,
      workspaceId,
      platform: 'threads',
      isReconnect: !!stateData.reauthAccountId,
      via: 'oauth_callback',
    })
    await nameWorkspaceAfterAccount(workspaceId);

    // Redirect based on onboarding flag
    const redirectPath = stateData.onboarding
      ? `/workspace/${workspaceId}/analytics?success=threads_connected`
      : `/workspace/${workspaceId}/connections?success=threads_connected`;
    return NextResponse.redirect(`${process.env.APP_URL}${redirectPath}`);

  } catch (error) {
    // A plan refusal is a product outcome, not a defect: it must not reach
    // `reportSocialCallbackError` (which files an `$exception`) and must not
    // degrade to `connection_failed`, which tells the user nothing about why.
    // Every other platform already handles this at the check; Threads runs the
    // check inside `saveThreadsAccount`, so it is caught here instead.
    // Per-account billing: park the account and send them to checkout.
    if (error instanceof AccountCheckoutNeeded) {
      let payUserId = '';
      let payWorkspaceId = '';
      try {
        if (state) {
          const decoded = verifyConnectState<{ userId?: string; workspaceId?: string }>(state);
          payUserId = decoded?.userId || '';
          payWorkspaceId = decoded?.workspaceId || '';
        }
      } catch {
        // error-reporting: log-only — state is only read to pick the redirect
      }
      if (payUserId && payWorkspaceId) {
        return provisionPaidAccount({
          userId: payUserId,
          workspaceId: payWorkspaceId,
          platform: 'threads',
          accountFields: error.accountFields,
          // Absent on a first connection, set on a reconnect.
          existingAccountId: error.existingAccountId,
        });
      }
    }

    if (isSocialAccountLimitReached(error)) {
      // `userId` / `workspaceId` are scoped to the try above, so re-read them
      // from state the same way the generic handler below does.
      let limitUserId = '';
      let limitWorkspaceId = '';
      try {
        if (state) {
          const decoded = verifyConnectState<{ userId?: string; workspaceId?: string }>(state);
          limitUserId = decoded?.userId || '';
          limitWorkspaceId = decoded?.workspaceId || '';
        }
      } catch {
        // error-reporting: log-only — state is only read to pick a nicer redirect
      }
      await captureSocialConnectFailed({
        userId: limitUserId,
        workspaceId: limitWorkspaceId,
        platform: 'threads',
        reason: 'account_limit_reached',
      });
      return NextResponse.redirect(
        limitWorkspaceId
          ? `${process.env.APP_URL}/workspace/${limitWorkspaceId}/connections?error=${error.code}`
          : `${process.env.APP_URL}/home?error=${error.code}`
      );
    }

    console.error('Threads OAuth callback error:', error);
    await reportSocialCallbackError({ error: error, platform: 'threads', stage: 'callback' });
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
      ? `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=connection_failed`
      : `${process.env.APP_URL}/home?error=connection_failed`;
    // Both tiers — see facebook/callback for why the $exception and the funnel
    // event are not alternatives.
    return redirectWithConnectFailure({
      userId: catchUserId,
      workspaceId: workspaceId || undefined,
      platform: 'threads',
      reason: 'connection_failed',
      redirectUrl,
    });
  }
}

/**
 * Exchange authorization code for access token
 */
async function exchangeCodeForToken(code: string): Promise<ThreadsTokenResponse> {
  const threadsClientId = process.env.THREADS_CLIENT_ID;
  const threadsClientSecret = process.env.THREADS_CLIENT_SECRET;
  const redirectUri = `${process.env.APP_URL}/api/socials/threads/callback`;

  // Step 1: Exchange authorization code for short-lived token
  const response = await fetch('https://graph.threads.net/oauth/access_token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      client_id: threadsClientId!,
      client_secret: threadsClientSecret!,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
      code: code,
    }),
  });

  if (!response.ok) {
    // Carries the provider's own words to the call site, which is the only
    // place that can classify them and redirect. See TokenExchangeError.
    throw new TokenExchangeError(response.status, await response.text());
  }

  const shortLivedTokenData = await response.json();
  
  // Log what we received for debugging
  console.log('Threads short-lived token response:', {
    hasAccessToken: !!shortLivedTokenData.access_token,
    expires_in: shortLivedTokenData.expires_in,
    expires_in_seconds: shortLivedTokenData.expires_in,
    expires_in_days: shortLivedTokenData.expires_in ? (shortLivedTokenData.expires_in / 86400).toFixed(2) : 'not provided',
    expires_in_hours: shortLivedTokenData.expires_in ? (shortLivedTokenData.expires_in / 3600).toFixed(2) : 'not provided',
    user_id: shortLivedTokenData.user_id
  });

  // Step 2: Exchange short-lived token for long-lived token (60 days)
  // Similar to Instagram, we need to exchange for a long-lived token
  // Reference: https://developers.facebook.com/docs/threads/get-started/get-access-tokens-and-permissions
  const longLivedTokenResponse = await fetch(
    `https://graph.threads.net/access_token?grant_type=th_exchange_token&client_secret=${threadsClientSecret!}&access_token=${shortLivedTokenData.access_token}`,
    {
      method: 'GET',
    }
  );

  let longLivedToken = shortLivedTokenData.access_token;
  let expires_in = shortLivedTokenData.expires_in || 3600; // Default to 1 hour if not provided
  
  if (longLivedTokenResponse.ok) {
    const longLivedTokenData = await longLivedTokenResponse.json();
    
    if (longLivedTokenData.access_token) {
      longLivedToken = longLivedTokenData.access_token;
      expires_in = longLivedTokenData.expires_in || 5184000; // Default to 60 days (5184000 seconds) if not provided
      console.log(`✓ Successfully exchanged for long-lived Threads token, expires in ${expires_in} seconds (${(expires_in / 86400).toFixed(1)} days)`);
    } else {
      console.warn('⚠️ Long-lived token exchange response missing access_token, using short-lived token (will expire in ~1 hour)');
    }
  } else {
    const errorText = await longLivedTokenResponse.text();
    console.warn(`⚠️ Failed to exchange for long-lived Threads token (${longLivedTokenResponse.status}): ${errorText}. Using short-lived token (will expire in ~1 hour).`);
    // Continue with short-lived token - it will work for ~1 hour but user will need to reconnect
  }
  
  return {
    access_token: longLivedToken,
    user_id: shortLivedTokenData.user_id,
    expires_in: expires_in
  };
}

/**
 * Get user profile from Threads API
 * Returns both the profile data and app-scoped user ID
 */
async function getThreadsProfile(accessToken: string): Promise<ThreadsProfile & { appScopedUserId?: string }> {
  // Request all available fields to ensure we get the app-scoped user ID
  // For Threads, similar to Instagram, the 'id' field from /me is the app-scoped user ID
  // This is what Meta sends in deletion requests
  const fields = 'id,username,name,threads_profile_picture_url,threads_biography';
  const url = `https://graph.threads.net/v1.0/me?fields=${fields}&access_token=${accessToken}`;
  
  const response = await fetch(url, {
    method: 'GET',
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error('Profile fetch failed:', errorText);
    throw new Error(`Profile fetch failed: ${response.statusText}`);
  }

  const profileData = await response.json();
  
  // For Threads, the 'id' field from /me is the app-scoped user ID (what Meta sends in deletion requests)
  // This is different from the Threads-specific user ID if one exists
  // We'll use this as the app-scoped user ID for deletion matching
  return {
    ...profileData,
    appScopedUserId: profileData.id, // The id field is the app-scoped user ID
  };
}

/**
 * Save Threads account to Firestore
 */
async function saveThreadsAccount(
  userId: string,
  actorId: string,
  workspaceId: string,
  profile: ThreadsProfile,
  tokenResponse: ThreadsTokenResponse,
  appScopedUserId?: string | null,
  reauthTarget?: ReauthTargetDoc | null
) {
  const db = getAdminDb();
  
  // Build account data, only including fields that have values
  const threadsAccount: ThreadsAccountDoc = {
    workspaceId: workspaceId,
    ownerId: userId,
    connectedBy: actorId,
    platform: 'threads',
    accountId: profile.id, // Threads user ID
    accountName: profile.name || profile.username,
    accountHandle: profile.username,
    accountType: 'personal',
    accessToken: tokenResponse.access_token,
    isActive: true,
    connectedAt: new Date(),
    lastSyncAt: new Date(),
    tokenHealthStatus: 'healthy',
    // Store app-scoped user ID for data deletion matching.
    // Meta sends this ID in deletion requests, not the Threads user ID.
    // Omit the field when missing — `undefined` would make Firestore reject the write.
    ...(appScopedUserId ? { appScopedUserId: String(appScopedUserId) } : {}),
  };

  // Always set expiresAt - required field
  // Convert expiresAt to Firestore Timestamp (required for Firestore storage)
  if (tokenResponse.expires_in) {
    threadsAccount.expiresAt = Timestamp.fromDate(new Date(Date.now() + tokenResponse.expires_in * 1000));
    const expiresInDays = (tokenResponse.expires_in / 86400).toFixed(2);
    console.log(`Threads token expires in ${tokenResponse.expires_in} seconds (${expiresInDays} days)`);
  } else {
    // Threads API doesn't always return expires_in, but tokens are typically long-lived (60 days)
    // Set a default expiration of 60 days to track expiration
    const defaultExpirationDays = 60;
    threadsAccount.expiresAt = Timestamp.fromDate(new Date(Date.now() + defaultExpirationDays * 24 * 60 * 60 * 1000));
    console.warn(`Threads API did not return expires_in, using default expiration of ${defaultExpirationDays} days`);
  }

  // Download and store the profile image in Firebase Storage
  // This prevents 403 errors when the original CDN URL expires
  if (profile.threads_profile_picture_url) {
    const storedImageUrl = await storeSocialProfileImage(
      profile.threads_profile_picture_url,
      workspaceId,
      'threads',
      profile.id
    );
    if (storedImageUrl) {
      threadsAccount.profileImageUrl = storedImageUrl;
    }
  }

  // Check if account already exists
  const existingQuery = await db.collection('social_accounts')
    .where('workspaceId', '==', workspaceId)
    .where('ownerId', '==', userId)
    .where('platform', '==', 'threads')
    .where('accountId', '==', profile.id)
    .limit(1)
    .get();

  // A reconnect lands on its target, which the caller checked is this
  // account (same id or username), also when Threads answers another id.
  const updateDocId = reauthTarget?.id ?? (!existingQuery.empty ? existingQuery.docs[0].id : null);

  if (!updateDocId) {
    // Check social account limit before creating new account.
    const { checkSocialAccountLimit } = await import('@/lib/quota-helpers');
    try {
      await checkSocialAccountLimit(userId, 1, 'threads', actorId);
    } catch (error) {
      // Re-thrown carrying the payload, because the handler that can open a
      // checkout is the route's outer catch and it cannot see `threadsAccount`.
      if (isAccountPaymentRequired(error)) {
        throw new AccountCheckoutNeeded(threadsAccount as unknown as Record<string, unknown>);
      }
      throw error;
    }

    // Spread at the create only. `threadsAccount` is reused by the reconnect
    // `update()` below, and stamping billing fields there would re-provision a
    // released account for free, without passing the limit check.
    await db.collection('social_accounts').add({
      ...threadsAccount,
      ...newAccountBillingFields(),
    });
  } else {
    // A reconnect is free only when the account is ALREADY being paid for.
    // This branch used to skip the allowance entirely, so a document the user
    // had disconnected, abandoned a checkout on, or never paid for came back
    // live for nothing. The throw carries the doc id as well as the payload, so
    // the checkout lands on THIS document rather than minting a second one.
    if (await reconnectRequiresPayment({ userId, actorId, existingAccountId: updateDocId, platform: 'threads' })) {
      throw new AccountCheckoutNeeded(
        threadsAccount as unknown as Record<string, unknown>,
        updateDocId
      );
    }

    await db.collection('social_accounts').doc(updateDocId).update({
      ...threadsAccount,
      connectedAt: Timestamp.fromDate(new Date()), // Update to current date on reconnection
      ...reconnectedAccountBillingFields(),
    });
  }

  // Update workspace settings to mark Threads as connected
  await db.collection('workspaces').doc(workspaceId).update({
    'settings.socialMediaConnections.threads': true,
    connectionsModifiedAt: Timestamp.now(),
  });
}
