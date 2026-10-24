/**
 * A Telegram channel has no token to expire. Its health is whether Antwork's
 * bot can still post there, asked of Telegram each night.
 */
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => ({}) }))

import type { SocialAccount } from '@/types/database'
import { checkAccountHealth } from '@/lib/services/connection-health-service'

const account = { id: 'acc1', platform: 'telegram', accountId: '-1001234567890', accountName: 'Acme' } as SocialAccount
let member: Record<string, unknown> | 'down'
const fetchMock = jest.fn()

beforeEach(() => {
  process.env.TELEGRAM_BOT_TOKEN = '123456789:AAsecret'
  member = { status: 'administrator', can_post_messages: true }
  global.fetch = fetchMock as unknown as typeof fetch
  fetchMock.mockImplementation(async (input: string) => {
    if (member === 'down') throw new TypeError('fetch failed')
    const result = String(input).endsWith('/getChat') ? { id: -1001234567890, type: 'channel', title: 'Acme' } : member
    return new Response(JSON.stringify({ ok: true, result }))
  })
})
afterAll(() => {
  delete process.env.TELEGRAM_BOT_TOKEN
})

describe('Telegram connection health', () => {
  it('is healthy while the bot is an admin that can post, with no token on the account', async () => {
    expect(await checkAccountHealth(account)).toMatchObject({ isHealthy: true, tokenHealthStatus: 'healthy' })
  })

  it('needs reconnection once the bot is demoted or loses Post messages', async () => {
    member = { status: 'member' }
    expect(await checkAccountHealth(account)).toMatchObject({ isHealthy: false, tokenHealthStatus: 'needs_reconnection' })
    member = { status: 'administrator', can_post_messages: false }
    expect(await checkAccountHealth(account)).toMatchObject({ tokenHealthStatus: 'needs_reconnection' })
  })

  it('does not condemn the channel when Telegram cannot be reached', async () => {
    member = 'down'
    expect(await checkAccountHealth(account)).toMatchObject({ isHealthy: true })
  })
})
