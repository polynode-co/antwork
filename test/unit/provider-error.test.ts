const redirectWithConnectFailure = jest.fn(async (args: { redirectUrl: string }) => ({
  redirectedTo: args.redirectUrl,
}))

jest.mock('@/lib/social-connect-analytics', () => ({
  redirectWithConnectFailure: (args: { redirectUrl: string }) => redirectWithConnectFailure(args),
}))

import {
  isUserDenial,
  readConnectState,
  respondToConnectFailure,
  respondToProviderError,
  sanitizeProviderCode,
} from '@/lib/socials/provider-error'

const state = (o: object, encoding: BufferEncoding = 'base64') =>
  Buffer.from(JSON.stringify(o)).toString(encoding)

beforeEach(() => {
  redirectWithConnectFailure.mockClear()
  process.env.APP_URL = 'https://antwork.io'
})

describe('isUserDenial', () => {
  it.each([
    ['access_denied', null],
    ['user_cancelled_login', null],
    ['user_cancelled_authorize', null],
    ['access_denied', 'user_denied'],
    [null, 'user_denied'],
  ])('%s / %s is the user saying no', (error, reason) => {
    expect(isUserDenial(error, reason)).toBe(true)
  })

  it.each(['server_error', 'invalid_scope', 'temporarily_unavailable'])(
    '%s is the provider failing, not the user declining',
    (error) => {
      expect(isUserDenial(error)).toBe(false)
    }
  )
})

describe('sanitizeProviderCode', () => {
  it('keeps a provider code readable and bounds anything else', () => {
    expect(sanitizeProviderCode('server_error')).toBe('server_error')
    expect(sanitizeProviderCode('<script>alert(1)</script>')).toMatch(/^[a-z0-9_]+$/)
    expect(sanitizeProviderCode('x'.repeat(200))).toHaveLength(40)
    expect(sanitizeProviderCode(null)).toBe('unknown')
  })
})

describe('readConnectState', () => {
  it('reads both alphabets the callbacks use', () => {
    const payload = { workspaceId: 'ws1', userId: 'u1', pad: '>>>???' }
    expect(readConnectState(state(payload))).toEqual({ workspaceId: 'ws1', userId: 'u1' })
    expect(readConnectState(state(payload, 'base64url'))).toEqual({ workspaceId: 'ws1', userId: 'u1' })
  })

  it('degrades to nothing rather than throwing', () => {
    expect(readConnectState('%%%not-base64')).toEqual({})
    expect(readConnectState(null)).toEqual({})
  })
})

describe('respondToProviderError', () => {
  it('a Cancel on the consent screen is counted as user_denied and shown as a choice', async () => {
    await respondToProviderError({
      platform: 'linkedin',
      state: state({ workspaceId: 'ws1', userId: 'u1' }),
      error: 'user_cancelled_authorize',
      failureCode: 'linkedin_auth_failed',
    })
    expect(redirectWithConnectFailure).toHaveBeenCalledWith({
      userId: 'u1',
      workspaceId: 'ws1',
      platform: 'linkedin',
      reason: 'user_denied',
      redirectUrl: 'https://antwork.io/workspace/ws1/connections?error=connect_cancelled&platform=linkedin',
    })
  })

  it('a provider failure keeps the platform code and records what the provider said', async () => {
    await respondToProviderError({
      platform: 'youtube',
      state: state({ workspaceId: 'ws1', userId: 'u1' }, 'base64url'),
      error: 'server_error',
      failureCode: 'youtube_auth_failed',
    })
    expect(redirectWithConnectFailure).toHaveBeenCalledWith(
      expect.objectContaining({
        reason: 'provider_error:server_error',
        redirectUrl: 'https://antwork.io/workspace/ws1/connections?error=youtube_auth_failed&platform=youtube',
      })
    )
  })

  it('a specific code the caller recognised is the reason as-is', async () => {
    await respondToProviderError({
      platform: 'facebook',
      state: state({ workspaceId: 'ws1', userId: 'u1' }),
      error: '100',
      failureCode: 'facebook_invalid_scope',
    })
    expect(redirectWithConnectFailure).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'facebook_invalid_scope' })
    )
  })

  it('without a readable state it still redirects, to /home', async () => {
    await respondToProviderError({
      platform: 'x',
      state: null,
      error: 'access_denied',
      failureCode: 'x_auth_failed',
    })
    expect(redirectWithConnectFailure).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: undefined,
        redirectUrl: 'https://antwork.io/home?error=connect_cancelled&platform=x',
      })
    )
  })
})

describe('respondToConnectFailure', () => {
  it('uses the ids in scope, and falls back to state inside a catch', async () => {
    await respondToConnectFailure({ platform: 'tiktok', workspaceId: 'ws1', userId: 'u1', code: 'no_user_info' })
    expect(redirectWithConnectFailure).toHaveBeenLastCalledWith({
      userId: 'u1',
      workspaceId: 'ws1',
      platform: 'tiktok',
      reason: 'no_user_info',
      redirectUrl: 'https://antwork.io/workspace/ws1/connections?error=no_user_info&platform=tiktok',
    })

    await respondToConnectFailure({
      platform: 'pinterest',
      state: state({ workspaceId: 'ws2', userId: 'u2' }, 'base64url'),
      code: 'connection_failed',
    })
    expect(redirectWithConnectFailure).toHaveBeenLastCalledWith(
      expect.objectContaining({ userId: 'u2', workspaceId: 'ws2' })
    )
  })
})
