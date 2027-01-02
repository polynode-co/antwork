import { randomUUID } from 'node:crypto';
import { refreshTokenCeilingFrom } from '@/lib/socials/refresh-token-ceiling';
import { connectActorId } from '@/lib/client-links/actor';
import { LINKEDIN_API_VERSION } from '@/lib/platforms/linkedin/api-version';
import { verifyConnectState } from '@/lib/socials/oauth-state';
import { respondToBadConnectState } from '@/lib/socials/bad-connect-state';
import { oncePerCode } from '@/lib/socials/callback-once';
import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { storeSocialProfileImage } from '@/lib/storage-admin';
import { captureSocialConnected, captureSocialConnectFailed } from '@/lib/social-connect-analytics'
import { nameWorkspaceAfterAccount } from '@/lib/workspace-naming';
import { reportSocialCallbackError } from '@/lib/social-connect-analytics';
import { markConnectAttemptsAtPicker } from '@/lib/socials/connect-attempts';
import { checkSocialAccountLimit, isSocialAccountLimitReached } from '@/lib/quota-helpers';
import { newAccountBillingFields, reconnectedAccountBillingFields } from '@/lib/socials/account-billing';
import { isAccountPaymentRequired } from '@/lib/quota-helpers';
import {
  AccountCheckoutNeeded,
  gateReconnect,
  provisionPaidAccount,
} from '@/lib/socials/provision-over-allowance';
import { readProviderError, respondToTokenExchangeFailure } from '@/lib/socials/token-exchange-failure';
import { respondToConnectFailure, respondToProviderError } from '@/lib/socials/provider-error';
import { workspaceBillingOwner } from '@/lib/workspace-access';

const adminDb = getAdminDb();

export const GET = oncePerCode('linkedin', handleCallback);

async function handleCallback(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const error = searchParams.get('error');

  // Handle OAuth errors
  if (error) {
    return respondToProviderError({
      platform: 'linkedin',
      state,
      error,
      failureCode: 'linkedin_auth_failed',
    });
  }

  if (!code || !state) {
    return NextResponse.redirect(
      `${process.env.APP_URL}/home?error=missing_parameters`
    );
  }

  try {
    // The state is the signed one we minted in /connect. A forged or expired
    // one verifies to null and is refused here, before any account is written.
    const stateData = verifyConnectState<{
      workspaceId: string;
      userId: string;
      onboarding?: boolean;
      reauthAccountId?: string;
    }>(decodeURIComponent(state));

    if (!stateData || !stateData.workspaceId || !stateData.userId) {
      return respondToBadConnectState('linkedin', state);
    }
    const { workspaceId } = stateData;
    // A client link's connect is `client:<linkId>`; the state's userId is then the owner.
    const actorId = connectActorId(stateData);
    // Members are free: the workspace owner pays for every account, so billing,
    // the allowance and the duplicate checks below all run as the owner. The
    // signed-in member who connected it is `connectedBy`.
    const userId = await workspaceBillingOwner(workspaceId, actorId);

    // Exchange authorization code for access token
    const tokenResponse = await fetch('https://www.linkedin.com/oauth/v2/accessToken', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: process.env.LINKEDIN_CLIENT_ID || '',
        client_secret: process.env.LINKEDIN_CLIENT_SECRET || '',
        redirect_uri: `${process.env.APP_URL}/api/socials/linkedin/callback`,
      }),
    });

    if (!tokenResponse.ok) {
      return respondToTokenExchangeFailure({
        status: tokenResponse.status,
        body: await tokenResponse.text(),
        platform: 'linkedin',
        userId,
        actorId,
        workspaceId,
      });
    }

    const tokenData = await tokenResponse.json();
    const { access_token, expires_in, refresh_token } = tokenData;

    // Get LinkedIn profile information using v2 API (not OpenID Connect)
    const profileResponse = await fetch('https://api.linkedin.com/v2/me', {
      headers: {
        Authorization: `Bearer ${access_token}`,
        'LinkedIn-Version': LINKEDIN_API_VERSION,
      },
    });

    if (!profileResponse.ok) {
      const body = await profileResponse.text();
      const providerError = readProviderError(body);
      console.warn(
        JSON.stringify({
          severity: 'WARNING',
          message: 'Failed to fetch LinkedIn profile',
          platform: 'linkedin',
          status: profileResponse.status,
          provider_error: providerError.error ?? null,
          provider_error_description: providerError.description ?? null,
          // LinkedIn's refusals carry a code and a sentence. Anything else is
          // logged short, and never with the token in it.
          body:
            providerError.error || providerError.description
              ? undefined
              : body.split(access_token).join('[token]').slice(0, 300),
        })
      );
      return respondToConnectFailure({ platform: 'linkedin', workspaceId, userId, code: 'profile_fetch_failed' });
    }

    const profileData = await profileResponse.json();

    // Get email address separately (if r_emailaddress scope is available)
    // Note: Email might not be available with r_basicprofile alone
    let emailAddress = '';
    try {
      const emailResponse = await fetch('https://api.linkedin.com/v2/emailAddress?q=members&projection=(elements*(handle~))', {
        headers: {
          Authorization: `Bearer ${access_token}`,
          'LinkedIn-Version': LINKEDIN_API_VERSION,
        },
      });
      
      if (emailResponse.ok) {
        const emailData = await emailResponse.json();
        emailAddress = emailData.elements?.[0]?.['handle~']?.emailAddress || '';
      } else {
        console.log('Email API not available (scope may not be granted)');
      }
    } catch (error) {
      // error-reporting: log-only — optional profile enrichment; the connection
      // completes without it
      console.log('Failed to fetch email address:', error);
    }

    // Extract profile information from v2 API response
    const personId = profileData.id;
    const firstName = profileData.localizedFirstName || '';
    const lastName = profileData.localizedLastName || '';
    const fullName = `${firstName} ${lastName}`.trim();
    
    // Fetch higher quality profile picture using LinkedIn Profile API
    let profileImageUrl = '';
    try {
      // Fetch profile with profile picture using Profile API
      const profileApiResponse = await fetch(
        `https://api.linkedin.com/v2/me?projection=(id,profilePicture(displayImage~:playableStreams))`,
        {
          headers: {
            Authorization: `Bearer ${access_token}`,
            'LinkedIn-Version': LINKEDIN_API_VERSION,
          },
        }
      );
      
      if (profileApiResponse.ok) {
        const profileApiData = await profileApiResponse.json();
        // Extract the highest quality image from the profilePicture
        const profilePicture = profileApiData.profilePicture?.['displayImage~']?.elements;
        if (profilePicture && Array.isArray(profilePicture) && profilePicture.length > 0) {
          // Find the highest resolution image (usually the last one or largest)
          const highQualityImage = profilePicture
            .sort((a: { width?: number }, b: { width?: number }) => (b.width || 0) - (a.width || 0))[0];
          if (highQualityImage?.identifiers?.[0]?.identifier) {
            profileImageUrl = highQualityImage.identifiers[0].identifier;
            console.log('Using high-quality profile picture from Profile API');
          }
        }
      }
    } catch (error) {
      // error-reporting: log-only — optional profile enrichment; the connection
      // completes without it
      console.log('Failed to fetch high-quality profile picture:', error);
    }

    // Get organization pages the user has access to
    // Note: This requires r_organization_social scope (Community Management API)
    // If the scope is not included, this API call will fail gracefully and continue with personal profile only
    type LinkedInOrganization = {
      ['organization~']?: {
        id: string;
        localizedName?: string;
        vanityName?: string;
        logoV2?: {
          ['original~']?: {
            elements?: Array<{
              width?: number;
              identifiers?: Array<{ identifier?: string }>;
            }>;
          };
        };
      };
    };

    let organizations: LinkedInOrganization[] = [];
    try {
      const orgsResponse = await fetch('https://api.linkedin.com/v2/organizationAcls?q=roleAssignee&projection=(elements*(organization~(id,localizedName,vanityName,logoV2(original~:playableStreams))))', {
        headers: {
          Authorization: `Bearer ${access_token}`,
          'LinkedIn-Version': LINKEDIN_API_VERSION,
          'X-Restli-Protocol-Version': '2.0.0',
        },
      });
      
      console.log('Organizations API response status:', orgsResponse.status);
      
      if (orgsResponse.ok) {
        const orgsData = await orgsResponse.json();
        console.log('Organizations data:', JSON.stringify(orgsData, null, 2));
        organizations = orgsData.elements || [];
        console.log('Found', organizations.length, 'organizations');
      } else {
        const errorText = await orgsResponse.text();
        console.error('Organizations API error:', {
          status: orgsResponse.status,
          error: errorText,
          note: 'This may be due to: 1) Community Management API not being the ONLY product on the app, 2) User not having ADMINISTRATOR role on organizations, 3) Scope not granted in token'
        });
      }
    } catch (error) {
      // error-reporting: log-only — the organizations lookup is optional: a
      // member without ADMINISTRATOR role on any company page legitimately has
      // none, and the personal profile below is still connectable.
      console.error('Organizations API call failed:', error);
    }

    // Prepare account data for selection page
    const accounts: Array<{
      id: string;
      name: string;
      handle?: string;
      type: 'personal' | 'organization';
      profileImageUrl?: string;
    }> = [];

    // Download and store personal profile image in Firebase Storage
    // This prevents 403 errors when the original CDN URL expires
    const storedPersonalProfileImageUrl = await storeSocialProfileImage(
      profileImageUrl,
      workspaceId,
      'linkedin',
      String(personId)
    );

    // Add personal account. Omit profileImageUrl entirely when missing —
    // setting it to `undefined` makes Firestore reject the session write.
    accounts.push({
      id: String(personId), // Ensure ID is always a string
      name: fullName || 'LinkedIn User',
      handle: emailAddress,
      type: 'personal',
      ...(storedPersonalProfileImageUrl ? { profileImageUrl: storedPersonalProfileImageUrl } : {}),
    });

    // Add organization accounts
    for (const org of organizations) {
      try {
        const organization = org['organization~'];
        if (!organization) continue;

        const orgId = String(organization.id); // Ensure ID is always a string
        const orgName = organization.localizedName || 'Unknown Organization';
        const orgVanityName = organization.vanityName;

        // Extract logo - handle different possible structures
        let orgLogo = '';
        try {
          const logoV2 = organization.logoV2;
          if (logoV2?.['original~']?.elements) {
            // Try to find the highest quality logo (usually 400x400 or the last one)
            const elements = logoV2['original~'].elements;
            if (Array.isArray(elements) && elements.length > 0) {
              // Sort by width if available, or just take the last one (usually highest quality)
              const sortedElements = elements.sort((a: { width?: number }, b: { width?: number }) =>
                (b.width || 0) - (a.width || 0)
              );
              orgLogo = sortedElements[0]?.identifiers?.[0]?.identifier || '';
            }
          }
        } catch (logoError) {
          // error-reporting: log-only — best-effort cleanup; the operation it
          // follows already succeeded
          console.log('Failed to extract organization logo:', logoError);
          // Continue without logo - not a critical error
        }

        // Download and store organization logo in Firebase Storage
        // This prevents 403 errors when the original CDN URL expires
        const storedOrgLogo = orgLogo
          ? await storeSocialProfileImage(orgLogo, workspaceId, 'linkedin', `org-${orgId}`)
          : undefined;

        accounts.push({
          id: orgId,
          name: orgName,
          handle: orgVanityName,
          type: 'organization',
          ...(storedOrgLogo ? { profileImageUrl: storedOrgLogo } : {}),
        });
      } catch (orgError) {
        // error-reporting: log-only — best-effort cleanup; the operation it
        // follows already succeeded
        console.error('Error processing organization:', orgError);
        // Continue with other organizations - don't fail the whole flow
      }
    }

    // Generate a unique session ID for storing temporary OAuth data
    const sessionId = `linkedin_${Date.now()}_${randomUUID()}`;
    const expiresAt = Timestamp.fromDate(new Date(Date.now() + expires_in * 1000));

    // Store OAuth data temporarily in Firestore (expires in 10 minutes)
    // `reauthAccountId` (when present) marks this session as a re-auth of an
    // existing account. The accounts route uses it to keep that account
    // pickable in the select UI even though it's already "connected" —
    // otherwise the user can't re-pick their own expired account to refresh
    // its token. See list_social_accounts' reauthUrl for the entry point.
    const sessionData: Record<string, unknown> = {
      platform: 'linkedin',
      userId,
      actorId,
      workspaceId,
      accessToken: access_token,
      refreshToken: refresh_token || null,
      expiresAt,
      expiresIn: expires_in,
      accounts,
      onboarding: stateData.onboarding || false,
      createdAt: Timestamp.now(),
      expiresAtTimestamp: Timestamp.fromDate(new Date(Date.now() + 10 * 60 * 1000)), // 10 minutes
    };
    if (typeof stateData.reauthAccountId === 'string' && stateData.reauthAccountId) {
      sessionData.reauthAccountId = stateData.reauthAccountId;
    }

    await adminDb.collection('oauth_sessions').doc(sessionId).set(sessionData);
    // The provider came back; what is left is our picker. Walking away from it
    // is still an abandon, but the sweep reports it at the `picker` stage.
    await markConnectAttemptsAtPicker({ userId, platform: 'linkedin' });

    // Redirect to account selection page (onboarding or workspace)
    const isOnboarding = stateData.onboarding || false;

    // During onboarding, automatically connect the first account ONLY if there's just one account
    // If there are multiple accounts (personal + company pages), redirect to select page
    if (isOnboarding && accounts.length === 1) {
      try {
        const firstAccount = accounts[0];
        const accountId = String(firstAccount.id);

        // Check if account already exists
        const existingAccounts = await adminDb.collection('social_accounts')
          .where('workspaceId', '==', workspaceId)
          .where('ownerId', '==', userId)
          .where('platform', '==', 'linkedin')
          .where('accountId', '==', accountId)
          .limit(1)
          .get();

        const ceiling = refreshTokenCeilingFrom('linkedin');
        const accountData: Record<string, unknown> = {
          workspaceId,
          accountName: firstAccount.name,
          accountHandle: firstAccount.handle || firstAccount.name,
          accountType: firstAccount.type,
          profileImageUrl: firstAccount.profileImageUrl || null,
          isActive: true,
          lastSyncAt: Timestamp.now(),
          accessToken: access_token,
          expiresAt,
          // The one-year wall. `expiresAt` above is the ~60-day ACCESS token
          // and moves forward on every refresh; this does not, because
          // LinkedIn does not extend a refresh token by using it. Without it
          // the account reads healthy until the day refresh starts failing.
          refreshTokenExpiresAt: ceiling
            ? Timestamp.fromDate(ceiling)
            : null,
          tokenHealthStatus: 'healthy',
        };

        if (refresh_token) {
          accountData.refreshToken = refresh_token;
        }

        if (!existingAccounts.empty) {
          // A reconnect is free only when the account is ALREADY being paid
          // for. This branch used to skip the allowance entirely, so a document
          // the user had disconnected, abandoned a checkout on, or never paid
          // for came back live for nothing. `gateReconnect` answers with `null`
          // when it is free and owns the write when it is not.
          const gated = await gateReconnect({
            userId,
            actorId,
            workspaceId,
            platform: 'linkedin',
            accountFields: accountData,
            existingAccountId: existingAccounts.docs[0].id,
          });
          if (gated) return gated;
          // Update existing account
          await adminDb.collection('social_accounts').doc(existingAccounts.docs[0].id).update({
            ...accountData,
            connectedAt: Timestamp.now(),
            ...reconnectedAccountBillingFields(),
          });
        } else {
          // This branch had NO limit check. `linkedin/select` enforced one, but
          // the single-account onboarding auto-connect bypassed it entirely, so
          // an account could always be created here regardless of allowance.
          try {
            await checkSocialAccountLimit(userId, 1, 'linkedin', actorId);
          } catch (limitError) {
            // Re-thrown carrying the payload: the handler that can open a
            // checkout is the outer catch, which cannot see `accountData`.
            if (isAccountPaymentRequired(limitError)) {
              throw new AccountCheckoutNeeded(accountData as Record<string, unknown>);
            }
            throw limitError;
          }

          // Create new account
          await adminDb.collection('social_accounts').add({
            workspaceId,
            ownerId: userId,
            connectedBy: actorId,
            platform: 'linkedin',
            accountId,
            ...accountData,
            connectedAt: Timestamp.now(),
            ...newAccountBillingFields(),
          });
        }

        // Update workspace settings to mark LinkedIn as connected
        await adminDb.collection('workspaces').doc(workspaceId).update({
          'settings.socialMediaConnections.linkedin': true,
          connectionsModifiedAt: Timestamp.now(),
          updatedAt: Timestamp.now(),
        });

        // Clean up session data
        await adminDb.collection('oauth_sessions').doc(sessionId).delete();

        // Voice profile generation skipped for LinkedIn — r_member_social scope
        // is closed by LinkedIn and not accepting access requests.

        await captureSocialConnected({
          userId,
          workspaceId,
          platform: 'linkedin',
          isReconnect: !!stateData.reauthAccountId,
          via: 'oauth_callback',
        })
        await nameWorkspaceAfterAccount(workspaceId);

        // Redirect back to onboarding with success
        return NextResponse.redirect(`${process.env.APP_URL}/workspace/${workspaceId}/analytics?success=linkedin_connected`);
      } catch (autoConnectError) {
        // error-reporting: log-only — every branch below is a product outcome
        // with its own event: billed, refused, or a retryable connect failure.
        //
        // Per-account billing: park the account and send them to checkout.
        if (autoConnectError instanceof AccountCheckoutNeeded) {
          return provisionPaidAccount({
            userId,
            workspaceId,
            platform: 'linkedin',
            accountFields: autoConnectError.accountFields,
          });
        }
        // error-reporting: log-only — both branches below emit
        // `captureSocialConnectFailed`, which is the right tier: the user lands
        // back with the account unconnected, an outcome to count rather than a
        // defect to fix.
        //
        // A plan refusal is not a connection failure and must not be labelled
        // as one — the reason feeds the funnel.
        if (isSocialAccountLimitReached(autoConnectError)) {
          await captureSocialConnectFailed({
            userId,
            workspaceId,
            platform: 'linkedin',
            reason: 'account_limit_reached',
          });
          return NextResponse.redirect(
            `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=${autoConnectError.code}`
          );
        }
        // error-reporting: log-only — `captureSocialConnectFailed` below is the
        // product event for this, and it is the right tier: the user lands back
        // on the dashboard with the account unconnected, which is an outcome to
        // count rather than a defect to fix.
        console.error('Error auto-connecting LinkedIn account during onboarding:', autoConnectError);
        await captureSocialConnectFailed({
          userId,
          workspaceId,
          platform: 'linkedin',
          reason: 'linkedin_connection_failed',
        })

        // Redirect back to onboarding with error if auto-connect fails
        return respondToConnectFailure({ platform: 'linkedin', workspaceId, userId, code: 'linkedin_connection_failed' });
      }
    }

    // For workspace flow OR onboarding with multiple accounts, redirect to select page
    // The select page will redirect back to onboarding after selection if onboarding flag is set
    // The picker is a modal on Connections now, not a route of its own. The
    // user came back from LinkedIn to pick which pages to connect; landing them
    // where the accounts live means closing the picker leaves them somewhere
    // that makes sense, instead of on a standalone page whose only exit was
    // /analytics.
    const redirectPath = `/workspace/${workspaceId}/connections?select=linkedin&sessionId=${sessionId}`;
    return NextResponse.redirect(`${process.env.APP_URL}${redirectPath}`);
  } catch (error) {
    console.error('Error in LinkedIn OAuth callback:', error);
    await reportSocialCallbackError({ error: error, platform: 'linkedin', stage: 'callback' });
    // Both tiers, as facebook does: the $exception above is for the stack, this
    // is the outcome in the connect funnel.
    return respondToConnectFailure({ platform: 'linkedin', state, code: 'connection_failed' });
  }
}
