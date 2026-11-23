/**
 * `captureSignUpOnce` records the account's channel (#3289): on the user
 * document, written once with the signup claim, and on `sign_up` and the
 * person as `acquisition_*`. Each path: a web sign-up without the analytics
 * cookie (the browser's in-memory touch is all there is), a returning visitor
 * (first touch kept, the visit as last touch), and an AI client's consent
 * screen.
 */

let userData: Record<string, unknown> | undefined
const writes: Record<string, unknown>[] = []

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({ doc: (id: string) => ({ id }) }),
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: async () => ({ exists: userData !== undefined, data: () => userData }),
        update: (_ref: unknown, fields: Record<string, unknown>) => {
          writes.push(fields)
          userData = { ...userData, ...fields }
        },
      }),
  }),
}))
jest.mock('firebase-admin/firestore', () => ({
  FieldValue: { serverTimestamp: () => 'SERVER_TIMESTAMP' },
}))
const captureServer = jest.fn(async (..._args: unknown[]) => undefined)
jest.mock('@/lib/server-analytics', () => ({
  captureServer: (...args: unknown[]) => captureServer(...args),
  linkAnonymousVisitor: async () => undefined,
}))
jest.mock('@/lib/billing/plans-trial', () => ({ stampSignupTrial: async () => undefined }))

import { captureSignUpOnce } from '@/lib/signup-event'

type Person = { set: Record<string, unknown>; setOnce: Record<string, unknown> }
const signUp = () => {
  const call = captureServer.mock.calls.find((c) => c[1] === 'sign_up')!
  return { props: call[2] as Record<string, unknown>, person: call[3] as Person }
}

beforeEach(() => {
  userData = { email: 'a@b.co' }
  writes.length = 0
  captureServer.mockClear()
})

describe('captureSignUpOnce records the acquisition', () => {
  it('a web sign-up that declined the cookie: the visit is the record', async () => {
    const visit = { referringDomain: 'www.reddit.com', landingUrl: 'https://antwork.io/es/automate/linkedin?ref=x' }
    expect(await captureSignUpOnce('u1', { surface: 'web', locale: 'es', source: visit, lastTouch: visit })).toBe(true)

    expect(writes[0].acquisition).toEqual({
      source: 'reddit.com',
      medium: 'social',
      referrer_domain: 'reddit.com',
      landing_path: '/es/automate/linkedin',
      locale: 'es',
      captured_at: 'SERVER_TIMESTAMP',
    })
    const { props, person } = signUp()
    expect(props).toMatchObject({ acquisition_source: 'reddit.com', acquisition_medium: 'social' })
    expect(person.setOnce).toMatchObject({ acquisition_source: 'reddit.com', acquisition_landing_path: '/es/automate/linkedin' })
    expect(person.set).toMatchObject({ acquisition_last_source: 'reddit.com' })
  })

  it('a returning visitor: first touch kept, the sign-up visit as last touch', async () => {
    await captureSignUpOnce('u1', {
      surface: 'web',
      locale: 'en',
      source: { referringDomain: 'google.com', landingUrl: 'https://antwork.io/blog/x' },
      lastTouch: { utmSource: 'posthog', utmMedium: 'email', utmCampaign: 'trial-ending', landingUrl: 'https://antwork.io/login' },
    })

    const acquisition = writes[0].acquisition as Record<string, unknown>
    expect(acquisition).toMatchObject({ source: 'google.com', medium: 'organic', landing_path: '/blog/x' })
    expect(acquisition.last_touch).toEqual({ source: 'posthog', medium: 'email', campaign: 'trial-ending', landing_path: '/login' })
    const { person } = signUp()
    expect(person.setOnce.acquisition_source).toBe('google.com')
    expect(person.set).toMatchObject({ acquisition_last_source: 'posthog', acquisition_last_campaign: 'trial-ending' })
  })

  it("an AI client's consent screen: the AI is the source, medium ai_client", async () => {
    await captureSignUpOnce('u1', {
      surface: 'mcp',
      locale: 'en',
      aiClient: 'ChatGPT',
      source: { referringDomain: '$direct', landingUrl: 'https://antwork.io/oauth/consent?code=one-time&client_name=ChatGPT' },
    })

    expect(writes[0].acquisition).toMatchObject({ source: 'chatgpt', medium: 'ai_client', landing_path: '/oauth/consent' })
    expect(JSON.stringify(writes[0].acquisition)).not.toContain('one-time')
    expect(signUp().props).toMatchObject({ ai_client: 'ChatGPT', acquisition_source: 'chatgpt', acquisition_medium: 'ai_client' })
  })

  it('never overwrites an acquisition already on the account, and writes once', async () => {
    userData = { email: 'a@b.co', acquisition: { source: 'claude', medium: 'ai_client' } }
    await captureSignUpOnce('u1', { surface: 'web', source: { referringDomain: 'google.com' } })
    expect(writes[0]).not.toHaveProperty('acquisition')

    writes.length = 0
    expect(await captureSignUpOnce('u1', { surface: 'web', source: { referringDomain: 'bing.com' } })).toBe(false)
    expect(writes).toEqual([])
  })
})
