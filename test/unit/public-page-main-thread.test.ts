/**
 * What a public page runs on a phone's main thread besides its own content
 * (#3746): Firebase's popup helper only where there is a Google popup button,
 * and analytics captured after the tap's frame, not inside it.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { startsPopupHelper } from '@/lib/popup-sign-in-routes'

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

describe('startsPopupHelper', () => {
  it('is on for the pages with a Google popup button, in either locale', () => {
    for (const path of ['/login', '/es/login', '/en/login', '/oauth/consent', '/es/oauth/consent', '/login/']) {
      expect(startsPopupHelper(path)).toBe(true)
    }
  })

  it('is off on marketing pages and the app', () => {
    for (const path of ['/', '/es', '/automate/claude/linkedin', '/blog/some-post', '/compare/antwork-vs-buffer', '/home', '/loginx', '/oauth']) {
      expect(startsPopupHelper(path)).toBe(false)
    }
  })

  it('covers every page that calls signInWithGoogle', () => {
    // A new Google popup button elsewhere still works (the call passes the
    // resolver), but loses the warm start on a phone: add its route here.
    expect(read('src/app/[locale]/(public)/login/page.tsx')).toContain('signInWithGoogle')
    expect(read('src/app/[locale]/(public)/oauth/consent/consent-screen.tsx')).toContain('signInWithGoogle')
  })
})

describe('Firebase Auth wiring', () => {
  const firebaseAuth = read('src/lib/firebase-auth.ts')
  const googleSignIn = read('src/lib/google-sign-in.ts')

  it('gives the popup resolver at init only on the sign-in pages', () => {
    expect(firebaseAuth).toMatch(/startsPopupHelper\(window\.location\.pathname\)\s*\?\s*\{ popupRedirectResolver: browserPopupRedirectResolver \}/)
    expect(firebaseAuth).not.toMatch(/^\s*popupRedirectResolver: browserPopupRedirectResolver,\s*$/m)
  })

  it('passes the resolver with the popup call, so the button works on any page', () => {
    expect(googleSignIn).toContain('signInWithPopup(auth, provider, browserPopupRedirectResolver)')
    expect(googleSignIn).toContain('signInWithRedirect(auth, provider, browserPopupRedirectResolver)')
  })
})

describe('One Tap', () => {
  it('loads Google’s script after load and idle, never from a tap', () => {
    const source = read('src/components/auth/google-one-tap.tsx')
    expect(source).toContain('afterLoadIdle(load)')
    expect(source).not.toContain('afterFirstPaint(')
    expect(source).not.toContain('onFirstInteraction(')
  })
})

describe('trackEvent', () => {
  const capture = jest.fn()

  beforeAll(() => {
    ;(globalThis as { window?: unknown }).window = globalThis
  })
  afterAll(() => {
    delete (globalThis as { window?: unknown }).window
  })
  beforeEach(() => {
    jest.useFakeTimers()
    jest.resetModules()
    capture.mockReset()
    jest.doMock('@/lib/config', () => ({
      getConfig: () => ({ environment: 'prd', analytics: { posthog: { apiKey: 'k', host: 'h' } } }),
    }))
    jest.doMock('@/lib/posthog-ready', () => ({
      whenPostHogReady: (fn: (posthog: unknown) => void) => fn({ capture }),
    }))
  })
  afterEach(() => jest.useRealTimers())

  it('captures after the caller has returned, in call order, with the time of the call', async () => {
    const { trackEvent } = await import('@/lib/analytics')
    const { EVENTS } = await import('@/lib/events')
    const before = Date.now()
    trackEvent(EVENTS.AI_CONNECT_ATTEMPTED, { n: 1 })
    trackEvent(EVENTS.AI_CONNECT_ATTEMPTED, { n: 2 })
    expect(capture).not.toHaveBeenCalled()

    jest.advanceTimersByTime(200)
    expect(capture.mock.calls.map((c) => c[1])).toEqual([{ n: 1 }, { n: 2 }])
    const stamped = (capture.mock.calls[0][2] as { timestamp: Date }).timestamp.getTime()
    expect(stamped).toBeGreaterThanOrEqual(before)
    expect(stamped).toBeLessThan(before + 200)
  })
})
