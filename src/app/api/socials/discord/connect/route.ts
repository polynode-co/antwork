import { NextRequest, NextResponse } from 'next/server'

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams
  const workspaceId = searchParams.get('workspaceId')
  const userId = searchParams.get('userId')
  const onboarding = searchParams.get('onboarding') === 'true'

  if (!workspaceId || !userId) {
    return NextResponse.json({ error: 'Missing workspaceId or userId' }, { status: 400 })
  }

  const clientId = process.env.DISCORD_CLIENT_ID
  const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/socials/discord/callback`

  if (!clientId || !redirectUri) {
    return NextResponse.json({ error: 'Discord client configuration missing' }, { status: 500 })
  }

  // Discord OAuth2 uses state parameter for CSRF protection
  // Pack state with workspaceId, userId, and onboarding flag
  const state = Buffer.from(JSON.stringify({ 
    workspaceId, 
    userId, 
    onboarding
  })).toString('base64url')

  // Discord OAuth2 scopes:
  // identify - Get user info
  // guilds - List servers the user is in
  // webhook.incoming - Create/manage webhooks (for posting)
  const scope = [
    'identify',
    'guilds',
    'webhook.incoming',
  ].join(' ')

  // Discord OAuth2 authorization URL
  const authUrl = `https://discord.com/api/oauth2/authorize?client_id=${encodeURIComponent(
    clientId
  )}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${encodeURIComponent(
    scope
  )}&state=${encodeURIComponent(state)}`

  return NextResponse.redirect(authUrl)
}

