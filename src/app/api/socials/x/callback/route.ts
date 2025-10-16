import { NextRequest, NextResponse } from 'next/server'
import { getAdminDb, admin } from '@/lib/firebase-admin'

const adminDb = getAdminDb()

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams
  const code = searchParams.get('code')
  const state = searchParams.get('state')
  const error = searchParams.get('error')

  if (error) {
    // Try to decode state to get projectId for redirect
    let projectId = '';
    try {
      if (state) {
        const decoded = JSON.parse(Buffer.from(state, 'base64').toString('utf-8'));
        projectId = decoded.projectId || '';
      }
    } catch (e) {
      console.error('Failed to decode state:', e);
    }
    return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/home?error=x_auth_failed&message=${error}${projectId ? `&projectId=${projectId}` : ''}`)
  }

  if (!code || !state) {
    return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/home?error=missing_parameters`)
  }

  try {
    const decoded = JSON.parse(Buffer.from(state, 'base64').toString('utf-8')) as {
      projectId: string
      userId: string
      v: string
      teamId?: string
      campaignId?: string
    }
    const { projectId, userId, v: codeVerifier, teamId, campaignId } = decoded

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
      return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/home?error=token_exchange_failed&projectId=${projectId}`)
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
      return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/home?error=profile_fetch_failed&projectId=${projectId}`)
    }
    const me = await meResp.json() as { data: { id: string; name: string; username: string } }

    // Query existing account using Admin SDK
    const accountsRef = adminDb.collection('social_accounts')
    const existingQuery = await accountsRef
      .where('projectId', '==', projectId)
      .where('ownerId', '==', userId)
      .where('platform', '==', 'x')
      .where('accountId', '==', me.data.id)
      .limit(1)
      .get()

    const expiresAt = tokenData.expires_in 
      ? admin.firestore.Timestamp.fromDate(new Date(Date.now() + tokenData.expires_in * 1000))
      : null

    const payload: Record<string, unknown> = {
      projectId: projectId,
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
      // Create new account
      const newAccountRef = await accountsRef.add({
        projectId: projectId,
        ownerId: userId,
        platform: 'x',
        accountId: me.data.id,
        connectedAt: admin.firestore.FieldValue.serverTimestamp(),
        ...payload,
      });
      accountId = newAccountRef.id;
    }

    // Mark project as connected to x and auto-select the account
    // X has a one-account-per-user policy, so we auto-select it
    await adminDb.collection('projects').doc(projectId).update({
      'settings.socialMediaConnections.x': true,
      'settings.selectedSocialAccounts.x': [accountId],
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    })

    // Redirect to the appropriate hierarchical URL with social dialog trigger
    if (teamId && projectId && campaignId) {
      return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/home/team/${teamId}/project/${projectId}/campaign/${campaignId}?openSocials=true`)
    } else if (teamId && projectId) {
      return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/home/team/${teamId}/project/${projectId}?openSocials=true`)
    } else if (projectId && campaignId) {
      return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/home/project/${projectId}/campaign/${campaignId}?openSocials=true`)
    } else {
      return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/home?openSocials=true&projectId=${projectId}`)
    }
  } catch (e) {
    console.error('Error in X OAuth callback:', e)
    // Try to get projectId from state if available
    let projectId = '';
    try {
      if (state) {
        const decoded = JSON.parse(Buffer.from(state, 'base64').toString('utf-8'));
        projectId = decoded.projectId || '';
      }
    } catch (err) {
      console.error('Failed to decode state in error handler:', err);
    }
    return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/home?error=connection_failed${projectId ? `&projectId=${projectId}` : ''}`)
  }
}


