import { NextRequest, NextResponse } from 'next/server'
import { connectActorId } from '@/lib/client-links/actor'
import { verifyConnectState } from '@/lib/socials/oauth-state'
import { respondToBadConnectState } from '@/lib/socials/bad-connect-state'
import { oncePerCode } from '@/lib/socials/callback-once'
import { getAdminDb } from '@/lib/firebase-admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { storeSocialProfileImage } from '@/lib/storage-admin'
import { isReconnectTarget, reconnectWrongAccountUrl, resolveReauthTargetDoc } from '@/lib/socials/reauth-target'
import {
  captureSocialConnected,
  captureSocialConnectFailed,
  redirectWithConnectFailure,
} from '@/lib/social-connect-analytics'
import { nameWorkspaceAfterAccount } from '@/lib/workspace-naming';
import { reportSocialCallbackError } from '@/lib/social-connect-analytics';
import { newAccountBillingFields, reconnectedAccountBillingFields } from '@/lib/socials/account-billing';
import { gateReconnect, provisionPaidAccount } from '@/lib/socials/provision-over-allowance';
import { isAccountPaymentRequired } from '@/lib/quota-helpers';
import { accountLimitErrorCode } from '@/lib/quota-helpers';
import { respondToTokenExchangeFailure } from '@/lib/socials/token-exchange-failure'
import { respondToConnectFailure, respondToProviderError } from '@/lib/socials/provider-error'
import { workspaceBillingOwner } from '@/lib/workspace-access';
import { X_LONG_POST_REFUSED_FIELD, X_SUBSCRIPTION_FIELD, subscriptionTypeFrom } from '@/lib/platforms/x/subscription';
import { isXUserSuspendedError } from '@/lib/platforms/x/suspended';

const adminDb = getAdminDb()

export const GET = oncePerCode('x', handleCallback)

async function handleCallback(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams
  const code = searchParams.get('code')
  const state = searchParams.get('state')
  const error = searchParams.get('error')

  if (error) {
    return respondToProviderError({
      platform: 'x',
      state,
      error,
      failureCode: 'x_auth_failed',
    })
  }

  if (!code || !state) {
    return NextResponse.redirect(`${process.env.APP_URL}/home?error=missing_parameters`)
  }

  try {
    // Signed state we minted in /connect; a forged or expired one is refused
    // before any token exchange or account write.
    const stateData = verifyConnectState<{
      workspaceId: string
      userId: string
      v: string
      onboarding?: boolean
      reauthAccountId?: string
    }>(state)
    if (!stateData || !stateData.workspaceId || !stateData.userId || !stateData.v) {
      return respondToBadConnectState('x', state)
    }
    const { workspaceId, v: codeVerifier } = stateData
    // A client link's connect is `client:<linkId>`; the state's userId is then the owner.
    const actorId = connectActorId(stateData)
    // Members are free: the workspace owner pays for every account, so billing,
    // the allowance and the duplicate checks below all run as the owner. The
    // signed-in member who connected it is `connectedBy`.
    const userId = await workspaceBillingOwner(workspaceId, actorId)

    // Create Basic Auth header with client_id:client_secret
    const basicAuth = Buffer.from(
      `${process.env.X_CLIENT_ID}:${process.env.X_CLIENT_SECRET}`
    ).toString('base64')

    const tokenResp = await fetch('https://api.x.com/2/oauth2/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': `Basic ${basicAuth}`,
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: `${process.env.APP_URL}/api/socials/x/callback`,
        code_verifier: codeVerifier,
      }),
    })

    if (!tokenResp.ok) {
      return respondToTokenExchangeFailure({
        status: tokenResp.status,
        body: await tokenResp.text(),
        platform: 'x',
        userId: stateData.userId,
        workspaceId: stateData.workspaceId,
      })
    }

    const tokenData = await tokenResp.json() as {
      access_token: string
      refresh_token?: string
      expires_in?: number
      scope?: string
      token_type: 'bearer'
    }

    // Get user info (to identify the connected account)
    // Request profile_image_url field to get the user's profile picture
    const meResp = await fetch('https://api.x.com/2/users/me?user.fields=id,name,username,profile_image_url,subscription_type', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    })
    if (!meResp.ok) {
      const t = await meResp.text()
      console.error('X users/me failed', t)
      // A suspended X account: X refuses it, not us, and retrying cannot help.
      const code = isXUserSuspendedError(meResp.status, t) ? 'x_account_suspended' : 'profile_fetch_failed'
      return respondToConnectFailure({ platform: 'x', workspaceId, userId, code })
    }
    const me = await meResp.json() as { data: { id: string; name: string; username: string; profile_image_url?: string; subscription_type?: string } }

    // Re-auth target: the exact doc being reconnected, so posts bound to it
    // don't orphan.
    const reauthTarget = await resolveReauthTargetDoc(adminDb, {
      reauthAccountId: stateData.reauthAccountId,
      workspaceId,
      userId,
      platform: 'x',
    });

    // X signed in as someone else (#3523): X authorizes whichever account is
    // logged in to x.com. Another account connected here was refreshed while
    // the one being reconnected stayed broken, or the target took the other
    // account's id and token and its posts went out there. Nothing is
    // written; Connections names both.
    if (reauthTarget && !isReconnectTarget(reauthTarget, { id: me.data.id, handle: me.data.username })) {
      console.warn(`[x] reconnect of ${reauthTarget.id} came back signed in as another account; nothing written`)
      return redirectWithConnectFailure({
        userId,
        workspaceId,
        platform: 'x',
        reason: 'reconnect_wrong_account',
        redirectUrl: reconnectWrongAccountUrl({ workspaceId, platform: 'x', target: reauthTarget, signedInAs: [me.data.username] }),
      })
    }

    // Query existing account using Admin SDK
    const accountsRef = adminDb.collection('social_accounts')
    const existingQuery = await accountsRef
      .where('workspaceId', '==', workspaceId)
      .where('ownerId', '==', userId)
      .where('platform', '==', 'x')
      .where('accountId', '==', me.data.id)
      .limit(1)
      .get()

    // X access tokens expire in 2 hours, but refresh tokens don't expire
    // Since we have auto-refresh, set expiresAt to a long time (1 year) for tracking
    // The actual access token will be refreshed automatically before it expires
    const expiresAt = tokenData.refresh_token
      ? Timestamp.fromDate(new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)) // 1 year
      : Timestamp.fromDate(new Date(Date.now() + (tokenData.expires_in || 7200) * 1000))

    console.log(`X token info: access token expires in ${tokenData.expires_in || 7200} seconds (${((tokenData.expires_in || 7200) / 3600).toFixed(1)} hours). Refresh token valid indefinitely - auto-refresh enabled.`);

    const payload: Record<string, unknown> = {
      workspaceId: workspaceId,
      accountId: me.data.id, // re-normalize stored id to the current value (matters on reauth)
      accountName: me.data.name,
      accountHandle: `@${me.data.username}`,
      isActive: true,
      lastSyncAt: Timestamp.now(),
      accessToken: tokenData.access_token,
      expiresAt: expiresAt,
      tokenHealthStatus: 'healthy',
    }
    if (tokenData.refresh_token) payload.refreshToken = tokenData.refresh_token
    // The X subscription decides the post limit: 25,000 for a subscriber, else 280 (x/subscription.ts).
    const subscription = subscriptionTypeFrom(me.data)
    if (subscription) payload[X_SUBSCRIPTION_FIELD] = subscription
    // Add profile image URL if available - convert to higher quality version and store in Firebase Storage
    if (me.data.profile_image_url) {
      // X API returns URLs with size suffixes like _normal, _bigger, etc.
      // Replace with _400x400 for better quality (400x400 is the recommended size)
      // Handle URLs with and without query parameters
      let highQualityUrl = me.data.profile_image_url

      // Replace size suffixes with _400x400 for better quality
      highQualityUrl = highQualityUrl.replace(
        /_(normal|bigger|mini|reasonably_small)\.(jpg|png|webp)(\?.*)?$/i,
        '_400x400.$2$3'
      )

      // If no size suffix exists, ensure we request the 400x400 version
      // X URLs typically follow pattern: https://pbs.twimg.com/profile_images/{id}/{hash}_normal.jpg
      if (!highQualityUrl.includes('_400x400') && !highQualityUrl.includes('_original')) {
        // Try to add _400x400 before the file extension
        highQualityUrl = highQualityUrl.replace(/\.(jpg|png|webp)(\?.*)?$/i, '_400x400.$1$2')
      }

      // Download and store the profile image in Firebase Storage
      // This prevents 403 errors when the original CDN URL expires
      const storedProfileImageUrl = await storeSocialProfileImage(
        highQualityUrl,
        workspaceId,
        'x',
        me.data.id
      )

      payload.profileImageUrl = storedProfileImageUrl || highQualityUrl
    }

    let accountId: string;
    if (!existingQuery.empty || reauthTarget) {
      // Update existing account (reconnection - update connectedAt). A
      // reconnect lands on its target, checked above to be this account.
      accountId = reauthTarget?.id ?? existingQuery.docs[0].id;
      // A reconnect is free only when the account is ALREADY being paid for.
      // This branch used to skip the allowance entirely, so a document the user
      // had disconnected, abandoned a checkout on, or never paid for came back
      // live for nothing. `gateReconnect` answers with `null` when it is free
      // and owns the write when it is not.
      const gated = await gateReconnect({
        userId,
        actorId,
        workspaceId,
        platform: 'x',
        accountFields: payload,
        existingAccountId: accountId,
      });
      if (gated) return gated;
      await accountsRef.doc(accountId).update({
        ...payload,
        // A reconnect is a fresh tier read, so it lifts X's earlier long-post
        // refusal (`X_PREMIUM_NOTE` promises the longer limit right away).
        [X_LONG_POST_REFUSED_FIELD]: FieldValue.delete(),
        connectedAt: Timestamp.now(),
        ...reconnectedAccountBillingFields(),
      })
    } else {
      // Check social account limit before creating new account
      try {
        const { checkSocialAccountLimit } = await import('@/lib/quota-helpers');
        await checkSocialAccountLimit(userId, 1, 'x', actorId);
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
            platform: 'x',
            accountFields: payload,
          });
        }
        // error-reporting: log-only — a plan-limit refusal answered with a 403 —
        // a product outcome, not a defect
        // A stable code, not the thrown prose. `SocialsTab` used to sniff this
        // message for the substring "social account limit", which meant the
        // refusal could never be translated without breaking the match.
        await captureSocialConnectFailed({
          userId,
          workspaceId,
          platform: 'x',
          reason: 'account_limit_reached',
        });
        return NextResponse.redirect(
          `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=${accountLimitErrorCode(limitError)}`
        );
      }

      // Create new account
      const newAccountRef = await accountsRef.add({
        ownerId: userId,
        connectedBy: actorId,
        platform: 'x',
        connectedAt: Timestamp.now(),
        ...payload,
        ...newAccountBillingFields(),
      });
      accountId = newAccountRef.id;
    }

    // Mark workspace as connected to x and auto-select the account
    // X has a one-account-per-user policy, so we auto-select it
    await adminDb.collection('workspaces').doc(workspaceId).update({
      'settings.socialMediaConnections.x': true,
      'settings.selectedSocialAccounts.x': [accountId],
      connectionsModifiedAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    })

    await captureSocialConnected({
      userId,
      workspaceId,
      platform: 'x',
      isReconnect: !!stateData.reauthAccountId,
      via: 'oauth_callback',
    })
    await nameWorkspaceAfterAccount(workspaceId);

    // Redirect based on onboarding flag
    const redirectPath = stateData.onboarding
      ? `/workspace/${workspaceId}/analytics?success=x_connected`
      : `/workspace/${workspaceId}/connections?success=x_connected`;
    return NextResponse.redirect(`${process.env.APP_URL}${redirectPath}`)
  } catch (e) {
    console.error('Error in X OAuth callback:', e)
    await reportSocialCallbackError({ error: e, platform: 'x', stage: 'callback' });
    // Both tiers, as facebook does: the $exception above is for the stack, this
    // is the outcome in the connect funnel.
    return respondToConnectFailure({ platform: 'x', state, code: 'connection_failed' })
  }
}



