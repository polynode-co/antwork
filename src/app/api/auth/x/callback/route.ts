import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/firebase'
import { collection, addDoc, query, where, getDocs, updateDoc, doc } from 'firebase/firestore'

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams
  const code = searchParams.get('code')
  const state = searchParams.get('state')
  const error = searchParams.get('error')

  if (error) {
    return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/home?error=x_auth_failed&message=${error}`)
  }

  if (!code || !state) {
    return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/home?error=missing_parameters`)
  }

  try {
    const decoded = JSON.parse(Buffer.from(state, 'base64').toString('utf-8')) as {
      projectId: string
      userId: string
      v: string
    }
    const { projectId, userId, v: codeVerifier } = decoded

    const tokenResp = await fetch('https://api.twitter.com/2/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: process.env.X_CLIENT_ID || '',
        redirect_uri: `${process.env.NEXT_PUBLIC_APP_URL}/api/auth/x/callback`,
        code,
        code_verifier: codeVerifier,
      }),
    })

    if (!tokenResp.ok) {
      const txt = await tokenResp.text()
      console.error('X token exchange failed', txt)
      return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/home?error=token_exchange_failed`)
    }

    const tokenData = await tokenResp.json() as {
      access_token: string
      refresh_token?: string
      expires_in?: number
      scope?: string
      token_type: 'bearer'
    }

    // Get user info (to identify the connected account)
    const meResp = await fetch('https://api.twitter.com/2/users/me', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    })
    if (!meResp.ok) {
      const t = await meResp.text()
      console.error('X users/me failed', t)
      return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/home?error=profile_fetch_failed`)
    }
    const me = await meResp.json() as { data: { id: string; name: string; username: string } }

    const accountsRef = collection(db, 'social_accounts')
    const q = query(
      accountsRef,
      where('ownerId', '==', userId),
      where('platform', '==', 'twitter'),
      where('accountId', '==', me.data.id)
    )
    const existing = await getDocs(q)

    const expiresAt = tokenData.expires_in ? new Date(Date.now() + tokenData.expires_in * 1000) : undefined
    const payload: Record<string, unknown> = {
      accountName: me.data.name,
      accountHandle: `@${me.data.username}`,
      isActive: true,
      lastSyncAt: new Date(),
      accessToken: tokenData.access_token,
    }
    if (tokenData.refresh_token) payload.refreshToken = tokenData.refresh_token
    if (expiresAt) payload.expiresAt = expiresAt

    if (!existing.empty) {
      await updateDoc(doc(db, 'social_accounts', existing.docs[0].id), payload)
    } else {
      await addDoc(accountsRef, {
        ownerId: userId,
        platform: 'twitter',
        accountId: me.data.id,
        connectedAt: new Date(),
        ...payload,
      })
    }

    // Mark project as connected to twitter
    await updateDoc(doc(db, 'projects', projectId), {
      'settings.socialMediaConnections.twitter': true,
      updatedAt: new Date(),
    })

    return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/home?success=x_connected`)
  } catch (e) {
    console.error('Error in X OAuth callback:', e)
    return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL}/home?error=connection_failed`)
  }
}


