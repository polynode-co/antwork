/**
 * #3356: on iPhone Safari some Google sign-ins end in a fresh page load, still
 * signed out, with no word about what happened. The sign-in pages now mark an
 * attempt before the popup and clear it on any outcome; a page that loads and
 * finds the mark says the attempt didn't finish and offers the next step.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import {
  UNFINISHED_ATTEMPT_WINDOW_MS,
  clearGoogleAttempt,
  googleStallsHere,
  markGoogleAttempt,
  takeUnfinishedGoogleAttempt,
} from '@/lib/google-attempt'

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8')

class MemoryStorage {
  private data = new Map<string, string>()
  getItem(k: string) { return this.data.has(k) ? this.data.get(k)! : null }
  setItem(k: string, v: string) { this.data.set(k, v) }
  removeItem(k: string) { this.data.delete(k) }
}

const g = globalThis as unknown as { window?: { localStorage: MemoryStorage } }
const KEY = 'antwork_google_attempt'

beforeEach(() => {
  g.window = { localStorage: new MemoryStorage() }
  clearGoogleAttempt()
})
afterAll(() => { delete g.window })

/** A mark left by an earlier page load (this module's own mark is ignored). */
const leftByEarlierPage = (at: number) => g.window!.localStorage.setItem(KEY, String(at))

describe('takeUnfinishedGoogleAttempt', () => {
  it('reports a mark an earlier page left, once', () => {
    leftByEarlierPage(1_000_000)
    expect(takeUnfinishedGoogleAttempt(1_006_000)).toEqual({ secondsAgo: 6, inARow: 1 })
    expect(takeUnfinishedGoogleAttempt(1_007_000)).toBeNull()
  })

  // #3409: the retry after an unfinished attempt reloaded the same way.
  it('counts unfinished attempts in a row until an outcome resets them', () => {
    leftByEarlierPage(1_000_000)
    expect(takeUnfinishedGoogleAttempt(1_007_000)?.inARow).toBe(1)
    leftByEarlierPage(1_010_000)
    expect(takeUnfinishedGoogleAttempt(1_017_000)?.inARow).toBe(2)
    leftByEarlierPage(1_020_000)
    expect(takeUnfinishedGoogleAttempt(1_027_000)?.inARow).toBe(3)
    clearGoogleAttempt()
    leftByEarlierPage(1_030_000)
    expect(takeUnfinishedGoogleAttempt(1_037_000)?.inARow).toBe(1)
  })

  it('starts the count over after the window', () => {
    leftByEarlierPage(1_000_000)
    takeUnfinishedGoogleAttempt(1_007_000)
    const later = 1_007_000 + UNFINISHED_ATTEMPT_WINDOW_MS + 1
    leftByEarlierPage(later - 5_000)
    expect(takeUnfinishedGoogleAttempt(later)?.inARow).toBe(1)
  })

  it('says nothing when the attempt had an outcome', () => {
    markGoogleAttempt(1_000_000)
    clearGoogleAttempt()
    expect(takeUnfinishedGoogleAttempt(1_006_000)).toBeNull()
  })

  it('does not call its own page load\'s attempt, still in flight, unfinished', () => {
    markGoogleAttempt(1_000_000)
    expect(takeUnfinishedGoogleAttempt(1_006_000)).toBeNull()
    expect(g.window!.localStorage.getItem(KEY)).toBe('1000000')
  })

  it('drops a mark older than the window, or from the future, or unreadable', () => {
    leftByEarlierPage(0)
    expect(takeUnfinishedGoogleAttempt(UNFINISHED_ATTEMPT_WINDOW_MS + 1)).toBeNull()
    expect(g.window!.localStorage.getItem(KEY)).toBeNull()
    leftByEarlierPage(5_000)
    expect(takeUnfinishedGoogleAttempt(1_000)).toBeNull()
    g.window!.localStorage.setItem(KEY, 'garbage')
    expect(takeUnfinishedGoogleAttempt(1_000)).toBeNull()
  })

  it('does nothing without storage', () => {
    delete g.window
    expect(() => markGoogleAttempt()).not.toThrow()
    expect(takeUnfinishedGoogleAttempt()).toBeNull()
  })
})

describe('googleStallsHere', () => {
  const withUserAgent = (ua: string, fn: () => void) => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
    Object.defineProperty(globalThis, 'navigator', { value: { userAgent: ua }, configurable: true })
    try { fn() } finally {
      if (original) Object.defineProperty(globalThis, 'navigator', original)
      else delete (globalThis as { navigator?: unknown }).navigator
    }
  }
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
  const DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'

  it('on iPhone, stops leading with Google from the second unfinished attempt', () => {
    withUserAgent(IPHONE, () => {
      expect(googleStallsHere(1)).toBe(false)
      expect(googleStallsHere(2)).toBe(true)
      expect(googleStallsHere(3)).toBe(true)
    })
  })

  it('elsewhere keeps offering the retry', () => {
    withUserAgent(DESKTOP, () => expect(googleStallsHere(3)).toBe(false))
  })
})

describe.each([
  ['login', 'src/app/[locale]/(public)/login/page.tsx'],
  ['consent', 'src/app/[locale]/(public)/oauth/consent/consent-screen.tsx'],
])('the %s page', (_name, file) => {
  const page = read(file)

  it('marks before the popup and clears on any outcome', () => {
    expect(page).toMatch(/markGoogleAttempt\(\)[\s\S]*?await signInWithGoogle\(\)/)
    // /login guards it to the latest attempt, since a click while pending reopens the popup (#3357).
    expect(page).toMatch(/finally \{\s*(?:\/\/[^\n]*\n\s*)?(?:if \(attempt === googleAttemptRef\.current\) \{\s*)?clearGoogleAttempt\(\)/)
  })

  it('reads the mark, says so, and counts it', () => {
    expect(page).toContain('takeUnfinishedGoogleAttempt()')
    expect(page).toContain("authAnalytics.unfinished('google', unfinished.secondsAgo, unfinished.inARow)")
    expect(page).toContain('openInSafari()')
  })

  it('drops the Google retry once Google stalls here (#3409)', () => {
    expect(page).toContain('googleStallsHere(unfinished.inARow)')
    expect(page).toMatch(/&& !googleStalled\)\) && \(/)
    expect(page).toContain("('googleStalledBody')")
  })
})

it.each(['en', 'es'])('ships the copy in %s', (locale) => {
  const messages = JSON.parse(read(`src/messages/${locale}.json`))
  for (const key of ['googleUnfinishedTitle', 'googleUnfinishedBody', 'googleUnfinishedFromApp', 'googleUnfinishedOpenSafari', 'googleStalledTitle', 'googleStalledBody']) {
    expect(messages.login.magicLink[key]).toEqual(expect.any(String))
  }
  for (const key of ['googleUnfinishedBody', 'googleUnfinishedFromApp', 'googleUnfinishedOpenSafari', 'googleStalledBody']) {
    expect(messages.oauthConsent[key]).toEqual(expect.any(String))
  }
})
