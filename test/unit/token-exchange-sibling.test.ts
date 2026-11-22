/**
 * #3226: a YouTube callback delivered twice with one Google `code`. Google
 * answers the second exchange with a plain `invalid_grant`, and the browser
 * follows that second response, so a connect whose first delivery had already
 * reached the picker ended on `error=token_exchange_failed`. Google's reason
 * was not in any WARNING/ERROR log line either.
 */
type Doc = { id: string; data: Record<string, unknown> }

const store: Record<string, Doc[]> = { oauth_sessions: [], social_accounts: [] }

function ts(ms: number) {
  return { toMillis: () => ms }
}

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      const filters: Array<[string, unknown]> = []
      const query = {
        where: (field: string, _op: string, value: unknown) => {
          filters.push([field, value])
          return query
        },
        get: async () => ({
          docs: (store[name] ?? [])
            .filter((d) => filters.every(([f, v]) => d.data[f] === v))
            .map((d) => ({ id: d.id, data: () => d.data })),
        }),
      }
      return query
    },
  }),
}))

const captured: Array<Record<string, unknown>> = []
jest.mock('@/lib/social-connect-analytics', () => ({
  reportSocialCallbackError: jest.fn(async () => {}),
  redirectWithConnectFailure: jest.fn(async (args: Record<string, unknown>) => {
    captured.push(args)
    return { redirectedTo: args.redirectUrl }
  }),
}))

jest.mock('next/server', () => ({
  NextResponse: { redirect: (url: string) => ({ redirectedTo: url }) },
}))

import { findSiblingConnect, SIBLING_WINDOW_MS } from '@/lib/socials/sibling-connect'
import { readProviderError, respondToTokenExchangeFailure } from '@/lib/socials/token-exchange-failure'

const NOW = 1_800_000_000_000
const GOOGLE_INVALID_GRANT = '{"error":"invalid_grant","error_description":"Bad Request"}'

beforeAll(() => {
  process.env.APP_URL = 'https://app.test'
})

beforeEach(() => {
  store.oauth_sessions = []
  store.social_accounts = []
  captured.length = 0
  jest.spyOn(Date, 'now').mockReturnValue(NOW)
  jest.spyOn(console, 'warn').mockImplementation(() => {})
  jest.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(() => jest.restoreAllMocks())

function session(id: string, overrides: Record<string, unknown> = {}): Doc {
  return {
    id,
    data: {
      platform: 'youtube',
      workspaceId: 'ws1',
      userId: 'owner',
      actorId: 'owner',
      createdAt: ts(NOW - 16_000),
      expiresAtTimestamp: ts(NOW + 9 * 60_000),
      ...overrides,
    },
  }
}

describe('readProviderError', () => {
  it('reads Google’s error and description', () => {
    expect(readProviderError(GOOGLE_INVALID_GRANT)).toEqual({
      error: 'invalid_grant',
      description: 'Bad Request',
    })
  })

  it('reads Meta’s nested shape', () => {
    expect(
      readProviderError('{"error":{"message":"Error validating client secret.","type":"OAuthException","code":1}}')
    ).toEqual({ error: 'OAuthException', description: 'Error validating client secret.' })
  })

  it('answers nothing for a body that is not JSON', () => {
    expect(readProviderError('<html>502</html>')).toEqual({})
  })
})

describe('findSiblingConnect', () => {
  it('sends a duplicate delivery to the picker its sibling opened', async () => {
    store.oauth_sessions.push(session('youtube_1'))
    await expect(
      findSiblingConnect({ platform: 'youtube', workspaceId: 'ws1', userId: 'owner', actorId: 'owner' })
    ).resolves.toBe('https://app.test/workspace/ws1/connections?select=youtube&sessionId=youtube_1')
  })

  it('lands on success when the sibling connected the account outright', async () => {
    store.social_accounts.push({
      id: 'a1',
      data: { platform: 'youtube', workspaceId: 'ws1', ownerId: 'owner', isActive: true, connectedAt: ts(NOW - 5_000) },
    })
    await expect(
      findSiblingConnect({ platform: 'youtube', workspaceId: 'ws1', userId: 'owner' })
    ).resolves.toBe('https://app.test/workspace/ws1/connections?success=youtube_connected')
  })

  it('ignores a session that is too old, expired, or someone else’s', async () => {
    store.oauth_sessions.push(
      session('old', { createdAt: ts(NOW - SIBLING_WINDOW_MS - 1) }),
      session('expired', { expiresAtTimestamp: ts(NOW - 1) }),
      session('member', { actorId: 'someone-else' })
    )
    store.social_accounts.push({
      id: 'a1',
      data: { platform: 'youtube', workspaceId: 'ws1', ownerId: 'owner', isActive: true, connectedAt: ts(NOW - 60 * 60_000) },
    })
    await expect(
      findSiblingConnect({ platform: 'youtube', workspaceId: 'ws1', userId: 'owner' })
    ).resolves.toBeNull()
  })
})

describe('respondToTokenExchangeFailure', () => {
  it('turns a replayed Google code into the sibling’s picker, counting no failure', async () => {
    store.oauth_sessions.push(session('youtube_1'))
    const res = (await respondToTokenExchangeFailure({
      status: 400,
      body: GOOGLE_INVALID_GRANT,
      platform: 'youtube',
      userId: 'owner',
      actorId: 'owner',
      workspaceId: 'ws1',
    })) as unknown as { redirectedTo: string }
    expect(res.redirectedTo).toBe('https://app.test/workspace/ws1/connections?select=youtube&sessionId=youtube_1')
    expect(captured).toHaveLength(0)
  })

  it('logs Google’s reason as a WARNING and counts it on the failure event', async () => {
    const res = (await respondToTokenExchangeFailure({
      status: 400,
      body: GOOGLE_INVALID_GRANT,
      platform: 'youtube',
      userId: 'owner',
      workspaceId: 'ws1',
    })) as unknown as { redirectedTo: string }
    expect(res.redirectedTo).toBe(
      'https://app.test/workspace/ws1/connections?error=token_exchange_failed&platform=youtube'
    )
    const line = JSON.parse((console.warn as jest.Mock).mock.calls[0][0])
    expect(line).toMatchObject({
      severity: 'WARNING',
      provider_error: 'invalid_grant',
      provider_error_description: 'Bad Request',
      verdict: 'code_rejected',
    })
    expect(captured[0]).toMatchObject({
      reason: 'token_exchange_failed',
      providerError: 'invalid_grant',
      providerErrorDescription: 'Bad Request',
    })
  })

  it('never hides our own config error behind a sibling', async () => {
    store.oauth_sessions.push(session('youtube_1'))
    const res = (await respondToTokenExchangeFailure({
      status: 401,
      body: '{"error":"invalid_client","error_description":"Unauthorized"}',
      platform: 'youtube',
      userId: 'owner',
      workspaceId: 'ws1',
    })) as unknown as { redirectedTo: string }
    expect(res.redirectedTo).toContain('error=token_exchange_failed')
  })
})
