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
      ? `${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=x_auth_failed`
      : `${process.env.NEXT_PUBLIC_APP_URL}/home?error=x_auth_failed`;
    return NextResponse.redirect(redirectUrl);
  }

  if (!code || !state) {
    return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/home?error=missing_parameters`)
  }

  try {
    const stateData = JSON.parse(Buffer.from(state, 'base64').toString('utf-8')) as {
      workspaceId: string
      userId: string
      v: string
      onboarding?: boolean
    }
    const { workspaceId, userId, v: codeVerifier } = stateData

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
        redirect_uri: `${process.env.NEXT_PUBLIC_APP_URL}/api/socials/x/callback`,
        code_verifier: codeVerifier,
      }),
    })

    if (!tokenResp.ok) {
      const txt = await tokenResp.text()
      console.error('X token exchange failed', txt)
      return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/workspace/${stateData.workspaceId}/socials?error=token_exchange_failed`)
    }

    const tokenData = await tokenResp.json() as {
      access_token: string
      refresh_token?: string
      expires_in?: number
      scope?: string
      token_type: 'bearer'
    }

    // Get user info (to identify the connected account)
    const meResp = await fetch('https://api.x.com/2/users/me', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    })
    if (!meResp.ok) {
      const t = await meResp.text()
      console.error('X users/me failed', t)
      return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=profile_fetch_failed`)
    }
    const me = await meResp.json() as { data: { id: string; name: string; username: string } }

    // Query existing account using Admin SDK
    const accountsRef = adminDb.collection('social_accounts')
    const existingQuery = await accountsRef
      .where('workspaceId', '==', workspaceId)
      .where('ownerId', '==', userId)
      .where('platform', '==', 'x')
      .where('accountId', '==', me.data.id)
      .limit(1)
      .get()

    const expiresAt = tokenData.expires_in 
      ? admin.firestore.Timestamp.fromDate(new Date(Date.now() + tokenData.expires_in * 1000))
      : null

    const payload: Record<string, unknown> = {
      workspaceId: workspaceId,
      accountName: me.data.name,
      accountHandle: `@${me.data.username}`,
      isActive: true,
      lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
      accessToken: tokenData.access_token,
    }
    if (tokenData.refresh_token) payload.refreshToken = tokenData.refresh_token
    if (expiresAt) payload.expiresAt = expiresAt

    let accountId: string;
    if (!existingQuery.empty) {
      // Update existing account
      accountId = existingQuery.docs[0].id;
      await accountsRef.doc(accountId).update(payload)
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
        platform: 'x',
        accountId: me.data.id,
        connectedAt: admin.firestore.FieldValue.serverTimestamp(),
        ...payload,
      });
      accountId = newAccountRef.id;
    }

    // Mark workspace as connected to x and auto-select the account
    // X has a one-account-per-user policy, so we auto-select it
    await adminDb.collection('workspaces').doc(workspaceId).update({
      'settings.socialMediaConnections.x': true,
      'settings.selectedSocialAccounts.x': [accountId],
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    })

    // Redirect based on onboarding flag
    const redirectPath = stateData.onboarding 
      ? `/onboarding?success=x_connected`
      : `/workspace/${workspaceId}/socials?success=x_connected`;
    return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}${redirectPath}`)
  } catch (e) {
    console.error('Error in X OAuth callback:', e)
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


