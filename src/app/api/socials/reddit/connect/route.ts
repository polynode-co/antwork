import { NextRequest, NextResponse } from 'next/server'
import { getAdminDb } from '@/lib/firebase-admin'

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams
  const workspaceId = searchParams.get('workspaceId')
  const userId = searchParams.get('userId')
  const onboarding = searchParams.get('onboarding') === 'true'

  if (!workspaceId || !userId) {
    return NextResponse.json({ error: 'Missing workspaceId or userId' }, { status: 400 })
  }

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
        const redirectUrl = `${process.env.NEXT_PUBLIC_APP_URL}/onboarding?error=account_limit_reached`
        return NextResponse.redirect(redirectUrl)
      }
    } catch (error) {
      console.error('Error checking account limit:', error)
      // Continue with OAuth flow if check fails (fail open)
    }
  }

  const clientId = process.env.REDDIT_CLIENT_ID
  const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/socials/reddit/callback`

  if (!clientId || !redirectUri) {
    return NextResponse.json({ error: 'Reddit client configuration missing' }, { status: 500 })
  }

  // Reddit OAuth2 uses state parameter for CSRF protection
  // Pack state with workspaceId, userId, and onboarding flag
  const state = Buffer.from(JSON.stringify({ 
    workspaceId, 
    userId, 
    onboarding
  })).toString('base64url')

  // Reddit OAuth2 scopes: submit for posting, identity for user info, read for reading posts
  const scope = [
    'submit',    // Submit posts and comments
    'identity',  // Know your identity
    'read',      // Read content
  ].join(' ')

  // Reddit uses "dummy" for duration (permanent) and "code" for response_type
  const authUrl = `https://www.reddit.com/api/v1/authorize?client_id=${encodeURIComponent(
    clientId
  )}&response_type=code&state=${encodeURIComponent(
    state
  )}&redirect_uri=${encodeURIComponent(redirectUri)}&duration=permanent&scope=${encodeURIComponent(scope)}`

  return NextResponse.redirect(authUrl)
}

