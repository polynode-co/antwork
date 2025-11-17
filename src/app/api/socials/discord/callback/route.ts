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
      ? `${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=discord_auth_failed`
      : `${process.env.NEXT_PUBLIC_APP_URL}/home?error=discord_auth_failed`;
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

    const clientId = process.env.DISCORD_CLIENT_ID
    const clientSecret = process.env.DISCORD_CLIENT_SECRET
    const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/socials/discord/callback`

    if (!clientId || !clientSecret) {
      throw new Error('Discord client configuration missing')
    }

    // Exchange code for access token
    // Discord uses application/x-www-form-urlencoded with client credentials
    const tokenResp = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
      }),
    })

    if (!tokenResp.ok) {
      const txt = await tokenResp.text()
      console.error('Discord token exchange failed', txt)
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
    const meResp = await fetch('https://discord.com/api/v10/users/@me', {
      headers: { 
        'Authorization': `Bearer ${tokenData.access_token}`,
      },
    })
    if (!meResp.ok) {
      const t = await meResp.text()
      console.error('Discord /users/@me failed', t)
      return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=profile_fetch_failed`)
    }
    const me = await meResp.json() as { 
      id: string
      username: string
      discriminator: string
      avatar: string | null
      global_name: string | null
    }

    // Query existing account using Admin SDK
    const accountsRef = adminDb.collection('social_accounts')
    const existingQuery = await accountsRef
      .where('workspaceId', '==', workspaceId)
      .where('ownerId', '==', userId)
      .where('platform', '==', 'discord')
      .where('accountId', '==', me.id)
      .limit(1)
      .get()

    // Discord tokens don't expire by default, but set a long expiration (1 year) if expires_in is provided
    // If no expiration is provided, assume permanent token
    const expiresAt = tokenData.expires_in 
      ? admin.firestore.Timestamp.fromDate(new Date(Date.now() + tokenData.expires_in * 1000))
      : admin.firestore.Timestamp.fromDate(new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)) // Default to 1 year if not specified

    // Discord username format: username#discriminator (if discriminator is not 0) or username (if discriminator is 0)
    const displayName = me.global_name || me.username
    const accountHandle = me.discriminator && me.discriminator !== '0' 
      ? `${me.username}#${me.discriminator}`
      : `@${me.username}`

    const payload: Record<string, unknown> = {
      workspaceId: workspaceId,
      accountName: displayName,
      accountHandle: accountHandle,
      isActive: true,
      lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
      accessToken: tokenData.access_token,
      expiresAt: expiresAt,
    }
    // Always store refresh token if provided (Discord provides refresh tokens for OAuth2)
    if (tokenData.refresh_token) {
      payload.refreshToken = tokenData.refresh_token
    }
    // Add profile image URL if available
    // Discord avatar format: https://cdn.discordapp.com/avatars/{user_id}/{avatar_hash}.png
    if (me.avatar) {
      const avatarExt = me.avatar.startsWith('a_') ? 'gif' : 'png'
      payload.profileImageUrl = `https://cdn.discordapp.com/avatars/${me.id}/${me.avatar}.${avatarExt}`
    } else {
      // Default Discord avatar (user has no avatar)
      const defaultAvatarId = parseInt(me.discriminator) % 5
      payload.profileImageUrl = `https://cdn.discordapp.com/embed/avatars/${defaultAvatarId}.png`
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
        platform: 'discord',
        accountId: me.id,
        connectedAt: admin.firestore.FieldValue.serverTimestamp(),
        ...payload,
      });
      accountId = newAccountRef.id;
    }

    // Mark workspace as connected to discord and auto-select the account
    await adminDb.collection('workspaces').doc(workspaceId).update({
      'settings.socialMediaConnections.discord': true,
      'settings.selectedSocialAccounts.discord': [accountId],
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    })

    // Redirect based on onboarding flag
    const redirectPath = stateData.onboarding 
      ? `/onboarding?success=discord_connected`
      : `/workspace/${workspaceId}/socials?success=discord_connected`;
    return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}${redirectPath}`)
  } catch (e) {
    console.error('Error in Discord OAuth callback:', e)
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

