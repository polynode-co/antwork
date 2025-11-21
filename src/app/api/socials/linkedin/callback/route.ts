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

    // Get LinkedIn profile information using v2 API (not OpenID Connect)
    const profileResponse = await fetch('https://api.linkedin.com/v2/me', {
      headers: {
        Authorization: `Bearer ${access_token}`,
        'LinkedIn-Version': '202401',
      },
    });

    if (!profileResponse.ok) {
      console.error('Failed to fetch LinkedIn profile');
      return NextResponse.redirect(
        `${process.env.NEXT_PUBLIC_APP_URL}/home?error=profile_fetch_failed`
      );
    }

    const profileData = await profileResponse.json();

    // Get email address separately (if r_emailaddress scope is available)
    // Note: Email might not be available with r_basicprofile alone
    let emailAddress = '';
    try {
      const emailResponse = await fetch('https://api.linkedin.com/v2/emailAddress?q=members&projection=(elements*(handle~))', {
        headers: {
          Authorization: `Bearer ${access_token}`,
          'LinkedIn-Version': '202401',
        },
      });
      
      if (emailResponse.ok) {
        const emailData = await emailResponse.json();
        emailAddress = emailData.elements?.[0]?.['handle~']?.emailAddress || '';
      } else {
        console.log('Email API not available (scope may not be granted)');
      }
    } catch (error) {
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
            'LinkedIn-Version': '202401',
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
        // Expected when r_organization_social scope is not included
        console.log('Organizations API not available (scope not included or not approved). Status:', orgsResponse.status, 'Error:', errorText);
      }
    } catch (error) {
      // Expected when r_organization_social scope is not included
      console.log('Organizations API call skipped (scope not included):', error);
    }

    // Prepare account data for selection page
    const accounts: Array<{
      id: string;
      name: string;
      handle?: string;
      type: 'personal' | 'organization';
      profileImageUrl?: string;
    }> = [];

    // Add personal account
    accounts.push({
      id: String(personId), // Ensure ID is always a string
      name: fullName || 'LinkedIn User',
      handle: emailAddress,
      type: 'personal',
      profileImageUrl: profileImageUrl,
    });

    // Add organization accounts
    for (const org of organizations) {
      const organization = org['organization~'];
      if (!organization) continue;
      
      const orgId = String(organization.id); // Ensure ID is always a string
      const orgName = organization.localizedName || 'Unknown Organization';
      const orgVanityName = organization.vanityName;
      const orgLogo = organization.logoV2?.['original~']?.elements?.[0]?.identifiers?.[0]?.identifier;
      
      accounts.push({
        id: orgId,
        name: orgName,
        handle: orgVanityName,
        type: 'organization',
        profileImageUrl: orgLogo,
      });
    }

    // Generate a unique session ID for storing temporary OAuth data
    const sessionId = `linkedin_${Date.now()}_${Math.random().toString(36).substring(2, 15)}`;
    const expiresAt = admin.firestore.Timestamp.fromDate(new Date(Date.now() + expires_in * 1000));

    // Store OAuth data temporarily in Firestore (expires in 10 minutes)
    const sessionData = {
      platform: 'linkedin',
      userId,
      workspaceId,
      accessToken: access_token,
      refreshToken: refresh_token || null,
      expiresAt,
      expiresIn: expires_in,
      accounts,
      onboarding: stateData.onboarding || false,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      expiresAtTimestamp: admin.firestore.Timestamp.fromDate(new Date(Date.now() + 10 * 60 * 1000)), // 10 minutes
    };

    await adminDb.collection('oauth_sessions').doc(sessionId).set(sessionData);

    // Redirect to account selection page (onboarding or workspace)
    const isOnboarding = stateData.onboarding || false;
    const redirectPath = isOnboarding
      ? `/onboarding/socials/linkedin/select?sessionId=${sessionId}`
      : `/workspace/${workspaceId}/socials/linkedin/select?sessionId=${sessionId}`;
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
