/**
 * `buildConnectLinks`: the rules MCP `get_connection_urls` and the REST API's
 * connect-urls share. The links themselves are held to the old Python builder
 * byte for byte in `internal-connect-urls.test.ts`.
 */

let comingSoon: string[] = []
let accounts: Array<Record<string, unknown>> = []

jest.mock('@/lib/connections/connect-intent', () => ({
  get COMING_SOON_PLATFORMS() {
    return comingSoon
  },
  isConnectComingSoon: (p: string, exempt = false) => !exempt && comingSoon.includes(p),
}))
jest.mock('@/lib/connections/connect-intent-server', () => ({
  isComingSoonExempt: (userId?: string | null) => userId === 'exempt',
}))
jest.mock('@/lib/workspaces/agent-workspace-reads', () => ({
  workspaceSocialAccountsForAgent: jest.fn(async () => accounts),
}))
let attempts: Array<Record<string, unknown>> = []
jest.mock('@/lib/socials/connect-attempts', () => ({
  recentConnectAttempts: jest.fn(async () => attempts),
}))

let shortCodeFails = false
const minted: Array<Record<string, unknown>> = []
jest.mock('@/lib/connections/connect-short-links', () => ({
  mintConnectShortCode: jest.fn(async (args: Record<string, unknown>) => {
    if (shortCodeFails) throw new Error('firestore down')
    minted.push(args)
    return 'AbCdEfGhJkMn'
  }),
}))

import { buildConnectLinks } from '@/lib/connections/connect-links'
import { verifyMcpConnectToken } from '@/lib/mcp-connect-token'
import rules from '@/lib/platforms/common/platform-rules.json'

const env = { ...process.env }
beforeAll(() => {
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  process.env.APP_URL = 'https://dev.antwork.io/'
})
afterAll(() => {
  process.env = env
})
beforeEach(() => {
  comingSoon = []
  accounts = []
  attempts = []
  shortCodeFails = false
  minted.length = 0
})

describe('buildConnectLinks', () => {
  it('with copyLinks, gives each link a short copy that holds the same query, valid as long as the token', async () => {
    const links = await buildConnectLinks('u1', 'ws1', { copyLinks: true, nowMs: Date.parse('2026-11-09T10:00:00Z') })
    expect(Object.keys(links.copyUrls ?? {})).toEqual(Object.keys(links.urls))
    expect(links.copyUrls?.instagram).toBe('https://dev.antwork.io/api/c/AbCdEfGhJkMn/instagram')
    expect(minted).toHaveLength(1)
    expect(minted[0].query).toBe(new URL(links.urls.instagram).search.slice(1))
    expect(minted[0].workspaceId).toBe('ws1')
    expect(new Date(minted[0].expiresAtMs as number).toISOString()).toBe(links.expiresAt)
  })

  it('writes no short copy unless asked, and answers without one when it cannot be saved', async () => {
    expect((await buildConnectLinks('u1', 'ws1')).copyUrls).toBeUndefined()
    expect(minted).toHaveLength(0)
    shortCodeFails = true
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    const links = await buildConnectLinks('u1', 'ws1', { copyLinks: true })
    expect(links.copyUrls).toBeUndefined()
    expect(links.urls.instagram).toEqual(expect.any(String))
    warn.mockRestore()
  })

  it('links every platform, TikTok, Bluesky, Telegram and Google Business Profile included, to /connect/<platform> with a token for this user and workspace', async () => {
    const links = await buildConnectLinks('u1', 'ws1')
    expect(Object.keys(links.urls)).toEqual(['linkedin', 'x', 'facebook', 'instagram', 'threads', 'youtube', 'tiktok', 'pinterest', 'bluesky', 'discord', 'mastodon', 'telegram', 'google_business', 'slack'])
    const url = new URL(links.urls.tiktok)
    expect(url.origin + url.pathname).toBe('https://dev.antwork.io/connect/tiktok')
    expect(verifyMcpConnectToken(url.searchParams.get('mcpToken'))).toMatchObject({ uid: 'u1', wid: 'ws1' })
    expect(links.comingSoon).toEqual({})
  })

  it('names the asking assistant in each link, by the name people know it, and only when it reads as a name', async () => {
    const named = await buildConnectLinks('u1', 'ws1', { client: 'Claude Code (antwork)' })
    const client = new URL(named.urls.instagram).searchParams.get('client')
    expect(client).toBeTruthy()
    expect(client).not.toContain('antwork')
    expect(new URL((await buildConnectLinks('u1', 'ws1')).urls.instagram).searchParams.has('client')).toBe(false)
    expect(new URL((await buildConnectLinks('u1', 'ws1', { client: '<script>' })).urls.instagram).searchParams.has('client')).toBe(false)
  })

  it('holds a coming-soon platform out of the links, except for an exempt user', async () => {
    comingSoon = ['tiktok']
    const held = await buildConnectLinks('u1', 'ws1')
    expect(held.urls.tiktok).toBeUndefined()
    expect(Object.keys(held.comingSoon)).toEqual(['tiktok'])
    expect(held.notConnected).not.toContain('tiktok')
    expect((await buildConnectLinks('exempt', 'ws1')).urls.tiktok).toEqual(expect.any(String))
  })

  it('sorts connected and not-connected platforms, and still names a connected platform that takes no new link', async () => {
    comingSoon = ['tiktok']
    accounts = [{ platform: 'tiktok' }, { platform: 'linkedin' }, { platform: 'linkedin' }]
    const links = await buildConnectLinks('u1', 'ws1')
    expect(links.alreadyConnected).toEqual(['linkedin', 'tiktok'])
    expect(links.notConnected).toEqual(['bluesky', 'discord', 'facebook', 'google_business', 'instagram', 'mastodon', 'pinterest', 'slack', 'telegram', 'threads', 'x', 'youtube'])
  })

  it('states each linked platform\'s account requirement as a fact', async () => {
    const links = await buildConnectLinks('u1', 'ws1')
    expect(links.requirements.facebook).toContain('full control')
    expect(links.requirements.facebook).toContain('https://antwork.io/docs/troubleshooting/facebook-connect')
    expect(links.requirements.facebook).toContain('Edit settings (or Edit previous settings), not Continue')
    expect(links.requirements.facebook).toContain('Facebook groups cannot be posted to through Antwork')
    expect(links.requirements.instagram).toContain('https://antwork.io/docs/troubleshooting/instagram-connect')
    expect(links.requirements.instagram).toContain('https://antwork.io/docs/instagram-professional')
    expect(links.requirements.youtube).toContain('youtube.com/create_channel')
    expect(links.requirements.youtube).toContain('brand account')
    expect(links.requirements.instagram).toContain('Business or Creator')
    expect(links.requirements.bluesky).toContain('app password')
    expect(links.requirements.discord).toContain('webhook')
    expect(links.requirements.mastodon).toContain('server')
    expect(links.requirements.telegram).toContain('administrator')
    // Groups publish too (2026-11-10): the requirement must not say they cannot be connected.
    expect(links.requirements.telegram).toContain('a group needs the bot as a member')
    expect(links.requirements.telegram).not.toMatch(/groups[^.]*cannot be connected/i)
    expect(links.requirements.google_business).toContain('locations')
    expect(Object.keys(links.requirements).every((p) => p in links.urls)).toBe(true)
    for (const note of Object.values(rules.connectRequirements as Record<string, string>)) {
      expect(note).not.toMatch(/\b(must|should|ask|call|tell)\b/i)
    }
  })

  it("carries the last day's connect attempts only when there were any", async () => {
    expect('connectAttempts' in (await buildConnectLinks('u1', 'ws1'))).toBe(false)
    attempts = [{ platform: 'facebook', outcome: 'failed', reason: 'no_facebook_pages', at: null, nextStep: 'x' }]
    expect((await buildConnectLinks('u1', 'ws1')).connectAttempts).toEqual(attempts)
  })

  it('refuses to build links that could not verify', async () => {
    delete process.env.MCP_CONNECT_SECRET
    try {
      await expect(buildConnectLinks('u1', 'ws1')).rejects.toThrow('MCP_CONNECT_SECRET')
    } finally {
      process.env.MCP_CONNECT_SECRET = 'test-secret'
    }
  })
})
