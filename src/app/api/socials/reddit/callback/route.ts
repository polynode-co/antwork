import { NextRequest, NextResponse } from 'next/server'
import { getAdminDb, admin } from '@/lib/firebase-admin'

const adminDb = getAdminDb()

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams
  const code = searchParams.get('code')
  const state = searchParams.get('state')
  const error = searchParams.get('error')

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
      ? `${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=reddit_auth_failed`
      : `${process.env.NEXT_PUBLIC_APP_URL}/home?error=reddit_auth_failed`;
    return NextResponse.redirect(redirectUrl);
  }

  if (!code || !state) {
    return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/home?error=missing_parameters`)
  }

  try {
    const stateData = JSON.parse(Buffer.from(state, 'base64').toString('utf-8')) as {
      workspaceId: string
      userId: string
      onboarding?: boolean
    }
    const { workspaceId, userId } = stateData

    const clientId = process.env.REDDIT_CLIENT_ID
    const clientSecret = process.env.REDDIT_CLIENT_SECRET
    const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/socials/reddit/callback`

    if (!clientId || !clientSecret) {
      throw new Error('Reddit client configuration missing')
    }

    // Exchange code for access token
    // Reddit uses Basic Auth with client_id:client_secret
    const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64')

    const tokenResp = await fetch('https://www.reddit.com/api/v1/access_token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': `Basic ${basicAuth}`,
        'User-Agent': `${process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'}/1.0 by ${clientId}`,
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
      }),
    })

    if (!tokenResp.ok) {
      const txt = await tokenResp.text()
      console.error('Reddit token exchange failed', txt)
      return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=token_exchange_failed`)
    }

    const tokenData = await tokenResp.json() as {
      access_token: string
      refresh_token?: string
      expires_in?: number
      scope?: string
      token_type: 'bearer'
    }

    // Get user info (to identify the connected account)
    const meResp = await fetch('https://oauth.reddit.com/api/v1/me', {
      headers: { 
        'Authorization': `Bearer ${tokenData.access_token}`,
        'User-Agent': `${process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'}/1.0 by ${clientId}`,
      },
    })
    if (!meResp.ok) {
      const t = await meResp.text()
      console.error('Reddit /api/v1/me failed', t)
      return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=profile_fetch_failed`)
    }
    const me = await meResp.json() as { 
      id: string
      name: string
      icon_img?: string
    }

    // Query existing account using Admin SDK
    const accountsRef = adminDb.collection('social_accounts')
    const existingQuery = await accountsRef
      .where('workspaceId', '==', workspaceId)
      .where('ownerId', '==', userId)
      .where('platform', '==', 'reddit')
      .where('accountId', '==', me.id)
      .limit(1)
      .get()

    // Reddit access tokens expire in 1 day (24 hours), but refresh tokens don't expire
    // Since we have auto-refresh, set expiresAt to a long time (1 year) for tracking
    // The actual access token will be refreshed automatically before it expires
    const expiresAt = tokenData.refresh_token
      ? admin.firestore.Timestamp.fromDate(new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)) // 1 year
      : (tokenData.expires_in 
          ? admin.firestore.Timestamp.fromDate(new Date(Date.now() + tokenData.expires_in * 1000))
          : null)

    console.log(`Reddit token info: access token expires in ${tokenData.expires_in || 86400} seconds (${((tokenData.expires_in || 86400) / 3600).toFixed(1)} hours). Refresh token valid indefinitely - auto-refresh enabled.`);

    const payload: Record<string, unknown> = {
      workspaceId: workspaceId,
      accountName: me.name,
      accountHandle: `u/${me.name}`,
      isActive: true,
      lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
      accessToken: tokenData.access_token,
    }
    if (tokenData.refresh_token) payload.refreshToken = tokenData.refresh_token
    if (expiresAt) payload.expiresAt = expiresAt
    // Add profile image URL if available
    if (me.icon_img) {
      payload.profileImageUrl = me.icon_img.replace(/&amp;/g, '&')
    }

    let accountId: string;
    if (!existingQuery.empty) {
      // Update existing account (reconnection - update connectedAt)
      accountId = existingQuery.docs[0].id;
      await accountsRef.doc(accountId).update({
        ...payload,
        connectedAt: admin.firestore.FieldValue.serverTimestamp(),
      })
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
      const newAccountRef = await accountsRef.add({
        workspaceId: workspaceId,
        ownerId: userId,
        platform: 'reddit',
        accountId: me.id,
        connectedAt: admin.firestore.FieldValue.serverTimestamp(),
        ...payload,
      });
      accountId = newAccountRef.id;
    }

    // Mark workspace as connected to reddit and auto-select the account
    await adminDb.collection('workspaces').doc(workspaceId).update({
      'settings.socialMediaConnections.reddit': true,
      'settings.selectedSocialAccounts.reddit': [accountId],
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    })

    // Redirect based on onboarding flag
    const redirectPath = stateData.onboarding 
      ? `/onboarding?success=reddit_connected`
      : `/workspace/${workspaceId}/socials?success=reddit_connected`;
    return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}${redirectPath}`)
  } catch (e) {
    console.error('Error in Reddit OAuth callback:', e)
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

