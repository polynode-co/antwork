/**
 * #3330: Google returns only the channel picked on its own chooser, so a
 * YouTube connect of one channel that fits the plan is written in the callback
 * and lands on Connections with "<channel> connected". The picker stays for a
 * connect past the allowance, where it explains the price or the limit.
 */
type Doc = Record<string, unknown>
const accounts: Record<string, Doc> = {}
const sessions: Record<string, Doc> = {}
let nextId = 1

function query(filters: Array<[string, unknown]> = []) {
  const q = {
    where: (field: string, _op: string, value: unknown) => query([...filters, [field, value]]),
    limit: () => q,
    get: async () => {
      const docs = Object.entries(accounts)
        .filter(([, d]) => filters.every(([f, v]) => d[f] === v))
        .map(([id, d]) => ({ id, data: () => d, ref: { update: async (u: Doc) => void Object.assign(d, u) } }))
      return { empty: docs.length === 0, docs }
    },
  }
  return q
}

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'workspaces') return { doc: () => ({ update: jest.fn() }) }
      if (name === 'oauth_sessions') {
        return {
          doc: (id: string) => ({
            set: async (d: Doc) => void (sessions[id] = d),
            get: async () => ({ exists: id in sessions, data: () => sessions[id] }),
            delete: async () => void delete sessions[id],
          }),
        }
      }
      return {
        ...query(),
        doc: (id: string) => ({
          get: async () => ({ id, exists: id in accounts, data: () => accounts[id] }),
          update: async (u: Doc) => void Object.assign(accounts[id], u),
        }),
        add: async (d: Doc) => {
          const id = `doc${nextId++}`
          accounts[id] = d
          return { id }
        },
      }
    },
  }),
}))

const captureConnected = jest.fn()
jest.mock('@/lib/social-connect-analytics', () => ({
  captureSocialConnected: (...a: unknown[]) => captureConnected(...a),
  captureSocialConnectFailed: jest.fn(),
  redirectWithConnectFailure: jest.fn(async (args: { redirectUrl: string }) => Response.redirect(args.redirectUrl)),
  reportSocialCallbackError: jest.fn(),
}))
const markAtPicker = jest.fn()
jest.mock('@/lib/socials/connect-attempts', () => ({ markConnectAttemptsAtPicker: (...a: unknown[]) => markAtPicker(...a) }))
jest.mock('@/lib/workspace-naming', () => ({ nameWorkspaceAfterAccount: jest.fn() }))
jest.mock('@/lib/workspace-access', () => ({ workspaceBillingOwner: async () => 'u1' }))
jest.mock('@/lib/storage-admin', () => ({ storeSocialProfileImage: async () => 'https://img/stored.jpg' }))

const limitCheck = jest.fn()
jest.mock('@/lib/quota-helpers', () => ({
  checkSocialAccountLimit: (...a: unknown[]) => limitCheck(...a),
}))
const reconnectPayable = jest.fn()
jest.mock('@/lib/socials/provision-over-allowance', () => ({
  reconnectRequiresPayment: (...a: unknown[]) => reconnectPayable(...a),
}))

import { readFileSync } from 'fs'
import { join } from 'path'
import { NextRequest } from 'next/server'
import { GET as callback } from '@/app/api/socials/youtube/callback/route'
import { signConnectState } from '@/lib/socials/oauth-state'
import { youtubeConnectedPath } from '@/lib/socials/youtube-direct-connect'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
let channels: Array<{ id: string; snippet: { title: string; customUrl?: string } }> = []

beforeEach(() => {
  for (const k of Object.keys(accounts)) delete accounts[k]
  for (const k of Object.keys(sessions)) delete sessions[k]
  captureConnected.mockReset()
  markAtPicker.mockReset()
  limitCheck.mockReset().mockResolvedValue(undefined)
  reconnectPayable.mockReset().mockResolvedValue(false)
  process.env.APP_URL = 'https://antwork.io'
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  process.env.YOUTUBE_CLIENT_ID = 'yt-client'
  process.env.YOUTUBE_CLIENT_SECRET = 'yt-secret'
  channels = [{ id: 'UC1', snippet: { title: 'My Channel', customUrl: '@mine' } }]
  global.fetch = jest.fn(async (input: string | URL) => {
    const url = String(input)
    if (url === 'https://oauth2.googleapis.com/token') return json({ access_token: 'at', refresh_token: 'rt', expires_in: 3599 })
    if (url.startsWith('https://www.googleapis.com/youtube/v3/channels')) return json({ items: channels })
    throw new Error(`unexpected fetch ${url}`)
  }) as unknown as typeof fetch
})

const run = (extra: Doc = {}) => {
  const state = signConnectState({ userId: 'u1', workspaceId: 'ws1', ...extra })!
  return callback(new NextRequest(`https://antwork.io/api/socials/youtube/callback?code=c&state=${encodeURIComponent(state)}`))
}
const landing = (res: Response) => new URL(res.headers.get('location')!)

describe('youtube callback, one channel', () => {
  it('connects it within the allowance, with no picker', async () => {
    const res = await run()
    const to = landing(res)
    expect(to.pathname).toBe('/workspace/ws1/connections')
    expect(to.searchParams.get('success')).toBe('youtube_connected')
    expect(to.searchParams.get('channel')).toBe('My Channel')
    expect(to.searchParams.get('select')).toBeNull()
    expect(to.searchParams.has('sameChannel')).toBe(false)

    const docs = Object.values(accounts)
    expect(docs).toHaveLength(1)
    expect(docs[0]).toMatchObject({
      ownerId: 'u1',
      platform: 'youtube',
      accountId: 'UC1',
      accountName: 'My Channel',
      accountHandle: '@mine',
      isActive: true,
      refreshToken: 'rt',
    })
    expect(limitCheck).toHaveBeenCalledWith('u1', 1, 'youtube', 'u1')
    expect(Object.keys(sessions)).toHaveLength(0)
    expect(markAtPicker).not.toHaveBeenCalled()
    expect(captureConnected).toHaveBeenCalledWith(
      expect.objectContaining({ platform: 'youtube', via: 'oauth_callback', isReconnect: false, accountCount: 1 })
    )
  })

  it('opens the picker, which explains the limit, when the channel would go past the allowance', async () => {
    limitCheck.mockRejectedValue(new Error('payment required'))
    const to = landing(await run())
    expect(to.searchParams.get('select')).toBe('youtube')
    const sessionId = to.searchParams.get('sessionId')!
    expect(sessions[sessionId]).toMatchObject({ platform: 'youtube', userId: 'u1', accounts: [expect.objectContaining({ id: 'UC1' })] })
    expect(Object.keys(accounts)).toHaveLength(0)
    expect(markAtPicker).toHaveBeenCalled()
    expect(captureConnected).not.toHaveBeenCalled()
  })

  it('reconnects a channel already paid for in place, and says it was the same channel', async () => {
    accounts.existing = {
      workspaceId: 'ws1',
      ownerId: 'u1',
      platform: 'youtube',
      accountId: 'UC1',
      accountName: 'Old name',
      isActive: true,
      accessToken: 'old',
    }
    const to = landing(await run())
    expect(to.searchParams.get('success')).toBe('youtube_connected')
    expect(to.searchParams.get('sameChannel')).toBe('1')
    expect(Object.keys(accounts)).toEqual(['existing'])
    expect(accounts.existing).toMatchObject({ accountName: 'My Channel', accessToken: 'at', isActive: true })
    expect(reconnectPayable).toHaveBeenCalledWith(expect.objectContaining({ existingAccountId: 'existing' }))
    expect(limitCheck).not.toHaveBeenCalled()
    expect(captureConnected).toHaveBeenCalledWith(expect.objectContaining({ connectedNote: 'same_channel_again' }))
  })

  // Another id behind another handle is another channel, refused (#3523,
  // reconnect-wrong-account-callbacks.test.ts).
  it('updates the reauth target when Google returns another channel id for the same handle', async () => {
    accounts.target = { workspaceId: 'ws1', ownerId: 'u1', platform: 'youtube', accountId: 'UC-old', accountHandle: '@mine', isActive: false }
    const to = landing(await run({ reauthAccountId: 'target' }))
    expect(to.searchParams.get('success')).toBe('youtube_connected')
    expect(to.searchParams.has('sameChannel')).toBe(false)
    expect(Object.keys(accounts)).toEqual(['target'])
    expect(accounts.target).toMatchObject({ accountId: 'UC1', isActive: true })
    expect(captureConnected).toHaveBeenCalledWith(expect.objectContaining({ isReconnect: true }))
  })

  it('sends a reconnect that would need paying for to the picker', async () => {
    accounts.parked = { workspaceId: 'ws1', ownerId: 'u1', platform: 'youtube', accountId: 'UC1', isActive: false }
    reconnectPayable.mockResolvedValue(true)
    const to = landing(await run())
    expect(to.searchParams.get('select')).toBe('youtube')
    expect(accounts.parked.isActive).toBe(false)
  })
})

describe('youtube callback, several channels', () => {
  it('keeps the picker', async () => {
    channels.push({ id: 'UC2', snippet: { title: 'Second' } })
    const to = landing(await run())
    expect(to.searchParams.get('select')).toBe('youtube')
    expect(Object.keys(accounts)).toHaveLength(0)
    expect(limitCheck).not.toHaveBeenCalled()
  })
})

describe('youtubeConnectedPath', () => {
  it('names the channel and flags the same channel again', () => {
    expect(youtubeConnectedPath({ workspaceId: 'ws1', channelName: 'A & B', sameChannelAgain: true })).toBe(
      '/workspace/ws1/connections?success=youtube_connected&channel=A+%26+B&sameChannel=1'
    )
  })
})

describe('"Connect another channel"', () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

  it('is the confirmation toast action and a YouTube row menu item', () => {
    const tab = read('src/components/workspace/socials-tab.tsx')
    expect(tab).toMatch(/label: tYouTube\('connectAnother'\),\s+onClick: \(\) => connectAgainRef\.current\('youtube'\)/)
    expect(tab).toContain("onConnectAnotherChannel={() => connectFromPanel('youtube')}")
    const list = read('src/components/socials/connected-accounts-list.tsx')
    expect(list).toContain("Boolean(onConnectAnotherChannel) && account.platform === 'youtube'")
    expect(list).toContain("tYouTube('connectAnother')")
  })

  it('ships its copy in both locales', () => {
    for (const locale of ['en', 'es']) {
      const m = JSON.parse(read(`src/messages/${locale}.json`))
      for (const key of ['connectAnother', 'connected', 'connectedDescription', 'alreadyConnected', 'alreadyConnectedDescription']) {
        expect(typeof m.socials.youtubeConnect[key]).toBe('string')
      }
      expect(typeof m.socials.picker.subtitleYoutube).toBe('string')
    }
  })
})
