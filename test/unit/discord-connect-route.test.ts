/**
 * The Discord webhook form's submit: a webhook URL goes in, is checked against
 * Discord's own hosts, read from discord.com, and stored with its token as the
 * account's secret.
 */
const added: Array<Record<string, unknown>> = []
const workspaceOwner = { id: 'u1' }
const workspaceUpdate = jest.fn()
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'workspaces') {
        return { doc: () => ({ update: workspaceUpdate, get: async () => ({ exists: true, data: () => ({ ownerId: workspaceOwner.id }) }) }) }
      }
      const query = {
        where: () => query,
        limit: () => query,
        get: async () => ({ empty: true, docs: [] }),
      }
      return {
        ...query,
        add: async (doc: Record<string, unknown>) => {
          added.push(doc)
          return { id: 'new' }
        },
        doc: () => ({ get: async () => ({ exists: false }) }),
      }
    },
  }),
}))
const captureFailed = jest.fn()
const captureConnected = jest.fn()
jest.mock('@/lib/social-connect-analytics', () => ({
  captureSocialConnected: (...a: unknown[]) => captureConnected(...a),
  captureSocialConnectFailed: (...a: unknown[]) => captureFailed(...a),
  reportSocialCallbackError: jest.fn(),
}))
jest.mock('@/lib/socials/oauth-state', () => ({
  verifyConnectState: (s: string | null) => (s === 'good' ? { userId: 'u1', workspaceId: 'ws1' } : null),
}))
jest.mock('@/lib/workspace-naming', () => ({ nameWorkspaceAfterAccount: jest.fn() }))
const storeImage = jest.fn(async () => 'https://stored/avatar.png')
jest.mock('@/lib/storage-admin', () => ({ storeSocialProfileImage: (...a: unknown[]) => storeImage(...(a as [])) }))
jest.mock('@/lib/quota-helpers', () => ({
  checkSocialAccountLimit: jest.fn(async () => undefined),
  isAccountPaymentRequired: () => false,
  isSocialAccountLimitReached: () => false,
}))
jest.mock('@/lib/socials/provision-over-allowance', () => ({
  AccountCheckoutNeeded: class extends Error {},
  provisionPaidAccount: jest.fn(),
  reconnectRequiresPayment: jest.fn(async () => false),
}))

import { NextRequest } from 'next/server'
import { POST } from '@/app/api/socials/discord/callback/route'
import { publicSocialAccount } from '@/lib/socials/public-account'

const ID = '1234567890123456789'
const TOKEN = 'tok_' + 'y'.repeat(64)
const WEBHOOK_URL = `https://discord.com/api/webhooks/${ID}/${TOKEN}`

const request = (body: unknown) =>
  new NextRequest('http://localhost/api/socials/discord/callback', { method: 'POST', body: JSON.stringify(body) })

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const fetchMock = jest.fn()
const hook = { id: ID, type: 1, name: 'Acme', avatar: 'abc123', channel_id: '222', guild_id: '111' }

beforeEach(() => {
  added.length = 0
  captureFailed.mockReset()
  captureConnected.mockReset()
  storeImage.mockClear()
  fetchMock.mockReset()
  process.env.APP_URL = 'https://antwork.io'
  global.fetch = fetchMock as unknown as typeof fetch
  fetchMock.mockResolvedValue(json(hook))
})

describe('POST /api/socials/discord/callback', () => {
  it('refuses a state we did not sign', async () => {
    const res = await POST(request({ state: 'forged', webhookUrl: WEBHOOK_URL }))
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ ok: false, code: 'state_expired' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    `https://evil.example.com/api/webhooks/${ID}/${TOKEN}`,
    'http://169.254.169.254/latest/meta-data',
    `https://discord.com/api/webhooks/${ID}/${TOKEN}?thread_id=5`,
  ])('refuses %s without fetching anything', async (webhookUrl) => {
    const res = await POST(request({ state: 'good', webhookUrl }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ ok: false, code: 'not_webhook_url' })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(captureFailed).toHaveBeenCalledWith(expect.objectContaining({ platform: 'discord', reason: 'not_webhook_url' }))
  })

  it('answers a deleted webhook inline and counts it', async () => {
    fetchMock.mockResolvedValueOnce(json({ message: 'Unknown Webhook', code: 10015 }, 404))
    const res = await POST(request({ state: 'good', webhookUrl: WEBHOOK_URL }))
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ ok: false, code: 'webhook_not_found' })
    expect(added).toHaveLength(0)
  })

  it('refuses a webhook that cannot be executed with its token', async () => {
    fetchMock.mockResolvedValueOnce(json({ ...hook, type: 2 }))
    const res = await POST(request({ state: 'good', webhookUrl: WEBHOOK_URL }))
    expect(await res.json()).toEqual({ ok: false, code: 'unsupported_webhook' })
    expect(added).toHaveLength(0)
  })

  it('reads the webhook from discord.com, whatever Discord host was pasted, and stores the token as the secret', async () => {
    const pasted = `https://canary.discordapp.com/api/webhooks/${ID}/${TOKEN}`
    const res = await POST(request({ state: 'good', webhookUrl: pasted }))
    expect(await res.json()).toEqual({
      ok: true,
      redirectTo: 'https://antwork.io/workspace/ws1/connections?success=discord_connected',
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe(`https://discord.com/api/v10/webhooks/${ID}/${TOKEN}`)
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'GET', redirect: 'error' })

    expect(added).toHaveLength(1)
    const doc = added[0]
    expect(doc).toMatchObject({
      platform: 'discord',
      accountId: ID,
      accountName: 'Acme',
      accessToken: TOKEN,
      discordChannelId: '222',
      discordGuildId: '111',
      profileImageUrl: 'https://stored/avatar.png',
      isActive: true,
      tokenHealthStatus: 'healthy',
      billingState: 'billable',
    })
    // The URL itself is never stored, and the browser's view of the account
    // carries no token.
    expect(JSON.stringify(doc)).not.toContain('/api/webhooks/')
    expect(JSON.stringify(publicSocialAccount('a1', doc))).not.toContain(TOKEN)
    expect(storeImage).toHaveBeenCalledWith(`https://cdn.discordapp.com/avatars/${ID}/abc123.png?size=256`, 'ws1', 'discord', ID)
    expect(workspaceUpdate).toHaveBeenCalledWith(expect.objectContaining({ 'settings.socialMediaConnections.discord': true }))
    expect(captureConnected).toHaveBeenCalledWith(expect.objectContaining({ platform: 'discord', userId: 'u1' }))
    // Neither analytics event carries the URL or the token.
    expect(JSON.stringify([captureConnected.mock.calls, captureFailed.mock.calls])).not.toContain(TOKEN)
  })

  it("bills a member's connection to the workspace owner, and records who connected it", async () => {
    workspaceOwner.id = 'owner-1'
    try {
      await POST(request({ state: 'good', webhookUrl: WEBHOOK_URL }))
      expect(added).toHaveLength(1)
      expect(added[0]).toMatchObject({ ownerId: 'owner-1', connectedBy: 'u1' })
    } finally {
      workspaceOwner.id = 'u1'
    }
  })
})
