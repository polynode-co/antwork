/**
 * PostHog loads after the page has painted (#3355). What a late load must not
 * lose: the pageview's moment, URL and campaign, and the landing page as the
 * browser's first touch. (When it loads: after-first-paint.test.ts.)
 */
import { capturePageview, keepLandingAsInitialTouch } from '@/lib/posthog-lazy'

describe('capturePageview', () => {
  it('captures the URL, campaign and moment the visitor saw, not where they are when the SDK arrives', () => {
    const capture = jest.fn()
    const seenAt = new Date('2026-11-25T10:00:00.000Z')
    const url = 'https://antwork.io/automate/claude/youtube?utm_source=chatgpt.com&utm_medium=referral&gclid=abc&tab=2'
    capturePageview({ capture }, { url, pathname: '/automate/claude/youtube', timestamp: seenAt })
    expect(capture).toHaveBeenCalledWith(
      '$pageview',
      {
        $current_url: url,
        $pathname: '/automate/claude/youtube',
        utm_source: 'chatgpt.com',
        utm_medium: 'referral',
        gclid: 'abc',
      },
      { timestamp: seenAt }
    )
  })

  it('adds no campaign keys a URL does not carry', () => {
    const capture = jest.fn()
    capturePageview({ capture }, { url: 'https://antwork.io/pricing', pathname: '/pricing', timestamp: new Date() })
    expect(Object.keys(capture.mock.calls[0][1])).toEqual(['$current_url', '$pathname'])
  })
})

describe('keepLandingAsInitialTouch', () => {
  const landing = { url: 'https://antwork.io/automate/claude/youtube?utm_source=chatgpt.com', referrer: 'https://chatgpt.com/' }

  it('stores the landing page as the first touch when the visitor has moved on', () => {
    const register_once = jest.fn()
    keepLandingAsInitialTouch({ persistence: { register_once } as never }, landing, 'https://antwork.io/login')
    expect(register_once).toHaveBeenCalledWith(
      { $initial_person_info: { r: 'https://chatgpt.com/', u: landing.url } },
      undefined
    )
  })

  it('records a visit with no referrer as direct, as PostHog does', () => {
    const register_once = jest.fn()
    keepLandingAsInitialTouch({ persistence: { register_once } as never }, { ...landing, referrer: '' }, 'https://antwork.io/login')
    expect(register_once.mock.calls[0][0].$initial_person_info.r).toBe('$direct')
  })

  it('leaves it to PostHog while the visitor is still on the landing page', () => {
    const register_once = jest.fn()
    keepLandingAsInitialTouch({ persistence: { register_once } as never }, landing, landing.url)
    keepLandingAsInitialTouch({ persistence: { register_once } as never }, null, 'https://antwork.io/login')
    expect(register_once).not.toHaveBeenCalled()
  })
})
