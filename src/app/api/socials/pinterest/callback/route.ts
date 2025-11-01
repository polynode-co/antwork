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
    let workspaceId = '';
    try {
      if (state) {
        const decoded = JSON.parse(Buffer.from(state, 'base64url').toString('utf-8'));
        workspaceId = decoded.workspaceId || '';
      }
    } catch (e) {
      console.error('Failed to decode state:', e);
    }
    const redirectUrl = workspaceId
      ? `${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=pinterest_auth_failed`
      : `${process.env.NEXT_PUBLIC_APP_URL}/home?error=pinterest_auth_failed`;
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
      Buffer.from(state, 'base64url').toString('utf-8')
    );
    const { workspaceId, userId, onboarding } = stateData;

    const clientId = process.env.PINTEREST_CLIENT_ID;
    const clientSecret = process.env.PINTEREST_CLIENT_SECRET;
    const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/socials/pinterest/callback`;

    if (!clientId || !clientSecret) {
      return NextResponse.redirect(
        `${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=pinterest_config_missing`
      );
    }

    // Exchange authorization code for access token
    // Pinterest OAuth 2.0 token endpoint
    // Docs: https://developers.pinterest.com/docs/api/v5/#tag/oauth2
    // Pinterest uses Basic Authentication with client_id:client_secret
    const basicAuth = Buffer.from(
      `${clientId}:${clientSecret}`
    ).toString('base64');

    const tokenResponse = await fetch('https://api.pinterest.com/v5/oauth/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': `Basic ${basicAuth}`,
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
      }),
    });

    if (!tokenResponse.ok) {
      const errorData = await tokenResponse.text();
      console.error('Pinterest token exchange failed:', {
        status: tokenResponse.status,
        statusText: tokenResponse.statusText,
        error: errorData,
        redirectUri: redirectUri,
      });
      return NextResponse.redirect(
        `${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=token_exchange_failed`
      );
    }

    const tokenData = await tokenResponse.json();
    
    const access_token = tokenData.access_token;
    const refresh_token = tokenData.refresh_token;
    const expires_in = tokenData.expires_in;

    if (!access_token) {
      console.error('No access token in Pinterest response:', tokenData);
      return NextResponse.redirect(
        `${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=no_access_token`
      );
    }

    // Get Pinterest user information
    // Docs: https://developers.pinterest.com/docs/api/v5/#operation/user_account/get
    const userResponse = await fetch(
      'https://api.pinterest.com/v5/user_account',
      {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${access_token}`,
        },
      }
    );

    if (!userResponse.ok) {
      const errorText = await userResponse.text();
      console.error('Failed to fetch Pinterest user info:', errorText);
      return NextResponse.redirect(
        `${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=user_info_fetch_failed`
      );
    }

    const userData = await userResponse.json();
    
    const userId_pinterest = userData.username || userData.id || `pinterest_${Date.now()}`;
    const username = userData.username || 'Pinterest User';
    const profileImageUrl = userData.profile_image;

    // Get user's boards to use the first board as default
    // Docs: https://developers.pinterest.com/docs/api/v5/#operation/boards/list
    let defaultBoardId: string | null = null;
    try {
      const boardsResponse = await fetch(
        'https://api.pinterest.com/v5/boards',
        {
          method: 'GET',
          headers: {
            'Authorization': `Bearer ${access_token}`,
          },
        }
      );

      if (boardsResponse.ok) {
        const boardsData = await boardsResponse.json();
        const boards = boardsData.items || [];
        if (boards.length > 0) {
          // Use the first board's ID
          defaultBoardId = boards[0].id;
        }
      }
    } catch (error) {
      console.warn('Could not fetch Pinterest boards:', error);
      // Continue without board ID - user can select it later
    }

    // Check if account already exists
    const existingAccounts = await adminDb.collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .where('ownerId', '==', userId)
      .where('platform', '==', 'pinterest')
      .where('accountId', '==', userId_pinterest)
      .limit(1)
      .get();

    const expiresAt = expires_in
      ? admin.firestore.Timestamp.fromDate(new Date(Date.now() + expires_in * 1000))
      : null;

    const accountData: Record<string, unknown> = {
      workspaceId: workspaceId,
      accountName: username,
      accountHandle: `@${username}`,
      accountType: 'personal',
      profileImageUrl: profileImageUrl,
      isActive: true,
      lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
      accessToken: access_token,
    };

    if (refresh_token) {
      accountData.refreshToken = refresh_token;
    }

    if (expiresAt) {
      accountData.expiresAt = expiresAt;
    }

    // Store the default board ID in accountId (or we could add a boardId field later)
    // For now, using the user's Pinterest ID as accountId
    const accountIdToStore = defaultBoardId || userId_pinterest;

    let accountDocId: string;

    if (!existingAccounts.empty) {
      // Update existing account
      accountDocId = existingAccounts.docs[0].id;
      await adminDb.collection('social_accounts').doc(accountDocId).update(accountData);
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

      // Create new account
      const newAccountRef = await adminDb.collection('social_accounts').add({
        workspaceId: workspaceId,
        ownerId: userId,
        platform: 'pinterest',
        accountId: accountIdToStore, // Using board ID or user ID as accountId
        connectedAt: admin.firestore.FieldValue.serverTimestamp(),
        ...accountData,
      });
      accountDocId = newAccountRef.id;
    }

    // Update workspace settings to mark Pinterest as connected and auto-select the account
    await adminDb.collection('workspaces').doc(workspaceId).update({
      'settings.socialMediaConnections.pinterest': true,
      'settings.selectedSocialAccounts.pinterest': [accountDocId],
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // Redirect based on onboarding flag
    const redirectPath = onboarding
      ? `/onboarding?success=pinterest_connected`
      : `/workspace/${workspaceId}/socials?success=pinterest_connected`;
    return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}${redirectPath}`);
  } catch (error) {
    console.error('Error in Pinterest OAuth callback:', error);
    let workspaceId = '';
    try {
      if (state) {
        const decoded = JSON.parse(Buffer.from(state, 'base64url').toString('utf-8'));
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

