/**
 * A Google Business Profile post's button (#2630): one rule for the
 * composer, the options every surface sets, the dispatch guard and the
 * publisher (`google-business/call-to-action.ts`).
 */
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => ({}), getAdminStorage: () => ({}) }))

import { googleBusinessCallToAction } from '@/lib/platforms/google-business/call-to-action'
import { normalizePlatformOptions } from '@/lib/posts/draft-input'
import { checkPlatformSettingsForPublish, draftSettingsNotice } from '@/lib/posts/post-readiness'

describe('googleBusinessCallToAction', () => {
  it('makes no button when nothing is set', () => {
    expect(googleBusinessCallToAction(undefined)).toEqual({ callToAction: null })
    expect(googleBusinessCallToAction({ firstComment: 'x' })).toEqual({ callToAction: null })
  })

  it('sends a web button with its link, in Google\'s action names', () => {
    expect(googleBusinessCallToAction({ callToAction: 'sign_up', callToActionUrl: ' https://a.example/join ' })).toEqual({
      callToAction: { actionType: 'SIGN_UP', url: 'https://a.example/join' },
    })
  })

  it('reads a link alone as Learn more', () => {
    expect(googleBusinessCallToAction({ callToActionUrl: 'https://a.example' })).toEqual({
      callToAction: { actionType: 'LEARN_MORE', url: 'https://a.example' },
    })
  })

  it('sends Call without a link, since it dials the profile', () => {
    expect(googleBusinessCallToAction({ callToAction: 'CALL', callToActionUrl: 'https://a.example' })).toEqual({
      callToAction: { actionType: 'CALL' },
    })
  })

  it('refuses a web button with no link, or a link that is not a web address', () => {
    expect(googleBusinessCallToAction({ callToAction: 'book' }).problem?.code).toBe('call_to_action_url_required')
    expect(googleBusinessCallToAction({ callToAction: 'book', callToActionUrl: 'cafe.example' }).problem?.code).toBe('call_to_action_invalid')
    expect(googleBusinessCallToAction({ callToAction: 'get_offer', callToActionUrl: 'https://a.example' }).problem?.code).toBe('call_to_action_invalid')
  })
})

describe('the button as a platform option', () => {
  it('takes the action in any case and the link, from MCP and the API alike', () => {
    for (const caller of ['mcp', 'api'] as const) {
      expect(
        normalizePlatformOptions('google_business', { callToAction: 'LEARN_MORE', callToActionUrl: 'https://a.example' }, { caller })
      ).toEqual({ patch: { callToAction: 'learn_more', callToActionUrl: 'https://a.example' } })
    }
  })

  it('refuses an action Google does not have and a link that is not a web address', () => {
    expect(normalizePlatformOptions('google_business', { callToAction: 'donate' }, { caller: 'mcp' })).toHaveProperty('error')
    const api = normalizePlatformOptions('google_business', { callToActionUrl: 'not a link' }, { caller: 'api' })
    expect(api).toMatchObject({ error: 'invalid_option', problems: [{ field: 'callToActionUrl' }] })
  })

  it('clears the button with null', () => {
    expect(normalizePlatformOptions('google_business', { callToAction: null }, { caller: 'mcp', allowActions: true })).toEqual({
      patch: { callToAction: null },
    })
  })
})

describe('the dispatch guard', () => {
  const post = (settings: Record<string, unknown>) => ({ id: 'p1', accountId: 'acc1', platformMetadata: { acc1: settings } })

  it('refuses a scheduled button with no link, with the settings link that fixes it', () => {
    expect(checkPlatformSettingsForPublish('google_business', post({ callToAction: 'order' }), 'https://antwork.io/settings')).toMatchObject({
      error: 'call_to_action_url_required',
      platform: 'google_business',
      postId: 'p1',
      settingsUrl: 'https://antwork.io/settings',
    })
  })

  it('lets a complete button, a Call button and no button through', () => {
    expect(checkPlatformSettingsForPublish('google_business', post({ callToAction: 'order', callToActionUrl: 'https://a.example' }))).toBeNull()
    expect(checkPlatformSettingsForPublish('google_business', post({ callToAction: 'call' }))).toBeNull()
    expect(checkPlatformSettingsForPublish('google_business', post({}))).toBeNull()
  })

  it('tells a fresh draft before anything is refused', () => {
    expect(draftSettingsNotice('google_business', post({ callToAction: 'shop' }))).toMatchObject({
      setting: 'callToActionUrl',
      blocksPublish: true,
    })
  })
})
