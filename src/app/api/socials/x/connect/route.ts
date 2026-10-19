import { NextRequest, NextResponse } from 'next/server'
import { getAdminDb } from '@/lib/firebase-admin'
import { connectAuthFailureResponse, resolveConnectPrincipal } from '@/lib/socials/connect-auth'
import { signConnectState } from '@/lib/socials/oauth-state'
import { captureSocialConnectStarted } from '@/lib/social-connect-analytics'
import { connectOriginFor, markConnectOrigin } from '@/lib/socials/connect-origin'

function base64UrlEncode(buffer: ArrayBuffer): string {
  const bytes = Buffer.from(buffer)
  return bytes.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function generateCodeChallenge(verifier: string): Promise<string> {
  const data = new TextEncoder().encode(verifier)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return base64UrlEncode(digest)
}

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams
  const auth = await resolveConnectPrincipal(searchParams);
  if (!auth.ok) {
    return connectAuthFailureResponse(auth, request.nextUrl);
  }
  const { userId, workspaceId, surface } = auth.principal;
  const onboarding = searchParams.get('onboarding') === 'true'
  const reauthenticate = searchParams.get('reauthenticate') === 'true'
  const reauthAccountId = reauthenticate ? searchParams.get('accountId') || null : null


  // Check account limit during onboarding (5 accounts max)
  if (onboarding) {
    try {
      const adminDb = getAdminDb()
      const activeAccountsSnapshot = await adminDb
        .collection('social_accounts')
        .where('workspaceId', '==', workspaceId)
        .where('ownerId', '==', userId)
        .where('isActive', '==', true)
        .get()

      if (activeAccountsSnapshot.size >= 5) {
        const redirectUrl = `${process.env.APP_URL}/home?error=account_limit_reached`
        return NextResponse.redirect(redirectUrl)
      }
    } catch (error) {
      // error-reporting: log-only — an advisory pre-check that fails open; the
      // limit is enforced again at the point of connection
      console.error('Error checking account limit:', error)
      // Continue with OAuth flow if check fails (fail open)
    }
  }

  const clientId = process.env.X_CLIENT_ID
  const redirectUri = `${process.env.APP_URL}/api/socials/x/callback`

  if (!clientId || !redirectUri) {
    return NextResponse.json({ error: 'X client configuration missing' }, { status: 500 })
  }

  // PKCE
  const codeVerifier = base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)).buffer)
  const codeChallenge = await generateCodeChallenge(codeVerifier)

  // Pack state with workspaceId, userId, onboarding flag, and code_verifier
  const state = signConnectState({
    workspaceId,
    userId,
    v: codeVerifier,
    onboarding,
    reauthAccountId,
  })
  if (!state) {
    return NextResponse.json({ error: 'Server not configured' }, { status: 500 })
  }

  const scope = [
    'tweet.read',
    'tweet.write',
    'users.read',
    'offline.access',
    'media.write',  // Required for X API v2 media upload
  ].join(' ')

  // Force user to enter email/login instead of auto-selecting logged-in account
  // X/Twitter OAuth doesn't have a standard force_login parameter, but we can try force_login=true
  // If that doesn't work, the user will need to manually log out first
  const authUrl = `https://x.com/i/oauth2/authorize?response_type=code&client_id=${encodeURIComponent(
    clientId
  )}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${encodeURIComponent(scope)}&state=${encodeURIComponent(
    state
  )}&code_challenge=${encodeURIComponent(codeChallenge)}&code_challenge_method=S256&force_login=true`

  // Intent, recorded before we hand off to x. Without this the
  // consent-screen drop-off is invisible: a user who never clicked and a
  // user who clicked and bailed both produce no event at all.
  await captureSocialConnectStarted({
    userId,
    workspaceId,
    platform: 'x',
    isReconnect: reauthenticate,
    surface,
  })

  return markConnectOrigin(NextResponse.redirect(authUrl), connectOriginFor(surface, searchParams))
}

