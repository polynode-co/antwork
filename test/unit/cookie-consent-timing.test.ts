/**
 * The cookie question's timing and persistence (`lib/cookie-consent.ts`).
 *
 * AEPD / EDPB rules this guards: the public banner waits for a first
 * interaction or 5 seconds (nothing has a cookie before an answer, so waiting
 * loses nothing), an answer is never asked again unprompted, "Cookie settings"
 * reopens it, and a "No thanks" is counted with its surface.
 */
import {
  CONSENT_DELAY_MS,
  COOKIE_SETTINGS_EVENT,
  needsConsentAnswer,
  recordConsentChoice,
  reopenCookieSettings,
  whenVisitorEngages,
  type ConsentClient,
} from '@/lib/cookie-consent'
import { EVENTS } from '@/lib/events'

type Win = Pick<Window, 'addEventListener' | 'removeEventListener' | 'dispatchEvent'>
const newTarget = () => new EventTarget() as unknown as Win

/** A PostHog stand-in that keeps its answer the way the SDK does. */
function fakeClient(initial: 'granted' | 'denied' | 'pending' = 'pending') {
  let status = initial
  const captured: Array<{ event: string; properties?: Record<string, unknown> }> = []
  const client: ConsentClient = {
    get_explicit_consent_status: () => status,
    opt_in_capturing: () => {
      status = 'granted'
    },
    opt_out_capturing: () => {
      status = 'denied'
    },
    capture: (event, properties) => {
      captured.push({ event, properties })
    },
  }
  return { client, captured }
}

describe('whenVisitorEngages', () => {
  beforeEach(() => jest.useFakeTimers())
  afterEach(() => jest.useRealTimers())

  it('waits 5 seconds when the visitor does nothing', () => {
    const onEngage = jest.fn()
    whenVisitorEngages(newTarget(), onEngage)
    jest.advanceTimersByTime(CONSENT_DELAY_MS - 1)
    expect(onEngage).not.toHaveBeenCalled()
    jest.advanceTimersByTime(1)
    expect(onEngage).toHaveBeenCalledTimes(1)
    expect(CONSENT_DELAY_MS).toBe(5000)
  })

  it.each(['scroll', 'pointerdown', 'keydown'])('fires at once on the first %s', (name) => {
    const target = newTarget()
    const onEngage = jest.fn()
    whenVisitorEngages(target, onEngage)
    target.dispatchEvent(new Event(name))
    expect(onEngage).toHaveBeenCalledTimes(1)
  })

  it('fires only once, whichever comes first', () => {
    const target = newTarget()
    const onEngage = jest.fn()
    whenVisitorEngages(target, onEngage)
    target.dispatchEvent(new Event('scroll'))
    target.dispatchEvent(new Event('keydown'))
    jest.advanceTimersByTime(CONSENT_DELAY_MS * 2)
    expect(onEngage).toHaveBeenCalledTimes(1)
  })

  it('does nothing after cleanup', () => {
    const target = newTarget()
    const onEngage = jest.fn()
    const stop = whenVisitorEngages(target, onEngage)
    stop()
    target.dispatchEvent(new Event('pointerdown'))
    jest.advanceTimersByTime(CONSENT_DELAY_MS)
    expect(onEngage).not.toHaveBeenCalled()
  })
})

describe('consent persistence', () => {
  it('asks only while there is no answer', () => {
    expect(needsConsentAnswer(fakeClient('pending').client)).toBe(true)
    expect(needsConsentAnswer(fakeClient('granted').client)).toBe(false)
    expect(needsConsentAnswer(fakeClient('denied').client)).toBe(false)
  })

  it('a "No thanks" is kept, so it is not asked again, and is still counted', () => {
    const { client, captured } = fakeClient()
    recordConsentChoice(client, false, 'banner', '/pricing')
    expect(client.get_explicit_consent_status()).toBe('denied')
    expect(needsConsentAnswer(client)).toBe(false)
    expect(captured).toEqual([
      { event: EVENTS.COOKIE_CONSENT_CHOSEN, properties: { choice: 'rejected', surface: 'banner', page: '/pricing' } },
    ])
  })

  it('an accept from the app card opts in and says so', () => {
    const { client, captured } = fakeClient()
    recordConsentChoice(client, true, 'app', '/workspace/w1/posts')
    expect(client.get_explicit_consent_status()).toBe('granted')
    expect(captured[0].properties).toEqual({ choice: 'accepted', surface: 'app', page: '/workspace/w1/posts' })
  })

  it('a later answer from Cookie settings replaces the first', () => {
    const { client } = fakeClient()
    recordConsentChoice(client, false, 'banner', '/')
    recordConsentChoice(client, true, 'banner', '/')
    expect(client.get_explicit_consent_status()).toBe('granted')
  })
})

describe('reopenCookieSettings', () => {
  it('dispatches the event the prompt listens for', () => {
    const target = newTarget()
    const heard = jest.fn()
    target.addEventListener(COOKIE_SETTINGS_EVENT, heard)
    reopenCookieSettings(target)
    expect(heard).toHaveBeenCalledTimes(1)
  })
})
