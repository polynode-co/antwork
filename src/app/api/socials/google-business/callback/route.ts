import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { connectActorId } from '@/lib/client-links/actor';
import { verifyConnectState } from '@/lib/socials/oauth-state';
import { respondToBadConnectState } from '@/lib/socials/bad-connect-state';
import { oncePerCode } from '@/lib/socials/callback-once';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { captureSocialConnected, captureSocialConnectFailed, reportSocialCallbackError } from '@/lib/social-connect-analytics';
import { nameWorkspaceAfterAccount } from '@/lib/workspace-naming';
import { markConnectAttemptsAtPicker } from '@/lib/socials/connect-attempts';
import { checkSocialAccountLimit, isAccountPaymentRequired, isSocialAccountLimitReached } from '@/lib/quota-helpers';
import { newAccountBillingFields, reconnectedAccountBillingFields } from '@/lib/socials/account-billing';
import { AccountCheckoutNeeded, gateReconnect, provisionPaidAccount } from '@/lib/socials/provision-over-allowance';
import { respondToTokenExchangeFailure } from '@/lib/socials/token-exchange-failure';
import { respondToConnectFailure, respondToProviderError } from '@/lib/socials/provider-error';
import { workspaceBillingOwner } from '@/lib/workspace-access';
import { fetchLocationProfilePhotoUrl, listPickerLocations, type PickerLocation } from '@/lib/platforms/google-business/api';
import { storeSocialProfileImage } from '@/lib/storage-admin';
import { googleBusinessExpiresAt, googleBusinessRedirectUri } from '@/lib/platforms/google-business/token';
import { canUsePlatformById } from '@/lib/platforms/gated-server';

const adminDb = getAdminDb();

/**
 * Each location's picture: its Google profile photo, copied into storage
 * like YouTube's channel art, or the Google Business Profile mark when it has
 * none (Google exposes no other logo for a location), never initials.
 */
async function withProfilePhotos(accessToken: string, workspaceId: string, locations: PickerLocation[]): Promise<PickerLocation[]> {
  const mark = `${(process.env.APP_URL || '').replace(/\/+$/, '')}/google-business-logo.png`;
  return Promise.all(
    locations.map(async (location) => {
      const photo = await fetchLocationProfilePhotoUrl(accessToken, location.googleBusinessAccountName, location.id);
      const stored = photo ? await storeSocialProfileImage(photo, workspaceId, 'google_business', location.id) : null;
      return { ...location, profileImageUrl: stored || mark };
    })
  );
}

/**
 * Google's redirect after the Business Profile consent. Lives at
 * `/api/socials/google-business/callback` because that is the redirect URI
 * registered on the OAuth clients; the rest of the platform's routes are
 * under `google_business/` (see its connect route).
 *
 * Exchanges the code, lists every location the Google user can manage
 * (accounts, then each account's locations, deduplicated) and hands them to
 * the picker, as YouTube does with channels: one location = one social
 * account. A first connect during onboarding with a single location connects
 * it straight away.
 */
export const GET = oncePerCode('google_business', handleCallback);

async function handleCallback(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const error = searchParams.get('error');

  // `access_denied` (Cancel, or a Google user the consent screen does not
  // admit) is recorded as a declined connect, not an `$exception`.
  if (error) {
    return respondToProviderError({
      platform: 'google_business',
      state,
      error,
      failureCode: 'google_business_auth_failed',
    });
  }

  if (!code || !state) {
    return NextResponse.redirect(`${process.env.APP_URL}/home?error=missing_parameters`);
  }

  try {
    const stateData = verifyConnectState<{ workspaceId: string; userId: string; onboarding?: boolean; reauthAccountId?: string }>(state);
    if (!stateData || !stateData.workspaceId || !stateData.userId) {
      return respondToBadConnectState('google_business', state);
    }
    const { workspaceId, onboarding } = stateData;
    // A client link's connect is `client:<linkId>`; the state's userId is then the owner.
    const actorId = connectActorId(stateData);
    // The connect route refused anyone else; checked again before the code is
    // spent, since this URL can be reached with any state we signed.
    if (!(await canUsePlatformById('google_business', actorId))) {
      return respondToConnectFailure({ platform: 'google_business', workspaceId, userId: stateData.userId, code: 'platform_unavailable' });
    }
    // Members are free: the workspace owner pays for every account (see youtube/callback).
    const userId = await workspaceBillingOwner(workspaceId, actorId);

    const clientId = process.env.GOOGLE_BUSINESS_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_BUSINESS_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      return respondToConnectFailure({ platform: 'google_business', workspaceId, userId, code: 'google_business_config_missing' });
    }

    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: googleBusinessRedirectUri(),
      }),
    });

    if (!tokenResponse.ok) {
      return respondToTokenExchangeFailure({
        status: tokenResponse.status,
        body: await tokenResponse.text(),
        platform: 'google_business',
        userId,
        actorId,
        workspaceId,
      });
    }

    const { access_token, refresh_token, expires_in } = (await tokenResponse.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
    };

    let accounts: PickerLocation[];
    try {
      accounts = await listPickerLocations(access_token);
    } catch (listError) {
      // error-reporting: log-only — `respondToConnectFailure` records the
      // outcome. A 403 here is usually the API not enabled for the client's
      // project, which the log line names; the user can only retry.
      console.error('Failed to list Google Business Profile locations:', listError);
      return respondToConnectFailure({ platform: 'google_business', workspaceId, userId, code: 'locations_fetch_failed' });
    }

    if (accounts.length === 0) {
      return respondToConnectFailure({ platform: 'google_business', workspaceId, userId, code: 'no_locations_found' });
    }
    accounts = await withProfilePhotos(access_token, workspaceId, accounts);

    const expiresAt = googleBusinessExpiresAt(Boolean(refresh_token), expires_in);
    const sessionId = `google_business_${Date.now()}_${randomUUID()}`;
    const sessionData: Record<string, unknown> = {
      platform: 'google_business',
      userId,
      actorId,
      workspaceId,
      accessToken: access_token,
      refreshToken: refresh_token || null,
      expiresAt,
      expiresIn: expires_in ?? null,
      accounts,
      onboarding: onboarding || false,
      createdAt: Timestamp.now(),
      expiresAtTimestamp: Timestamp.fromDate(new Date(Date.now() + 10 * 60 * 1000)), // 10 minutes
    };
    if (typeof stateData.reauthAccountId === 'string' && stateData.reauthAccountId) {
      sessionData.reauthAccountId = stateData.reauthAccountId;
    }

    await adminDb.collection('oauth_sessions').doc(sessionId).set(sessionData);
    await markConnectAttemptsAtPicker({ userId, platform: 'google_business' });

    if (onboarding && accounts.length === 1) {
      const [location] = accounts;
      try {
        const existingAccounts = await adminDb.collection('social_accounts')
          .where('workspaceId', '==', workspaceId)
          .where('ownerId', '==', userId)
          .where('platform', '==', 'google_business')
          .where('accountId', '==', location.id)
          .limit(1)
          .get();

        const accountData: Record<string, unknown> = {
          workspaceId,
          accountName: location.name,
          // A location has no handle; its address is its own field, shown without "@".
          accountHandle: '',
          googleBusinessAddress: location.handle || null,
          accountType: 'page',
          profileImageUrl: location.profileImageUrl || null,
          googleBusinessAccountName: location.googleBusinessAccountName,
          googleBusinessLanguageCode: location.languageCode || null,
          isActive: true,
          lastSyncAt: Timestamp.now(),
          accessToken: access_token,
          refreshToken: refresh_token || null,
          expiresAt,
          tokenHealthStatus: 'healthy',
        };

        if (!existingAccounts.empty) {
          // A reconnect is free only when the account is already paid for
          // (see youtube/callback).
          const gated = await gateReconnect({
            userId,
            actorId,
            workspaceId,
            platform: 'google_business',
            accountFields: accountData,
            existingAccountId: existingAccounts.docs[0].id,
          });
          if (gated) return gated;
          await adminDb.collection('social_accounts').doc(existingAccounts.docs[0].id).update({
            ...accountData,
            connectedAt: Timestamp.now(),
            ...reconnectedAccountBillingFields(),
          });
        } else {
          try {
            await checkSocialAccountLimit(userId, 1, 'google_business', actorId);
          } catch (limitError) {
            // Re-thrown carrying the payload for the catch below, which opens the checkout.
            if (isAccountPaymentRequired(limitError)) {
              throw new AccountCheckoutNeeded(accountData);
            }
            throw limitError;
          }
          await adminDb.collection('social_accounts').add({
            workspaceId,
            ownerId: userId,
            connectedBy: actorId,
            platform: 'google_business',
            accountId: location.id,
            ...accountData,
            connectedAt: Timestamp.now(),
            ...newAccountBillingFields(),
          });
        }

        await adminDb.collection('workspaces').doc(workspaceId).update({
          'settings.socialMediaConnections.google_business': true,
          connectionsModifiedAt: Timestamp.now(),
          updatedAt: Timestamp.now(),
        });
        await adminDb.collection('oauth_sessions').doc(sessionId).delete();

        await captureSocialConnected({
          userId,
          workspaceId,
          platform: 'google_business',
          isReconnect: !!stateData.reauthAccountId,
          via: 'oauth_callback',
        });
        await nameWorkspaceAfterAccount(workspaceId);

        return NextResponse.redirect(`${process.env.APP_URL}/workspace/${workspaceId}/analytics?success=google_business_connected`);
      } catch (autoConnectError) {
        // error-reporting: log-only — every branch below is a product outcome
        // with its own event: billed, refused, or a retryable connect failure.
        if (autoConnectError instanceof AccountCheckoutNeeded) {
          return provisionPaidAccount({
            userId,
            workspaceId,
            platform: 'google_business',
            accountFields: autoConnectError.accountFields,
          });
        }
        if (isSocialAccountLimitReached(autoConnectError)) {
          await captureSocialConnectFailed({
            userId,
            workspaceId,
            platform: 'google_business',
            reason: 'account_limit_reached',
          });
          return NextResponse.redirect(
            `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=${autoConnectError.code}`
          );
        }
        console.error('Error auto-connecting Google Business Profile location during onboarding:', autoConnectError);
        return respondToConnectFailure({ platform: 'google_business', workspaceId, userId, code: 'google_business_connection_failed' });
      }
    }

    // The picker is a modal on Connections (see linkedin/callback).
    return NextResponse.redirect(
      `${process.env.APP_URL}/workspace/${workspaceId}/connections?select=google_business&sessionId=${sessionId}`
    );
  } catch (error) {
    console.error('Error in Google Business Profile OAuth callback:', error);
    await reportSocialCallbackError({ error, platform: 'google_business', stage: 'callback' });
    return respondToConnectFailure({ platform: 'google_business', state, code: 'connection_failed' });
  }
}
