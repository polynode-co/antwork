/**
 * `login_type` on the connect events, for the Instagram Login vs Unified
 * Login split: on Instagram only, allowlisted values only, and the other
 * platforms' event shapes untouched.
 */
const captured: Array<{ event: string; properties: Record<string, unknown>; set?: Record<string, unknown> }> = []
jest.mock('@/lib/server-analytics', () => ({
  captureServer: jest.fn(
    async (_id: string, event: string, properties: Record<string, unknown>, opts?: { set?: Record<string, unknown> }) => {
      captured.push({ event, properties, set: opts?.set })
    }
  ),
}))
const recorded: unknown[] = []
jest.mock('@/lib/socials/connect-attempts', () => ({
  recordConnectAttempt: jest.fn(async (args: unknown) => void recorded.push(args)),
  closeConnectAttempts: jest.fn(async () => undefined),
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    // The workspace's active accounts: Instagram (needs media) and LinkedIn.
    collection: () => ({
      where: () => ({
        where: () => ({
          select: () => ({
            get: async () => ({
              size: 2,
              docs: [{ get: () => 'instagram' }, { get: () => 'linkedin' }],
            }),
          }),
        }),
      }),
    }),
  }),
}))
jest.mock('@/lib/quota-helpers', () => ({ countBillableAccounts: async () => 1 }))
jest.mock('@/lib/billing/account-allowance-server', () => ({ getAccountAllowance: async () => 2 }))
jest.mock('@/lib/billing/person-billing', () => ({ billingPersonProperties: async () => ({}) }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn() }))

import {
  captureSocialConnected,
  captureSocialConnectFailed,
  captureSocialConnectStarted,
} from '@/lib/social-connect-analytics'
import { EVENTS } from '@/lib/events'
import { instagramLoginProps } from '@/lib/socials/instagram-login-type'

beforeEach(() => {
  captured.length = 0
  recorded.length = 0
})

const props = (event: string) => captured.find((c) => c.event === event)!.properties

describe('login_type on connect events', () => {
  it('rides on social_connect_started with its source, and on the attempt record', async () => {
    await captureSocialConnectStarted({
      userId: 'u1',
      workspaceId: 'w1',
      platform: 'instagram',
      isReconnect: false,
      surface: 'web',
      loginType: 'unified',
      loginVariantSource: 'flag',
    })
    expect(props(EVENTS.SOCIAL_CONNECT_STARTED)).toMatchObject({ login_type: 'unified', login_variant_source: 'flag' })
    expect(recorded[0]).toMatchObject({ loginType: 'unified' })
  })

  it('rides on social_account_connected and social_connect_failed', async () => {
    await captureSocialConnected({
      userId: 'u1',
      workspaceId: 'w1',
      platform: 'instagram',
      isReconnect: false,
      via: 'oauth_callback',
      loginType: 'instagram',
    })
    await captureSocialConnectFailed({ userId: 'u1', platform: 'instagram', reason: 'user_denied', loginType: 'unified' })
    expect(props(EVENTS.SOCIAL_ACCOUNT_CONNECTED)).toMatchObject({ login_type: 'instagram' })
    expect(props(EVENTS.SOCIAL_ACCOUNT_CONNECTED)).not.toHaveProperty('login_variant_source')
    // The Autopilot day-3 email keys on accounts that publish text alone, not
    // the last platform: an Instagram connect next to LinkedIn still counts one.
    expect(captured.find((c) => c.event === EVENTS.SOCIAL_ACCOUNT_CONNECTED)!.set).toMatchObject({
      last_connected_platform: 'instagram',
      social_count: 2,
      text_account_count: 1,
    })
    expect(props(EVENTS.SOCIAL_ACCOUNT_CONNECTED)).toMatchObject({ social_count_after: 2 })
    expect(props(EVENTS.SOCIAL_CONNECT_FAILED)).toMatchObject({ login_type: 'unified' })
  })

  it("leaves every other platform's events exactly as they were", async () => {
    await captureSocialConnectStarted({
      userId: 'u1',
      workspaceId: 'w1',
      platform: 'linkedin',
      isReconnect: false,
      surface: 'web',
      loginType: 'unified',
      loginVariantSource: 'flag',
    })
    await captureSocialConnectFailed({ userId: 'u1', platform: 'tiktok', reason: 'user_denied', loginType: 'unified' })
    expect(props(EVENTS.SOCIAL_CONNECT_STARTED)).toEqual({
      platform: 'linkedin',
      workspace_id: 'w1',
      is_reconnect: false,
      connect_surface: 'web',
    })
    expect(props(EVENTS.SOCIAL_CONNECT_FAILED)).toEqual({ platform: 'tiktok', workspace_id: null, reason: 'user_denied' })
    expect(recorded[0]).toMatchObject({ loginType: undefined })
  })

  it('carries Facebook\'s split too (facebook-login-variant.ts), with its own values', async () => {
    await captureSocialConnectStarted({
      userId: 'u1',
      workspaceId: 'w1',
      platform: 'facebook',
      isReconnect: false,
      surface: 'web',
      loginType: 'unified',
      loginVariantSource: 'flag',
    })
    expect(props(EVENTS.SOCIAL_CONNECT_STARTED)).toMatchObject({ login_type: 'unified', login_variant_source: 'flag' })
    expect(recorded[0]).toMatchObject({ loginType: 'unified' })
    expect(instagramLoginProps('facebook', 'facebook')).toEqual({ login_type: 'facebook' })
    // Each platform's own arms only.
    expect(instagramLoginProps('facebook', 'instagram')).toEqual({})
    expect(instagramLoginProps('instagram', 'facebook')).toEqual({})
  })

  it('drops values outside the allowlist', () => {
    expect(instagramLoginProps('instagram', 'unified_login')).toEqual({})
    expect(instagramLoginProps('instagram', 'instagram', 'made_up')).toEqual({ login_type: 'instagram' })
    expect(instagramLoginProps('instagram', undefined, 'flag')).toEqual({})
  })
})
