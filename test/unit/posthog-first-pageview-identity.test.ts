/**
 * Who the first pageview belongs to, now that PostHog loads after the first
 * paint (#3355).
 *
 * The pageview is queued until the SDK is ready and runs the moment it is
 * (posthog-ready.ts). Outside the consent countries the cookie goes on without
 * asking; when that opt-in waited for the cookie banner's own ready callback,
 * it ran a tick after the queued pageview, so every such visitor's first
 * pageview went out cookieless, as a visitor of its own who never joins their
 * later visits or their signup. The opt-in now happens in the SDK's `loaded`,
 * before anything is released (`applyRegionConsent`).
 *
 * This runs the provider's own init against the real posthog-js, one visit at
 * a time, and checks the identity of the first pageview in each case: outside
 * the consent countries, a consent country with no answer yet, an accepted
 * cookie and a rejected one.
 */
/* eslint-disable @typescript-eslint/no-require-imports */
import type { PostHog } from 'posthog-js'

jest.mock('@/lib/config', () => ({
  getConfig: () => ({
    analytics: { posthog: { apiKey: 'phc_test', host: 'https://u.antwork.io', uiHost: 'https://eu.posthog.com' } },
  }),
}))

const COOKIELESS = '$posthog_cookieless'
const LANDING = 'https://antwork.io/es/automate/claude/youtube?utm_source=chatgpt.com'

// A browser just complete enough for posthog-js, with a localStorage that
// outlives one visit, the way the browser's does: it holds the cookie answer
// and the persisted identity.
const stored = new Map<string, string>()
const localStorage = {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => void stored.set(key, String(value)),
  removeItem: (key: string) => void stored.delete(key),
  clear: () => stored.clear(),
  key: (index: number) => [...stored.keys()][index] ?? null,
  get length() {
    return stored.size
  },
}
let currentHref = LANDING
const location = {
  get href() {
    return currentHref
  },
  get pathname() {
    return new URL(currentHref).pathname
  },
  get search() {
    return new URL(currentHref).search
  },
  get host() {
    return new URL(currentHref).host
  },
  get hostname() {
    return new URL(currentHref).hostname
  },
  get protocol() {
    return 'https:'
  },
  get hash() {
    return ''
  },
}
const browser = {
  window: globalThis,
  location,
  localStorage,
  document: {
    referrer: 'https://chatgpt.com/',
    cookie: '',
    title: 'Antwork',
    readyState: 'complete',
    visibilityState: 'visible',
    addEventListener() {},
    removeEventListener() {},
    createElement: () => {
      let url: URL | null = null
      return {
        setAttribute() {},
        style: {},
        set href(value: string) {
          url = new URL(value)
        },
        get href() {
          return url?.href ?? ''
        },
        get host() {
          return url?.host ?? ''
        },
        get pathname() {
          return url?.pathname ?? ''
        },
        get search() {
          return url?.search ?? ''
        },
      }
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    head: { appendChild() {} },
    body: { appendChild() {} },
    documentElement: {},
  },
  screen: { width: 390, height: 844 },
  innerWidth: 390,
  innerHeight: 844,
  addEventListener() {},
  removeEventListener() {},
  navigator: { userAgent: 'Mozilla/5.0 (iPhone) Mobile Safari/604.1', language: 'es-ES' },
}
const saved = new Map<string, PropertyDescriptor | undefined>()

beforeAll(() => {
  // posthog-js arms flush and session intervals at init.
  jest.useFakeTimers()
  for (const [key, value] of Object.entries(browser)) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true })
  }
})
afterAll(() => {
  jest.clearAllTimers()
  jest.useRealTimers()
  for (const [key, descriptor] of saved) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else delete (globalThis as Record<string, unknown>)[key]
  }
})
beforeEach(() => {
  stored.clear()
  currentHref = LANDING
})

type Sent = { event: string; properties: Record<string, unknown> }

/**
 * One page load: the route's pageview is queued before the SDK arrives, then
 * the provider's init runs on a fresh SDK. Only what would leave the browser
 * is switched off (flags, replay, autocapture), and events stop at
 * `before_send`.
 */
function visit(region: { consent: boolean }) {
  const sent: Sent[] = []
  let posthog!: PostHog
  jest.isolateModules(() => {
    const ready = require('@/lib/posthog-ready') as typeof import('@/lib/posthog-ready')
    const lazy = require('@/lib/posthog-lazy') as typeof import('@/lib/posthog-lazy')
    const { initPostHog } = require('@/components/analytics/posthog-provider') as typeof import('@/components/analytics/posthog-provider')
    const view = lazy.pageviewNow()
    ready.whenPostHogReady((client) => lazy.capturePageview(client, view))

    posthog = require('posthog-js').default as PostHog
    const init = posthog.init.bind(posthog)
    jest.spyOn(posthog, 'init').mockImplementation((token, config, name) =>
      init(
        token,
        {
          ...config,
          advanced_disable_flags: true,
          disable_session_recording: true,
          autocapture: false,
          capture_dead_clicks: false,
          capture_pageleave: false,
          capture_exceptions: false,
          capture_performance: false,
          before_send: (event) => {
            if (event) sent.push(event as unknown as Sent)
            return null // nothing leaves the test
          },
        },
        name
      )
    )
    initPostHog(posthog, 'phc_test', { ...region, country: null })
  })
  const pageviews = () => sent.filter((e) => e.event === '$pageview')
  return {
    posthog,
    pageviews,
    /** A later route in the same visit. */
    navigate(href: string) {
      currentHref = href
      const lazy = require('@/lib/posthog-lazy') as typeof import('@/lib/posthog-lazy')
      lazy.capturePageview(posthog, lazy.pageviewNow())
    },
  }
}

const isCookieless = (event: Sent) => event.properties.distinct_id === COOKIELESS || event.properties.$cookieless_mode === true

describe('the first pageview’s identity', () => {
  it('outside the consent countries: persisted from the first pageview, one person across pages and visits', () => {
    const first = visit({ consent: false })
    const [landing] = first.pageviews()
    expect(first.posthog.get_explicit_consent_status()).toBe('granted')
    expect(isCookieless(landing)).toBe(false)
    const person = landing.properties.distinct_id
    expect(person).toEqual(first.posthog.get_distinct_id())
    // The opt-in no longer wipes what init registered after it.
    expect(landing.properties.surface).toBe('marketing')

    first.navigate('https://antwork.io/es/pricing')
    expect(first.pageviews()[1].properties.distinct_id).toBe(person)

    // The next visit, same browser.
    const second = visit({ consent: false })
    expect(second.pageviews()[0].properties.distinct_id).toBe(person)
  })

  it('a consent country, no answer yet: cookieless, as designed', () => {
    const { posthog, pageviews } = visit({ consent: true })
    expect(posthog.get_explicit_consent_status()).toBe('pending')
    expect(isCookieless(pageviews()[0])).toBe(true)
  })

  it('a consent country, accepted: persisted from the first pageview of every later visit, one person', () => {
    const first = visit({ consent: true })
    first.posthog.opt_in_capturing({ captureEventName: false })
    first.navigate('https://antwork.io/es/pricing')
    const person = first.pageviews()[1].properties.distinct_id
    expect(person).not.toBe(COOKIELESS)

    const second = visit({ consent: true })
    expect(second.posthog.get_explicit_consent_status()).toBe('granted')
    expect(isCookieless(second.pageviews()[0])).toBe(false)
    expect(second.pageviews()[0].properties.distinct_id).toBe(person)
  })

  it('rejected: stays cookieless, in the visit and the next', () => {
    const first = visit({ consent: true })
    first.posthog.opt_out_capturing()
    first.navigate('https://antwork.io/es/pricing')
    expect(isCookieless(first.pageviews()[1])).toBe(true)

    const second = visit({ consent: true })
    expect(second.posthog.get_explicit_consent_status()).toBe('denied')
    expect(isCookieless(second.pageviews()[0])).toBe(true)
  })

  it('a rejection is kept even where the region would not ask', () => {
    const first = visit({ consent: true })
    first.posthog.opt_out_capturing()
    const second = visit({ consent: false })
    expect(second.posthog.get_explicit_consent_status()).toBe('denied')
    expect(isCookieless(second.pageviews()[0])).toBe(true)
  })
})
