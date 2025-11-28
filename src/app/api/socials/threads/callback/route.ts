import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';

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
  platform: 'threads';
  accountId: string;
  accountName: string;
  accountHandle: string;
  accountType: 'personal';
  accessToken: string;
  isActive: boolean;
  connectedAt: Date;
  lastSyncAt: Date;
  expiresAt?: admin.firestore.Timestamp; // Firestore Timestamp for proper storage
  profileImageUrl?: string;
  appScopedUserId?: string; // App-scoped user ID for deletion callback matching
}

/**
 * Threads OAuth callback endpoint
 * Handles the callback from Threads after user authorization
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const error = searchParams.get('error');
  
  try {

    if (error) {
      console.error('Threads OAuth error:', error);
      // Try to get workspaceId from state for better redirect
      let workspaceId = '';
      try {
        if (state) {
          const decoded = JSON.parse(Buffer.from(state, 'base64').toString());
          workspaceId = decoded.workspaceId || '';
        }
      } catch (e) {
        console.error('Failed to decode state:', e);
      }
      const redirectUrl = workspaceId 
        ? `${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=threads_auth_failed`
        : `${process.env.NEXT_PUBLIC_APP_URL}/home?error=threads_auth_failed`;
      return NextResponse.redirect(redirectUrl);
    }

    if (!code || !state) {
      return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/home?error=threads_auth_invalid`);
    }

    // Decode and validate state
    let stateData;
    try {
      stateData = JSON.parse(Buffer.from(state, 'base64').toString());
    } catch (error) {
      console.error('Invalid state parameter:', error);
      return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/home?error=threads_auth_invalid`);
    }

    const { userId, workspaceId } = stateData;
    
    if (!userId || !workspaceId) {
      console.error('Missing userId or workspaceId in state');
      return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId || ''}/socials?error=threads_auth_invalid`);
    }

    // Exchange code for access token
    const tokenResponse = await exchangeCodeForToken(code);
    
    if (!tokenResponse.access_token) {
      console.error('Failed to get access token from Threads');
      return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=threads_auth_failed`);
    }

    // Get user profile from Threads
    const profileResponse = await getThreadsProfile(tokenResponse.access_token);
    
    if (!profileResponse.id) {
      console.error('Failed to get Threads profile');
      return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=threads_auth_failed`);
    }

    // Get app-scoped user ID for deletion callback matching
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
    await saveThreadsAccount(userId, workspaceId, profileResponse, tokenResponse, appScopedUserId);

    // Redirect based on onboarding flag
    const redirectPath = stateData.onboarding 
      ? `/onboarding?success=threads_connected`
      : `/workspace/${workspaceId}/socials?success=threads_connected`;
    return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}${redirectPath}`);

  } catch (error) {
    console.error('Threads OAuth callback error:', error);
    // Try to extract workspaceId from state for better error redirect
    let workspaceId = '';
    try {
      if (state) {
        const decoded = JSON.parse(Buffer.from(state, 'base64').toString());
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

/**
 * Exchange authorization code for access token
 */
async function exchangeCodeForToken(code: string): Promise<ThreadsTokenResponse> {
  const threadsClientId = process.env.THREADS_CLIENT_ID;
  const threadsClientSecret = process.env.THREADS_CLIENT_SECRET;
  const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/socials/threads/callback`;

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
    const errorText = await response.text();
    console.error('Token exchange failed:', errorText);
    throw new Error(`Token exchange failed: ${response.statusText}`);
  }

  const tokenData = await response.json();
  
  // Log what we received for debugging
  console.log('Threads token response:', {
    hasAccessToken: !!tokenData.access_token,
    expires_in: tokenData.expires_in,
    expires_in_seconds: tokenData.expires_in,
    expires_in_days: tokenData.expires_in ? (tokenData.expires_in / 86400).toFixed(2) : 'not provided',
    expires_in_hours: tokenData.expires_in ? (tokenData.expires_in / 3600).toFixed(2) : 'not provided',
    user_id: tokenData.user_id
  });
  
  return tokenData;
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
  workspaceId: string,
  profile: ThreadsProfile, 
  tokenResponse: ThreadsTokenResponse,
  appScopedUserId?: string | null
) {
  const db = getAdminDb();
  
  // Build account data, only including fields that have values
  const threadsAccount: ThreadsAccountDoc = {
    workspaceId: workspaceId,
    ownerId: userId,
    platform: 'threads',
    accountId: profile.id, // Threads user ID
    accountName: profile.name || profile.username,
    accountHandle: profile.username,
    accountType: 'personal',
    accessToken: tokenResponse.access_token,
    isActive: true,
    connectedAt: new Date(),
    lastSyncAt: new Date(),
    // Store app-scoped user ID for deletion callback matching
    // Meta sends this ID in deletion requests, not the Threads user ID
    appScopedUserId: appScopedUserId ? String(appScopedUserId) : undefined,
  };

  // Add optional fields only if they exist
  // Convert expiresAt to Firestore Timestamp (required for Firestore storage)
  if (tokenResponse.expires_in) {
    threadsAccount.expiresAt = admin.firestore.Timestamp.fromDate(new Date(Date.now() + tokenResponse.expires_in * 1000));
    const expiresInDays = (tokenResponse.expires_in / 86400).toFixed(2);
    console.log(`Threads token expires in ${tokenResponse.expires_in} seconds (${expiresInDays} days)`);
  } else {
    // Threads API doesn't always return expires_in, but tokens are typically long-lived (60 days)
    // Set a default expiration of 60 days to track expiration
    const defaultExpirationDays = 60;
    threadsAccount.expiresAt = admin.firestore.Timestamp.fromDate(new Date(Date.now() + defaultExpirationDays * 24 * 60 * 60 * 1000));
    console.warn(`Threads API did not return expires_in, using default expiration of ${defaultExpirationDays} days`);
  }

  if (profile.threads_profile_picture_url) {
    threadsAccount.profileImageUrl = profile.threads_profile_picture_url;
  }

  // Check if account already exists
  const existingQuery = await db.collection('social_accounts')
    .where('workspaceId', '==', workspaceId)
    .where('ownerId', '==', userId)
    .where('platform', '==', 'threads')
    .where('accountId', '==', profile.id)
    .limit(1)
    .get();

  if (existingQuery.empty) {
    // Check social account limit before creating new account
    const { checkSocialAccountLimit } = await import('@/lib/quota-helpers');
    await checkSocialAccountLimit(userId);
    
    await db.collection('social_accounts').add(threadsAccount);
  } else {
    const existingDoc = existingQuery.docs[0];
    await existingDoc.ref.update({
      ...threadsAccount,
      connectedAt: admin.firestore.Timestamp.fromDate(new Date()), // Update to current date on reconnection
    });
  }

  // Update workspace settings to mark Threads as connected
  await db.collection('workspaces').doc(workspaceId).update({
    'settings.socialMediaConnections.threads': true,
  });
}
