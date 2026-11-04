/**
 * The Slack connect: the start (`slack/connect`, Slack's consent for the
 * person's own user scopes) and Slack's redirect (`slack/callback`), which
 * trades the code for their user token, lists the channels they are in and
 * hands them to the picker. Gated to testers (`platforms/gated.ts`).
 */
const sessions: Record<string, Record<string, unknown>> = {}
const added: Array<Record<string, unknown>> = []
const updated: Array<[string, Record<string, unknown>]> = []
const accountDocs: Record<string, Record<string, unknown>> = {}
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'workspaces') {
        return { doc: () => ({ update: jest.fn(), get: async () => ({ exists: true, data: () => ({ ownerId: 'u1' }) }) }) }
      }
      if (name === 'oauth_sessions') {
        return {
          doc: (id: string) => ({
            set: async (d: Record<string, unknown>) => void (sessions[id] = d),
            get: async () => ({ exists: id in sessions, data: () => sessions[id] }),
            delete: async () => void delete sessions[id],
          }),
        }
      }
      const query = { where: () => query, limit: () => query, get: async () => ({ empty: true, docs: [] }) }
      return {
        ...query,
        doc: (id: string) => ({
          get: async () => ({ id, exists: id in accountDocs, data: () => accountDocs[id] }),
          update: async (d: Record<string, unknown>) => void updated.push([id, d]),
        }),
        add: async (doc: Record<string, unknown>) => {
          added.push(doc)
          return { id: 'new' }
        },
      }
    },
  }),
}))
const captureFailed = jest.fn()
const captureConnected = jest.fn()
const captureStarted = jest.fn()
jest.mock('@/lib/social-connect-analytics', () => ({
  captureSocialConnected: (...a: unknown[]) => captureConnected(...a),
  captureSocialConnectFailed: (...a: unknown[]) => captureFailed(...a),
  captureSocialConnectStarted: (...a: unknown[]) => captureStarted(...a),
  redirectWithConnectFailure: jest.fn(async (args: { redirectUrl: string; reason: string }) => {
    captureFailed(args)
    return Response.redirect(args.redirectUrl)
  }),
  reportSocialCallbackError: jest.fn(),
}))
jest.mock('@/lib/socials/connect-auth', () => ({
  resolveConnectPrincipal: async () => ({ ok: true, principal: { userId: 'u1', workspaceId: 'ws1', surface: 'web' } }),
  connectAuthFailureResponse: jest.fn(),
}))
jest.mock('@/lib/socials/connect-attempts', () => ({ markConnectAttemptsAtPicker: jest.fn() }))
jest.mock('@/lib/workspace-naming', () => ({ nameWorkspaceAfterAccount: jest.fn() }))
jest.mock('@/lib/quota-helpers', () => ({
  checkSocialAccountLimit: jest.fn(async () => undefined),
  isAccountPaymentRequired: () => false,
  isSocialAccountLimitReached: () => false,
}))
const gateReconnect = jest.fn(async () => null)
jest.mock('@/lib/socials/provision-over-allowance', () => ({
  AccountCheckoutNeeded: class extends Error {},
  provisionPaidAccount: jest.fn(),
  gateReconnect: (...a: unknown[]) => gateReconnect(...(a as [])),
}))
const allowed = new Set(['u1'])
jest.mock('@/lib/platforms/gated-server', () => ({
  canUsePlatformById: async (_platform: string, uid: string) => allowed.has(uid),
}))
jest.mock('@/lib/client-links/picker-auth', () => ({ pickerActorOrRespond: async () => 'u2' }))

import { NextRequest } from 'next/server'
import { GET as connect } from '@/app/api/socials/slack/connect/route'
import { GET as callback } from '@/app/api/socials/slack/callback/route'
import { GET as accounts } from '@/app/api/socials/slack/accounts/route'
import { POST as select } from '@/app/api/socials/slack/select/route'
import { signConnectState, verifyConnectState } from '@/lib/socials/oauth-state'

const fetchMock = jest.fn()
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
let channels: Array<Record<string, unknown>>

beforeEach(() => {
  for (const key of Object.keys(sessions)) delete sessions[key]
  for (const key of Object.keys(accountDocs)) delete accountDocs[key]
  added.length = 0
  updated.length = 0
  captureFailed.mockReset()
  captureConnected.mockReset()
  captureStarted.mockReset()
  gateReconnect.mockClear()
  process.env.APP_URL = 'https://antwork.io'
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  process.env.SLACK_CLIENT_ID = 'slack-client'
  process.env.SLACK_CLIENT_SECRET = 'slack-secret'
  process.env.SLACK_SIGNING_SECRET = 'slack-signing'
  channels = [
    { id: 'C2', name: 'random', is_private: false },
    { id: 'G1', name: 'launch', is_private: true },
    { id: 'C3', name: 'old', is_archived: true },
  ]
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (input: string | URL, init?: RequestInit) => {
    const url = String(input)
    if (url === 'https://slack.com/api/oauth.v2.access') {
      const form = new URLSearchParams(String(init?.body))
      if (form.get('code') !== 'good-code') return json({ ok: false, error: 'invalid_code' })
      expect(form.get('redirect_uri')).toBe('https://antwork.io/api/socials/slack/callback')
      expect(form.get('client_secret')).toBe('slack-secret')
      return json({ ok: true, team: { id: 'T1', name: 'Acme' }, authed_user: { id: 'U1', scope: 'chat:write', access_token: 'xoxp-1', token_type: 'user' } })
    }
    expect((init?.headers as Record<string, string>).authorization).toBe('Bearer xoxp-1')
    if (url === 'https://slack.com/api/auth.test') {
      return json({ ok: true, user_id: 'U1', team_id: 'T1', team: 'Acme', url: 'https://acme.slack.com/' })
    }
    if (url === 'https://slack.com/api/users.conversations') {
      // A read method: form-encoded, or Slack ignores the arguments.
      const form = new URLSearchParams(String(init?.body))
      expect(form.get('types')).toBe('public_channel,private_channel')
      return json({ ok: true, channels, response_metadata: { next_cursor: '' } })
    }
    throw new Error(`unexpected fetch ${url}`)
  })
  global.fetch = fetchMock as unknown as typeof fetch
})

const req = (path: string) => new NextRequest(`https://antwork.io${path}`)
const state = (extra: Record<string, unknown> = {}) => signConnectState({ userId: 'u1', workspaceId: 'ws1', ...extra })!
const callbackWith = (s: string, code = 'good-code') =>
  callback(req(`/api/socials/slack/callback?code=${code}&state=${encodeURIComponent(s)}`))

describe('GET /api/socials/slack/connect', () => {
  it("sends the browser to Slack for the person's own user scopes, never a bot scope", async () => {
    const res = await connect(req('/api/socials/slack/connect?workspaceId=ws1'))
    const location = new URL(res.headers.get('location')!)
    expect(location.origin + location.pathname).toBe('https://slack.com/oauth/v2/authorize')
    expect(location.searchParams.get('client_id')).toBe('slack-client')
    expect(location.searchParams.get('user_scope')).toBe('chat:write,files:write,files:read,channels:read,groups:read')
    expect(location.searchParams.has('scope')).toBe(false)
    expect(location.searchParams.get('redirect_uri')).toBe('https://antwork.io/api/socials/slack/callback')
    expect(verifyConnectState(location.searchParams.get('state'))).toMatchObject({ userId: 'u1', workspaceId: 'ws1' })
    expect(captureStarted).toHaveBeenCalledWith(expect.objectContaining({ platform: 'slack' }))
  })

  it('refuses a user who is not a tester, before Slack', async () => {
    allowed.delete('u1')
    try {
      const res = await connect(req('/api/socials/slack/connect?workspaceId=ws1'))
      expect(res.headers.get('location')).toBe('https://antwork.io/workspace/ws1/connections?error=platform_unavailable&platform=slack')
      expect(captureStarted).not.toHaveBeenCalled()
    } finally {
      allowed.add('u1')
    }
  })

  it('says so when the Slack app is not configured here', async () => {
    delete process.env.SLACK_CLIENT_SECRET
    const res = await connect(req('/api/socials/slack/connect?workspaceId=ws1'))
    expect(res.headers.get('location')).toBe('https://antwork.io/workspace/ws1/connections?error=slack_config_missing')
  })
})

describe('GET /api/socials/slack/callback', () => {
  it('records Cancel on Slack as a cancelled connect', async () => {
    const res = await callback(req(`/api/socials/slack/callback?error=access_denied&state=${encodeURIComponent(state())}`))
    expect(res.headers.get('location')).toContain('error=connect_cancelled')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refuses a state minted for someone not a tester, or forged, before the code is spent', async () => {
    expect((await callbackWith(state({ userId: 'u2' }))).headers.get('location')).toContain('error=platform_unavailable')
    await callbackWith('forged')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('lists the channels the person is in, by name, archived ones left out, and opens the picker', async () => {
    const res = await callbackWith(state())
    const location = new URL(res.headers.get('location')!)
    expect(location.pathname).toBe('/workspace/ws1/connections')
    expect(location.searchParams.get('select')).toBe('slack')
    const session = sessions[location.searchParams.get('sessionId')!]
    expect(session).toMatchObject({
      platform: 'slack',
      userId: 'u1',
      accessToken: 'xoxp-1',
      slackUserId: 'U1',
      slackTeamId: 'T1',
      slackTeamName: 'Acme',
      slackTeamUrl: 'https://acme.slack.com/',
    })
    expect(session.accounts).toEqual([
      { id: 'G1', name: '#launch', handle: 'Acme', type: 'page', profileImageUrl: null, isPrivate: true },
      { id: 'C2', name: '#random', handle: 'Acme', type: 'page', profileImageUrl: null, isPrivate: false },
    ])
    expect(added).toEqual([])
  })

  it('answers no_slack_channels_found for someone in no channel', async () => {
    channels = []
    expect((await callbackWith(state())).headers.get('location')).toContain('error=no_slack_channels_found')
  })

  it('answers slack_channels_fetch_failed when Slack refuses the code', async () => {
    expect((await callbackWith(state(), 'bad-code')).headers.get('location')).toContain('error=slack_channels_fetch_failed')
  })

  it('puts a reconnect straight onto its channel, as the person, without the picker', async () => {
    accountDocs.acc1 = { platform: 'slack', workspaceId: 'ws1', accountId: 'C2', ownerId: 'u1' }
    const res = await callbackWith(state({ reauthAccountId: 'acc1' }))
    expect(res.headers.get('location')).toBe('https://antwork.io/workspace/ws1/connections?success=slack_connected')
    expect(gateReconnect).toHaveBeenCalledWith(expect.objectContaining({ platform: 'slack', existingAccountId: 'acc1' }))
    expect(updated).toHaveLength(1)
    expect(updated[0][1]).toMatchObject({
      accountId: 'C2',
      accountName: '#random · Acme',
      accountHandle: '',
      accessToken: 'xoxp-1',
      slackChannelName: 'random',
      slackTeamUrl: 'https://acme.slack.com/',
      tokenHealthStatus: 'healthy',
      billingState: 'billable',
    })
    expect(captureConnected).toHaveBeenCalledWith(expect.objectContaining({ platform: 'slack', isReconnect: true }))
  })

  it('connects the only channel at once during onboarding', async () => {
    channels = [{ id: 'C2', name: 'random' }]
    const res = await callbackWith(state({ onboarding: true }))
    expect(res.headers.get('location')).toContain('success=slack_connected')
    expect(added).toHaveLength(1)
    expect(added[0]).toMatchObject({ platform: 'slack', accountId: 'C2', accountName: '#random · Acme', ownerId: 'u1', refreshToken: null })
  })
})

describe('the channel picker routes', () => {
  it('refuse a signed-in user who is not a tester', async () => {
    const list = await accounts(req('/api/socials/slack/accounts?sessionId=s1'))
    expect(list.status).toBe(403)
    expect(await list.json()).toMatchObject({ code: 'platform_unavailable' })
    const pick = await select(
      new NextRequest('https://antwork.io/api/socials/slack/select', {
        method: 'POST',
        body: JSON.stringify({ sessionId: 's1', selectedAccountIds: ['C2'] }),
      })
    )
    expect(pick.status).toBe(403)
    expect(added).toEqual([])
  })
})
