import {
  classifyAutomation,
  trafficTypeOf,
  type AutomationInputs,
  type BrowserShape,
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

  it('flags automation tools that name themselves in the user agent', () => {
    const cases: Array<[string, string]> = [
      ['Mozilla/5.0 (X11; Linux x86_64) Headless/1.0', 'ua:headless'],
      ['Mozilla/5.0 (Unknown; Linux x86_64) AppleWebKit/538.1 PhantomJS/2.1.1 Safari/538.1', 'ua:phantomjs'],
      ['Mozilla/5.0 Puppeteer/24.0', 'ua:puppeteer'],
      ['Mozilla/5.0 Playwright/1.50', 'ua:playwright'],
    ]
    for (const [userAgent, reason] of cases) {
      expect(classifyAutomation({ ...human, userAgent })).toEqual({ isAutomated: true, reason })
    }
  })
})

/**
 * The browser-shape rules (#3397): a crawler driving a real browser with a
 * desktop Chrome user agent, which `$virt_is_bot` and every check above passed.
 * Each rule is a state real desktop Chrome cannot be in; the "stays human"
 * cases below are what keeps it that way.
 */
describe('classifyAutomation, browser shape', () => {
  const linuxChrome =
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36'

  /** What real desktop Chrome reports, PDF viewer on. */
  const realChrome: BrowserShape = {
    hasChromeObject: true,
    pluginCount: 5,
    pdfViewerEnabled: true,
    languageCount: 2,
    outerWidth: 1448,
    outerHeight: 900,
    innerWidth: 1448,
    visible: true,
  }
  const chrome = (shape: Partial<BrowserShape>, userAgent = linuxChrome): AutomationInputs => ({
    ...human,
    userAgent,
    shape: { ...realChrome, ...shape },
  })

  it('flags a desktop Chrome user agent without window.chrome', () => {
    expect(classifyAutomation(chrome({ hasChromeObject: false }))).toEqual({
      isAutomated: true,
      reason: 'shape:no-window-chrome',
    })
  })

  it('flags desktop Chrome reporting no languages', () => {
    expect(classifyAutomation(chrome({ languageCount: 0 }))).toEqual({
      isAutomated: true,
      reason: 'shape:no-languages',
    })
  })

  it('flags desktop Chrome with the PDF viewer on and no plugins', () => {
    expect(classifyAutomation(chrome({ pluginCount: 0 }))).toEqual({
      isAutomated: true,
      reason: 'shape:no-plugins',
    })
  })

  it('flags a zero-size outer window around a visible page', () => {
    expect(classifyAutomation(chrome({ outerWidth: 0, outerHeight: 0 }))).toEqual({
      isAutomated: true,
      reason: 'shape:zero-outer-size',
    })
  })

  it('keeps the stronger signals first', () => {
    expect(classifyAutomation({ ...chrome({ hasChromeObject: false }), webdriver: true }).reason).toBe(
      'webdriver'
    )
  })

  it('leaves real desktop Chrome on Linux, macOS and Windows human, at any screen size', () => {
    const userAgents = [
      linuxChrome,
      human.userAgent,
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36 Edg/150.0.0.0',
    ]
    for (const userAgent of userAgents) {
      for (const outerWidth of [1280, 1448, 1920, 3840]) {
        expect(classifyAutomation(chrome({ outerWidth, innerWidth: outerWidth }, userAgent))).toEqual({
          isAutomated: false,
          reason: null,
        })
      }
    }
  })

  it('does not flag Chrome set to download PDFs, whose plugin list is empty by spec', () => {
    expect(classifyAutomation(chrome({ pluginCount: 0, pdfViewerEnabled: false })).isAutomated).toBe(false)
  })

  it('does not flag a hidden page with a zero-size window (prerender, minimised)', () => {
    expect(
      classifyAutomation(chrome({ outerWidth: 0, outerHeight: 0, visible: false })).isAutomated
    ).toBe(false)
  })

  it('skips a check whose API the browser does not have', () => {
    expect(
      classifyAutomation({
        ...human,
        userAgent: linuxChrome,
        shape: { hasChromeObject: true, pluginCount: 0 },
      }).isAutomated
    ).toBe(false)
  })

  it('never applies the Chrome rules to Safari, Firefox or mobile browsers', () => {
    // None of these has window.chrome or the PDF plugins, and the in-app
    // browsers people open our links from are Android WebViews.
    const bare: BrowserShape = {
      hasChromeObject: false,
      pluginCount: 0,
      pdfViewerEnabled: true,
      languageCount: 1,
      outerWidth: 390,
      outerHeight: 844,
      innerWidth: 390,
      visible: true,
    }
    const userAgents = [
      // macOS Safari
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15',
      // iPhone Safari
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5.2 Mobile/15E148 Safari/604.1',
      // Chrome on iOS
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/157.0.0.0 Mobile/15E148 Safari/604.1',
      // Firefox on Linux
      'Mozilla/5.0 (X11; Linux x86_64; rv:153.0) Gecko/20100101 Firefox/153.0',
      // Android Chrome
      'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Mobile Safari/537.36',
      // Instagram's in-app browser (an Android WebView)
      'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/157.0.0.0 Mobile Safari/537.36 Instagram 400.0.0.0',
      // Android tablet Chrome, whose UA drops "Mobile"
      'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36',
    ]
    for (const userAgent of userAgents) {
      expect(classifyAutomation({ ...human, userAgent, shape: bare })).toEqual({
        isAutomated: false,
        reason: null,
      })
    }
  })
})

describe('trafficTypeOf', () => {
  it('maps the classification onto bot and human', () => {
    expect(trafficTypeOf({ isAutomated: true, reason: 'webdriver' })).toBe('bot')
    expect(trafficTypeOf({ isAutomated: false, reason: null })).toBe('human')
  })
})
