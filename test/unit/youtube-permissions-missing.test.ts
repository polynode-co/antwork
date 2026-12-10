/**
 * A YouTube connect whose token lacks the channel-read permission (a box left
 * unticked on Google's granular consent screen) lands on its own message,
 * which says to connect again and tick every YouTube permission, instead of
 * "Failed to fetch YouTube channel information".
 */
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => ({ collection: jest.fn() }) }))
jest.mock('@/lib/social-connect-analytics', () => ({
  captureSocialConnected: jest.fn(),
  captureSocialConnectFailed: jest.fn(),
  redirectWithConnectFailure: jest.fn(async (args: { redirectUrl: string }) => Response.redirect(args.redirectUrl)),
  reportSocialCallbackError: jest.fn(),
}))
jest.mock('@/lib/socials/connect-attempts', () => ({ markConnectAttemptsAtPicker: jest.fn() }))
jest.mock('@/lib/workspace-naming', () => ({ nameWorkspaceAfterAccount: jest.fn() }))
jest.mock('@/lib/workspace-access', () => ({ workspaceBillingOwner: async () => 'u1' }))
jest.mock('@/lib/storage-admin', () => ({ storeSocialProfileImage: jest.fn() }))
jest.mock('@/lib/quota-helpers', () => ({ checkSocialAccountLimit: jest.fn() }))
jest.mock('@/lib/socials/provision-over-allowance', () => ({ reconnectRequiresPayment: jest.fn() }))

import { readFileSync } from 'fs'
import { join } from 'path'
import { NextRequest } from 'next/server'
import en from '@/messages/en.json'
import es from '@/messages/es.json'
import { GET as callback } from '@/app/api/socials/youtube/callback/route'
import { signConnectState } from '@/lib/socials/oauth-state'
import { youtubePermissionsMissing } from '@/lib/socials/youtube-permissions-missing'

const UPLOAD = 'https://www.googleapis.com/auth/youtube.upload'
const READONLY = 'https://www.googleapis.com/auth/youtube.readonly'
const SCOPE_403 = JSON.stringify({
  error: {
    code: 403,
    message: 'Request had insufficient authentication scopes.',
    errors: [{ reason: 'insufficientPermissions' }],
    details: [{ reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' }],
  },
})

let tokenScope: string | undefined
let channels: { status: number; body: string }

beforeEach(() => {
  process.env.APP_URL = 'https://antwork.io'
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  process.env.YOUTUBE_CLIENT_ID = 'yt-client'
  process.env.YOUTUBE_CLIENT_SECRET = 'yt-secret'
  global.fetch = jest.fn(async (input: string | URL) => {
    const url = String(input)
    if (url === 'https://oauth2.googleapis.com/token') {
      return new Response(JSON.stringify({ access_token: 'at', refresh_token: 'rt', expires_in: 3599, scope: tokenScope }))
    }
    if (url.startsWith('https://www.googleapis.com/youtube/v3/channels')) {
      return new Response(channels.body, { status: channels.status })
    }
    throw new Error(`unexpected fetch ${url}`)
  }) as unknown as typeof fetch
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

const run = async () => {
  const state = signConnectState({ userId: 'u1', workspaceId: 'ws1' })!
  const res = await callback(
    new NextRequest(`https://antwork.io/api/socials/youtube/callback?code=c&state=${encodeURIComponent(state)}`)
  )
  return new URL(res.headers.get('location')!)
}

describe('youtube callback, a YouTube permission left unticked', () => {
  it('lands on youtube_permissions_missing when the token lacks the YouTube read scope', async () => {
    tokenScope = UPLOAD
    channels = { status: 403, body: SCOPE_403 }
    const to = await run()
    expect(to.pathname).toBe('/workspace/ws1/connections')
    expect(to.searchParams.get('error')).toBe('youtube_permissions_missing')
    expect(to.searchParams.get('platform')).toBe('youtube')
  })

  it('reads the 403 reason when Google sends no scope', async () => {
    tokenScope = undefined
    channels = { status: 403, body: SCOPE_403 }
    expect((await run()).searchParams.get('error')).toBe('youtube_permissions_missing')
  })

  it('keeps channel_fetch_failed for any other failure', async () => {
    tokenScope = `${UPLOAD} ${READONLY}`
    channels = { status: 500, body: '{"error":{"code":500}}' }
    expect((await run()).searchParams.get('error')).toBe('channel_fetch_failed')
  })

  it('tells the cases apart', () => {
    expect(youtubePermissionsMissing({ grantedScope: UPLOAD, status: 403, body: '{}' })).toBe(true)
    expect(youtubePermissionsMissing({ grantedScope: `${UPLOAD} ${READONLY}`, status: 403, body: '{"error":{"errors":[{"reason":"forbidden"}]}}' })).toBe(false)
    expect(youtubePermissionsMissing({ grantedScope: UPLOAD, status: 500, body: SCOPE_403 })).toBe(false)
  })

  it('says to connect again and tick every permission, in en and es', () => {
    expect(en.socials.toasts.errors.youtubePermissionsMissing).toMatch(/tick every YouTube box/)
    expect(es.socials.toasts.errors.youtubePermissionsMissing).toMatch(/marca todas las casillas de YouTube/)
    const tab = readFileSync(join(process.cwd(), 'src/components/workspace/socials-tab.tsx'), 'utf8')
    expect(tab).toMatch(/case 'youtube_permissions_missing':\s*toast\.error\(tErrorToasts\('youtubePermissionsMissing'\)/)
  })
})
