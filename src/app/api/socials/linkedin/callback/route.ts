import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';

const adminDb = getAdminDb();

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const error = searchParams.get('error');

  // Handle OAuth errors
  if (error) {
    // Try to get workspaceId from state for better redirect
    let workspaceId = '';
    try {
      if (state) {
        const decoded = JSON.parse(Buffer.from(state, 'base64').toString('utf-8'));
        workspaceId = decoded.workspaceId || '';
      }
    } catch (e) {
      console.error('Failed to decode state:', e);
    }
    const redirectUrl = workspaceId 
      ? `${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=linkedin_auth_failed`
      : `${process.env.NEXT_PUBLIC_APP_URL}/home?error=linkedin_auth_failed`;
    return NextResponse.redirect(redirectUrl);
  }

  if (!code || !state) {
    return NextResponse.redirect(
      `${process.env.NEXT_PUBLIC_APP_URL}/home?error=missing_parameters`
    );
  }

  try {
    // Decode state to get workspaceId, userId, and onboarding flag
    const stateData = JSON.parse(
      Buffer.from(state, 'base64').toString('utf-8')
    );
    const { workspaceId, userId } = stateData;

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
        redirect_uri: `${process.env.NEXT_PUBLIC_APP_URL}/api/socials/linkedin/callback`,
      }),
    });

    if (!tokenResponse.ok) {
      const errorData = await tokenResponse.text();
      console.error('LinkedIn token exchange failed:', errorData);
      return NextResponse.redirect(
        `${process.env.NEXT_PUBLIC_APP_URL}/home?error=token_exchange_failed`
      );
    }

    const tokenData = await tokenResponse.json();
    const { access_token, expires_in, refresh_token } = tokenData;

    // Get LinkedIn profile information
    const profileResponse = await fetch('https://api.linkedin.com/v2/userinfo', {
      headers: {
        Authorization: `Bearer ${access_token}`,
      },
    });

    if (!profileResponse.ok) {
      console.error('Failed to fetch LinkedIn profile');
      return NextResponse.redirect(
        `${process.env.NEXT_PUBLIC_APP_URL}/home?error=profile_fetch_failed`
      );
    }

    const profileData = await profileResponse.json();

    // Get organization pages the user has access to
    type LinkedInOrganization = {
      ['organization~']?: {
        id: string;
        localizedName?: string;
        vanityName?: string;
        logoV2?: {
          ['original~']?: {
            elements?: Array<{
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
          'LinkedIn-Version': '202401',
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
        console.error('Failed to fetch organizations. Status:', orgsResponse.status, 'Error:', errorText);
      }
    } catch (error) {
      console.error('Failed to fetch LinkedIn organizations:', error);
    }

    // Helper function to sync organization accounts
    const syncOrganizationAccounts = async (
      userId: string,
      workspaceId: string,
      organizations: LinkedInOrganization[],
      accessToken: string,
      refreshToken: string | undefined,
      expiresAt: admin.firestore.Timestamp
    ): Promise<void> => {
      console.log('Syncing', organizations.length, 'organization accounts');
      for (const org of organizations) {
        console.log('Processing org:', JSON.stringify(org, null, 2));
        const organization = org['organization~'];
        if (!organization) {
          console.log('No organization~ field found, skipping');
          continue;
        }
        const orgId = organization.id;
        const orgName = organization.localizedName;
        const orgVanityName = organization.vanityName;
        const orgLogo = organization.logoV2?.['original~']?.elements?.[0]?.identifiers?.[0]?.identifier;
        console.log('Creating/updating org account:', { orgId, orgName, orgVanityName });
        // Check if org account already exists
        const existingOrgAccounts = await adminDb.collection('social_accounts')
          .where('workspaceId', '==', workspaceId)
          .where('ownerId', '==', userId)
          .where('platform', '==', 'linkedin')
          .where('accountId', '==', orgId)
          .limit(1)
          .get();
        
        const orgAccountData: Record<string, unknown> = {
          workspaceId: workspaceId,
          accountName: orgName,
          accountHandle: orgVanityName || orgName,
          accountType: 'organization',
          profileImageUrl: orgLogo,
          isActive: true,
          lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
          accessToken: accessToken,
          expiresAt,
        };
        if (refreshToken) {
          orgAccountData.refreshToken = refreshToken;
        }
        if (!existingOrgAccounts.empty) {
          // Update existing org account
          await adminDb.collection('social_accounts').doc(existingOrgAccounts.docs[0].id).update(orgAccountData);
        } else {
          // Create new org account
          await adminDb.collection('social_accounts').add({
            workspaceId: workspaceId,
            ownerId: userId,
            platform: 'linkedin',
            accountId: orgId,
            ...orgAccountData,
            connectedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        }
      }
    };

    // Check if account already exists
    const existingAccounts = await adminDb.collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .where('ownerId', '==', userId)
      .where('platform', '==', 'linkedin')
      .where('accountId', '==', profileData.sub)
      .limit(1)
      .get();

    const expiresAt = admin.firestore.Timestamp.fromDate(new Date(Date.now() + expires_in * 1000));

    if (!existingAccounts.empty) {
      // Update existing account
      const existingDoc = existingAccounts.docs[0];
      const updateData: Record<string, unknown> = {
        workspaceId: workspaceId,
        accountName: profileData.name || profileData.given_name + ' ' + profileData.family_name,
        accountHandle: profileData.email,
        accountType: 'personal',
        profileImageUrl: profileData.picture,
        isActive: true,
        lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
        accessToken: access_token, // TODO: Encrypt in production
        expiresAt,
      };
      
      // Only add refresh_token if it exists
      if (refresh_token) {
        updateData.refreshToken = refresh_token; // TODO: Encrypt in production
      }
      
      await adminDb.collection('social_accounts').doc(existingDoc.id).update(updateData);
      
      // Also update/create organization accounts
      await syncOrganizationAccounts(userId, workspaceId, organizations, access_token, refresh_token, expiresAt);
    } else {
      // Check social account limit before creating new account
      try {
        const { checkSocialAccountLimit } = await import('@/lib/quota-helpers');
        await checkSocialAccountLimit(userId);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Social account limit reached';
        return NextResponse.redirect(
          `${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=${encodeURIComponent(errorMessage)}`
        );
      }
      
      // Create new social account record
      const newAccountData: Record<string, unknown> = {
        workspaceId: workspaceId,
        ownerId: userId,
        platform: 'linkedin',
        accountId: profileData.sub,
        accountName: profileData.name || profileData.given_name + ' ' + profileData.family_name,
        accountHandle: profileData.email,
        accountType: 'personal',
        profileImageUrl: profileData.picture,
        isActive: true,
        connectedAt: admin.firestore.FieldValue.serverTimestamp(),
        lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
        accessToken: access_token, // TODO: Encrypt in production
        expiresAt,
      };
      
      // Only add refresh_token if it exists
      if (refresh_token) {
        newAccountData.refreshToken = refresh_token; // TODO: Encrypt in production
      }
      
      await adminDb.collection('social_accounts').add(newAccountData);
      
      // Also create organization accounts
      await syncOrganizationAccounts(userId, workspaceId, organizations, access_token, refresh_token, expiresAt);
    }

    // Update workspace settings to mark LinkedIn as connected
    await adminDb.collection('workspaces').doc(workspaceId).update({
      'settings.socialMediaConnections.linkedin': true,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // Redirect based on onboarding flag
    const redirectPath = stateData.onboarding 
      ? `/onboarding?success=linkedin_connected`
      : `/workspace/${workspaceId}/socials?success=linkedin_connected`;
    return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}${redirectPath}`);
  } catch (error) {
    console.error('Error in LinkedIn OAuth callback:', error);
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
