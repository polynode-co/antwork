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
      ? `${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=youtube_auth_failed`
      : `${process.env.NEXT_PUBLIC_APP_URL}/home?error=youtube_auth_failed`;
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

    const clientId = process.env.YOUTUBE_CLIENT_ID;
    const clientSecret = process.env.YOUTUBE_CLIENT_SECRET;
    const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/socials/youtube/callback`;

    if (!clientId || !clientSecret) {
      return NextResponse.redirect(
        `${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=youtube_config_missing`
      );
    }

    // Exchange authorization code for access token
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
      }),
    });

    if (!tokenResponse.ok) {
      const errorData = await tokenResponse.text();
      console.error('YouTube token exchange failed:', errorData);
      return NextResponse.redirect(
        `${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=token_exchange_failed`
      );
    }

    const tokenData = await tokenResponse.json();
    const { access_token, refresh_token, expires_in } = tokenData;

    // Get YouTube channel information
    const channelResponse = await fetch(
      'https://www.googleapis.com/youtube/v3/channels?part=snippet,contentDetails&mine=true',
      {
        headers: {
          Authorization: `Bearer ${access_token}`,
        },
      }
    );

    if (!channelResponse.ok) {
      const errorText = await channelResponse.text();
      console.error('Failed to fetch YouTube channel:', errorText);
      return NextResponse.redirect(
        `${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=channel_fetch_failed`
      );
    }

    const channelData = await channelResponse.json();
    
    if (!channelData.items || channelData.items.length === 0) {
      return NextResponse.redirect(
        `${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=no_channel_found`
      );
    }

    // YouTube access tokens expire in 1 hour, but refresh tokens don't expire
    // Since we have auto-refresh, set expiresAt to a long time (1 year) for tracking
    // The actual access token will be refreshed automatically before it expires
    const expiresAt = refresh_token
      ? admin.firestore.Timestamp.fromDate(new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)) // 1 year
      : (expires_in 
          ? admin.firestore.Timestamp.fromDate(new Date(Date.now() + expires_in * 1000))
          : null);

    console.log(`YouTube token info: access token expires in ${expires_in || 3600} seconds (${((expires_in || 3600) / 3600).toFixed(1)} hours). Refresh token valid indefinitely - auto-refresh enabled.`);

    // Prepare channels array for selection page
    const accounts = channelData.items.map((channel: { id: string; snippet: { title: string; thumbnails?: { high?: { url?: string }; default?: { url?: string } } } }) => ({
      id: channel.id,
      name: channel.snippet.title,
      handle: channel.id,
      type: 'personal',
      profileImageUrl: channel.snippet.thumbnails?.high?.url || channel.snippet.thumbnails?.default?.url || null,
    }));

    // Generate a unique session ID for storing temporary OAuth data
    const sessionId = `youtube_${Date.now()}_${Math.random().toString(36).substring(2, 15)}`;

    // Store OAuth data temporarily in Firestore (expires in 10 minutes)
    const sessionData = {
      platform: 'youtube',
      userId,
      workspaceId,
      accessToken: access_token,
      refreshToken: refresh_token || null,
      expiresAt,
      expiresIn: expires_in,
      accounts,
      onboarding: onboarding || false,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      expiresAtTimestamp: admin.firestore.Timestamp.fromDate(new Date(Date.now() + 10 * 60 * 1000)), // 10 minutes
    };

    await adminDb.collection('oauth_sessions').doc(sessionId).set(sessionData);

    // Redirect to account selection page (onboarding or workspace)
    const isOnboarding = onboarding || false;
    const redirectPath = isOnboarding
      ? `/onboarding/socials/youtube/select?sessionId=${sessionId}`
      : `/workspace/${workspaceId}/socials/youtube/select?sessionId=${sessionId}`;
    return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}${redirectPath}`);
  } catch (error) {
    console.error('Error in YouTube OAuth callback:', error);
    let workspaceId = '';
    try {
      if (state) {
        const decoded = JSON.parse(Buffer.from(state, 'base64url').toString('utf-8'));
        workspaceId = decoded.workspaceId || '';
      }
    } catch (err) {
      console.error('Failed to decode state in error handler:', err);
    }
    // Try to get onboarding flag from state for better error redirect
    let isOnboarding = false;
    try {
      if (state) {
        const decoded = JSON.parse(Buffer.from(state, 'base64url').toString('utf-8'));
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





