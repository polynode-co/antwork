import {
  classifyAutomation,
  type AutomationInputs,
} from '@/lib/automation-detection'

/**
 * Guards the residual bot rule.
 *
 * PostHog's `$virt_is_bot` is the primary filter and covers the known crawlers
 * retroactively. This covers what it misses, and — more importantly — covers
 * what it must NOT claim: a false positive costs
 * far more than a missed bot, so the "real browser" cases below are the point
 * of this file.
 *
 * If you loosen a check here, re-run the calibration in the plan against
 * `$virt_is_bot = false`.
 * = false` should stay in the normal daily band on prd.
 */
const human: AutomationInputs = {
  userAgent:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36',
  webdriver: false,
  presentGlobals: [],
}

describe('classifyAutomation', () => {
  it('flags navigator.webdriver above everything else', () => {
    expect(classifyAutomation({ ...human, webdriver: true })).toEqual({
      isAutomated: true,
      reason: 'webdriver',
    })
  })

  it('flags the Lighthouse mobile-emulation device', () => {
    // The exact UA of that device.
    const result = classifyAutomation({
      ...human,
      userAgent:
        'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36',
    })
    expect(result).toEqual({ isAutomated: true, reason: 'ua:moto g power' })
  })

  it('flags headless user agents', () => {
    const cases: Array<[string, string]> = [
      ['Mozilla/5.0 HeadlessChrome/150.0.0.0 Safari/537.36', 'ua:headlesschrome'],
      ['Mozilla/5.0 Chrome-Lighthouse', 'ua:chrome-lighthouse'],
    ]
    for (const [userAgent, reason] of cases) {
      expect(classifyAutomation({ ...human, userAgent })).toEqual({
        isAutomated: true,
        reason,
      })
    }
  })

  it('does not match self-declaring crawlers — they never run this code', () => {
    // A crawler that names itself in its UA does not execute JavaScript, so
    // posthog-js never loads and before_send never fires. `$virt_is_bot` covers
    // the ones that do, by IP range as well as UA. Matching them here buys
    // nothing and costs the Cubot false positive below.
    const crawlers = [
      'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      'Mozilla/5.0 (compatible; AhrefsBot/7.0)',
      'Mozilla/5.0 (compatible; Yahoo! Slurp)',
    ]
    for (const userAgent of crawlers) {
      expect(classifyAutomation({ ...human, userAgent }).isAutomated).toBe(false)
    }
  })

  it('does not mistake a Cubot phone for a bot', () => {
    // Regression test for the `bot` substring needle. CUBOT is a real Android
    // phone brand; the needle matched its user agent and nothing else useful.
    expect(
      classifyAutomation({
        ...human,
        userAgent:
          'Mozilla/5.0 (Linux; Android 12; CUBOT NOTE 20) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36',
      })
    ).toEqual({ isAutomated: false, reason: null })
  })

  it('matches user agents case-insensitively', () => {
    expect(
      classifyAutomation({ ...human, userAgent: 'Some MOTO G POWER (2022) thing' })
    ).toEqual({ isAutomated: true, reason: 'ua:moto g power' })
  })

  it('flags leftover driver globals when the user agent is clean', () => {
    expect(
      classifyAutomation({ ...human, presentGlobals: ['__selenium_unwrapped'] })
    ).toEqual({ isAutomated: true, reason: 'global:__selenium_unwrapped' })
  })

  it('leaves real browsers alone', () => {
    const realWorld = [
      // Desktop Chrome on macOS
      human.userAgent,
      // iPhone Safari
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5.2 Mobile/15E148 Safari/604.1',
      // Firefox on Windows
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:153.0) Gecko/20100101 Firefox/153.0',
      // Edge on Windows
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36 Edg/150.0.0.0',
      // Android Chrome on a phone that is NOT the Lighthouse emulation device
      'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36',
      // Desktop Linux — also the shape of some headless crawlers. Left to an
      // aggregate rule in analytics, deliberately NOT guessed at here, because
      // this is also what a real Linux user looks like.
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36',
    ]
    for (const userAgent of realWorld) {
      expect(classifyAutomation({ ...human, userAgent })).toEqual({
        isAutomated: false,
        reason: null,
      })
    }
  })

  it('treats an absent navigator.webdriver as not automated', () => {
    expect(classifyAutomation({ ...human, webdriver: undefined })).toEqual({
      isAutomated: false,
      reason: null,
    })
  })
})
