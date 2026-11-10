/**
 * The Telegram channel connect: the form names a channel, Antwork's bot asks
 * Telegram whether it is a channel and whether the bot may post there, and
 * only then is the channel stored. No token of the user's exists to store.
 */
const added: Array<Record<string, unknown>> = []
const workspaceUpdate = jest.fn()
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'workspaces') {
        return { doc: () => ({ update: workspaceUpdate, get: async () => ({ exists: true, data: () => ({ ownerId: 'u1' }) }) }) }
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
const reportError = jest.fn()
jest.mock('@/lib/social-connect-analytics', () => ({
  captureSocialConnected: (...a: unknown[]) => captureConnected(...a),
  captureSocialConnectFailed: (...a: unknown[]) => captureFailed(...a),
  reportSocialCallbackError: (...a: unknown[]) => reportError(...a),
}))
jest.mock('@/lib/socials/oauth-state', () => ({
  verifyConnectState: (s: string | null) => (s === 'good' ? { userId: 'u1', workspaceId: 'ws1' } : null),
}))
jest.mock('@/lib/workspace-naming', () => ({ nameWorkspaceAfterAccount: jest.fn() }))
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
import { POST } from '@/app/api/socials/telegram/callback/route'

const TOKEN = '123456789:AAbot-secret'
const request = (body: unknown) =>
  new NextRequest('http://localhost/api/socials/telegram/callback', { method: 'POST', body: JSON.stringify(body) })

type Scenario = {
  chat?: Record<string, unknown> | null
  member?: Record<string, unknown> | { error: number; description: string }
}
let scenario: Scenario
const fetchMock = jest.fn()

beforeEach(() => {
  added.length = 0
  captureFailed.mockReset()
  captureConnected.mockReset()
  reportError.mockReset()
  workspaceUpdate.mockReset()
  fetchMock.mockReset()
  process.env.APP_URL = 'https://antwork.io'
  process.env.TELEGRAM_BOT_TOKEN = TOKEN
  scenario = {
    chat: { id: -1001234567890, type: 'channel', title: 'Acme News', username: 'acmenews' },
    member: { status: 'administrator', can_post_messages: true, can_delete_messages: true },
  }
  global.fetch = fetchMock as unknown as typeof fetch
  fetchMock.mockImplementation(async (input: string | URL, init?: RequestInit) => {
    const url = String(input)
    const body = JSON.parse(String(init?.body))
    const ok = (result: unknown) => new Response(JSON.stringify({ ok: true, result }))
    const err = (code: number, description: string) =>
      new Response(JSON.stringify({ ok: false, error_code: code, description }), { status: code })
    if (url.endsWith('/getChat')) {
      return scenario.chat ? ok(scenario.chat) : err(400, 'Bad Request: chat not found')
    }
    if (url.endsWith('/getChatMember')) {
      expect(body.user_id).toBe(123456789) // the bot itself, from its token
      const m = scenario.member as { error?: number; description?: string }
      return m.error ? err(m.error, m.description!) : ok(scenario.member)
    }
    throw new Error(`unexpected fetch ${url}`)
  })
})

afterAll(() => {
  delete process.env.TELEGRAM_BOT_TOKEN
})

describe('POST /api/socials/telegram/callback', () => {
  it('refuses a state we did not sign, asking Telegram nothing', async () => {
    const res = await POST(request({ state: 'forged', channel: '@acmenews' }))
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ ok: false, code: 'state_expired' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refuses an invite link or a malformed name before calling Telegram', async () => {
    for (const [channel, code] of [
      ['t.me/+AbCdEf123', 'invite_link'],
      ['a b', 'channel_title'],
      ['@abc', 'invalid_channel'],
    ]) {
      const res = await POST(request({ state: 'good', channel }))
      expect(await res.json()).toEqual({ ok: false, code })
    }
    expect(fetchMock).not.toHaveBeenCalled()
    expect(captureFailed).toHaveBeenCalledWith(
      expect.objectContaining({ platform: 'telegram', reason: 'invite_link', inputShape: 'invite_link' }),
    )
    // The shape is logged; the text the user typed never is.
    for (const [args] of captureFailed.mock.calls) expect(JSON.stringify(args)).not.toContain('AbCdEf')
  })

  it('stores the channel by its numeric id, with no token of any kind', async () => {
    const res = await POST(request({ state: 'good', channel: 'https://t.me/acmenews' }))
    expect(await res.json()).toEqual({
      ok: true,
      redirectTo: 'https://antwork.io/workspace/ws1/connections?success=telegram_connected',
    })
    const chatCall = fetchMock.mock.calls.find(([u]) => String(u).endsWith('/getChat'))!
    expect(JSON.parse(String(chatCall[1].body))).toEqual({ chat_id: '@acmenews' })

    expect(added).toHaveLength(1)
    const doc = added[0]
    expect(doc).toMatchObject({
      platform: 'telegram',
      accountId: '-1001234567890',
      accountHandle: 'acmenews',
      accountName: 'Acme News',
      isActive: true,
      tokenHealthStatus: 'healthy',
      billingState: 'billable',
    })
    expect(Object.keys(doc).filter((k) => /token|secret|password|jwt/i.test(k) && k !== 'tokenHealthStatus')).toEqual([])
    expect(JSON.stringify(doc)).not.toContain(TOKEN)
    expect(workspaceUpdate).toHaveBeenCalledWith(expect.objectContaining({ 'settings.socialMediaConnections.telegram': true }))
    expect(captureConnected).toHaveBeenCalledWith(expect.objectContaining({ platform: 'telegram' }))
  })

  it('takes a private channel by its -100 id', async () => {
    scenario.chat = { id: -1009876543210, type: 'channel', title: 'Private' }
    const res = await POST(request({ state: 'good', channel: '-1009876543210' }))
    expect((await res.json()).ok).toBe(true)
    expect(added[0]).toMatchObject({ accountId: '-1009876543210', accountHandle: '', accountName: 'Private' })
  })

  it.each([
    ['a chat Telegram cannot find', { chat: null }, 'not_found', 404],
    ['a personal chat', { chat: { id: 555, type: 'private', first_name: 'Ana' } }, 'not_channel', 400],
    ['a group the bot is not in', { chat: { id: -1005551234567, type: 'supergroup', title: 'G' }, member: { status: 'left' } }, 'bot_not_member', 403],
    ['a group that mutes the bot', { chat: { id: -1005551234567, type: 'supergroup', title: 'G' }, member: { status: 'restricted', can_send_messages: false } }, 'missing_send_right', 403],
    ['a bot that is only a member', { member: { status: 'member' } }, 'bot_not_admin', 403],
    ['a bot that is not in the channel', { member: { error: 400, description: 'Bad Request: user not found' } }, 'bot_not_admin', 403],
    ['an admin bot without Post messages', { member: { status: 'administrator', can_post_messages: false } }, 'missing_post_right', 403],
  ])('refuses %s with a code the form explains, and counts it', async (_label, override, code, status) => {
    Object.assign(scenario, override)
    const res = await POST(request({ state: 'good', channel: '@acmenews' }))
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual({ ok: false, code })
    expect(captureFailed).toHaveBeenCalledWith(expect.objectContaining({ platform: 'telegram', reason: code }))
    expect(added).toHaveLength(0)
  })

  it('stores a group the bot is a member of, as a group (2026-11-10: groups are allowed)', async () => {
    scenario.chat = { id: -1007778889990, type: 'supergroup', title: 'Example Club', username: 'exampleclub' }
    scenario.member = { status: 'member' }
    const res = await POST(request({ state: 'good', channel: '@exampleclub' }))
    expect((await res.json()).ok).toBe(true)
    expect(added[0]).toMatchObject({ platform: 'telegram', accountId: '-1007778889990', accountType: 'group', accountName: 'Example Club' })
  })

  it('a channel is stored as a channel', async () => {
    await POST(request({ state: 'good', channel: '@acmenews' }))
    expect(added[0]).toMatchObject({ accountType: 'channel' })
  })

  it("takes a private basic group by its own id, which has no -100", async () => {
    // Read first as Telegram Web K's channel address (-100 added), then asked again as typed.
    scenario.chat = null
    fetchMock.mockImplementation(async (input: string | URL, init?: RequestInit) => {
      const url = String(input)
      const body = JSON.parse(String(init?.body))
      const ok = (result: unknown) => new Response(JSON.stringify({ ok: true, result }))
      if (url.endsWith('/getChat')) {
        return body.chat_id === '-4123456789'
          ? ok({ id: -4123456789, type: 'group', title: 'Family' })
          : new Response(JSON.stringify({ ok: false, error_code: 400, description: 'Bad Request: chat not found' }), { status: 400 })
      }
      return ok({ status: 'member' })
    })
    const res = await POST(request({ state: 'good', channel: '-4123456789' }))
    expect((await res.json()).ok).toBe(true)
    expect(added[0]).toMatchObject({ accountId: '-4123456789', accountType: 'group' })
  })

  it('takes a basic group pasted as its Telegram Web A address (live test 2026-11-10)', async () => {
    fetchMock.mockImplementation(async (input: string | URL, init?: RequestInit) => {
      const url = String(input)
      const body = JSON.parse(String(init?.body))
      const ok = (result: unknown) => new Response(JSON.stringify({ ok: true, result }))
      if (url.endsWith('/getChat')) {
        return body.chat_id === '-5000000001'
          ? ok({ id: -5000000001, type: 'group', title: 'Example group' })
          : new Response(JSON.stringify({ ok: false, error_code: 400, description: 'Bad Request: chat not found' }), { status: 400 })
      }
      return ok({ status: 'member' })
    })
    const res = await POST(request({ state: 'good', channel: 'https://web.telegram.org/a/#-5000000001' }))
    expect((await res.json()).ok).toBe(true)
    expect(added[0]).toMatchObject({ accountId: '-5000000001', accountType: 'group', accountName: 'Example group' })
  })

  it('follows a group Telegram upgraded to a supergroup to its new id', async () => {
    fetchMock.mockImplementation(async (input: string | URL, init?: RequestInit) => {
      const url = String(input)
      const body = JSON.parse(String(init?.body))
      const ok = (result: unknown) => new Response(JSON.stringify({ ok: true, result }))
      if (url.endsWith('/getChat')) {
        return body.chat_id === -1001112223334
          ? ok({ id: -1001112223334, type: 'supergroup', title: 'Upgraded' })
          : new Response(
              JSON.stringify({ ok: false, error_code: 400, description: 'Bad Request: group chat was upgraded to a supergroup chat', parameters: { migrate_to_chat_id: -1001112223334 } }),
              { status: 400 },
            )
      }
      return ok({ status: 'member' })
    })
    const res = await POST(request({ state: 'good', channel: '-123456789' }))
    expect((await res.json()).ok).toBe(true)
    expect(added[0]).toMatchObject({ accountId: '-1001112223334', accountType: 'group' })
  })

  it('reports our own bot token being refused, without blaming the channel', async () => {
    fetchMock.mockImplementation(async () =>
      new Response(JSON.stringify({ ok: false, error_code: 401, description: 'Unauthorized' }), { status: 401 }),
    )
    const res = await POST(request({ state: 'good', channel: '@acmenews' }))
    expect(await res.json()).toEqual({ ok: false, code: 'connection_failed' })
    expect(reportError).toHaveBeenCalledWith(expect.objectContaining({ platform: 'telegram' }))
  })
})
