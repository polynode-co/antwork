/**
 * The signup's channel survives PostHog loading after the first paint (#3355).
 *
 * PostHog used to load with the page, so it saw the landing URL and the
 * referrer at its first capture and stored them as the browser's first touch:
 * `$initial_referring_domain`, `$initial_utm_*`, `$initial_current_url`, which
 * `readSignupContext` sends with the signup and the server puts on `sign_up`.
 * It now loads once the page has been shown, so a visitor can land from an AI
 * answer with UTM tags, click "Start" and be on /login before the SDK arrives.
 *
 * This runs the real posthog-js against a fake browser through exactly that
 * visit and checks every place the channel is read from: the signup body
 * before PostHog loads, the landing pageview it captures late, PostHog's own
 * first touch, and the signup body once the visitor has accepted the cookie.
 */
/* eslint-disable @typescript-eslint/no-require-imports */
import type { PostHog } from 'posthog-js'
import { __resetPostHogReadyForTests, markPostHogReady, whenPostHogReady } from '@/lib/posthog-ready'
import { capturePageview, keepLandingAsInitialTouch, pageviewNow } from '@/lib/posthog-lazy'

const LANDING =
  'https://antwork.io/es/automate/claude/youtube?utm_source=chatgpt.com&utm_medium=referral&utm_campaign=ai-answer&utm_content=hero'
const REFERRER = 'https://chatgpt.com/'
const LANDED_AT = new Date('2026-11-25T10:00:00.000Z')

// A browser just complete enough for posthog-js: the URL can change under it,
// the way a client-side navigation changes it.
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
  document: {
    referrer: REFERRER,
    cookie: '',
    title: 'Antwork',
    readyState: 'complete',
    visibilityState: 'visible',
    addEventListener() {},
    removeEventListener() {},
    // posthog-js parses URLs with an <a>: `a.href = url; a.host`.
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
}
const saved = new Map<string, PropertyDescriptor | undefined>()

beforeAll(() => {
  // posthog-js arms flush and session intervals at init; real ones would keep
  // Jest from exiting.
  jest.useFakeTimers()
  for (const [key, value] of Object.entries({ ...browser, navigator: { userAgent: 'Mozilla/5.0 (iPhone) Mobile Safari/604.1', language: 'es-ES' } })) {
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

const landingChannel = {
  referringDomain: 'chatgpt.com',
  landingUrl: LANDING,
  utmSource: 'chatgpt.com',
  utmMedium: 'referral',
  utmCampaign: 'ai-answer',
  utmContent: 'hero',
}

it('records the landing page, UTMs and referrer on the signup when PostHog loads after the visitor moved on', () => {
  __resetPostHogReadyForTests()
  const signup = require('@/lib/signup-context') as typeof import('@/lib/signup-context')

  // Landing: the provider's mount effect and the first route effect.
  signup.captureFirstTouch()
  const landingView = { ...pageviewNow(), timestamp: LANDED_AT }
  whenPostHogReady((posthog) => capturePageview(posthog, landingView))

  // "Start", before the SDK has arrived.
  currentHref = 'https://antwork.io/es/login'

  // 1. A signup now, with no PostHog at all: this page load's own first touch.
  expect(signup.readSignupContext()).toMatchObject(landingChannel)
  expect(signup.readLastTouch()).toMatchObject(landingChannel)
  expect(signup.readAnonymousDistinctId()).toBeUndefined()

  // 2. The SDK arrives and initializes the way posthog-provider.tsx does it.
  const sent: Array<{ event: string; timestamp?: Date; properties: Record<string, unknown>; $set_once?: Record<string, unknown> }> = []
  const posthog = require('posthog-js').default as PostHog
  posthog.init('phc_test', {
    api_host: 'https://u.antwork.io',
    persistence: 'memory',
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    disable_session_recording: true,
    advanced_disable_flags: true,
    person_profiles: 'always',
    before_send: (event) => {
      if (event) sent.push(event as (typeof sent)[number])
      return null // nothing leaves the test
    },
    loaded: () => {
      keepLandingAsInitialTouch(posthog, { url: signup.readLandingUrl()!, referrer: REFERRER }, location.href)
      markPostHogReady(posthog)
    },
  })

  // The landing pageview, captured late, as the visitor saw it.
  const pageview = sent.find((e) => e.event === '$pageview')
  expect(pageview?.timestamp).toEqual(LANDED_AT)
  expect(pageview?.properties).toMatchObject({
    $current_url: LANDING,
    $pathname: '/es/automate/claude/youtube',
    $referrer: REFERRER,
    utm_source: 'chatgpt.com',
    utm_medium: 'referral',
    utm_campaign: 'ai-answer',
  })
  // The person's first touch, sent with it.
  expect(pageview?.$set_once).toMatchObject({
    $initial_current_url: LANDING,
    $initial_referrer: REFERRER,
    $initial_utm_source: 'chatgpt.com',
    $initial_utm_campaign: 'ai-answer',
  })

  // 3. The visitor accepts the cookie and signs up: PostHog's stored first
  // touch is the landing page, not /login.
  posthog.opt_in_capturing({ captureEventName: false })
  expect(posthog.get_explicit_consent_status()).toBe('granted')
  expect(signup.readSignupContext()).toMatchObject(landingChannel)
  expect(signup.readAnonymousDistinctId()).toEqual(posthog.get_distinct_id())
})
