import { NextRequest, NextResponse } from 'next/server'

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
  const projectId = searchParams.get('projectId')
  const userId = searchParams.get('userId')
  const teamId = searchParams.get('teamId')
  const campaignId = searchParams.get('campaignId')

  if (!projectId || !userId) {
    return NextResponse.json({ error: 'Missing projectId or userId' }, { status: 400 })
  }

  const clientId = process.env.X_CLIENT_ID
  const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/socials/x/callback`

  if (!clientId || !redirectUri) {
    return NextResponse.json({ error: 'X client configuration missing' }, { status: 500 })
  }

  // PKCE
  const codeVerifier = base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)).buffer)
  const codeChallenge = await generateCodeChallenge(codeVerifier)

  // Pack state with projectId, userId, code_verifier, teamId, and campaignId
  const state = Buffer.from(JSON.stringify({ 
    projectId, 
    userId, 
    v: codeVerifier,
    teamId: teamId || null,
    campaignId: campaignId || null
  })).toString('base64url')

  const scope = [
    'tweet.read',
    'tweet.write',
    'users.read',
    'offline.access',
  ].join(' ')

  const authUrl = `https://x.com/i/oauth2/authorize?response_type=code&client_id=${encodeURIComponent(
    clientId
  )}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${encodeURIComponent(scope)}&state=${encodeURIComponent(
    state
  )}&code_challenge=${encodeURIComponent(codeChallenge)}&code_challenge_method=S256`

  return NextResponse.redirect(authUrl)
}


