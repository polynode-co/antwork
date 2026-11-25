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
    expect(takeUnfinishedGoogleAttempt(1_006_000)).toEqual({ secondsAgo: 6 })
    expect(takeUnfinishedGoogleAttempt(1_007_000)).toBeNull()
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

describe.each([
  ['login', 'src/app/[locale]/(public)/login/page.tsx'],
  ['consent', 'src/app/[locale]/(public)/oauth/consent/page.tsx'],
])('the %s page', (_name, file) => {
  const page = read(file)

  it('marks before the popup and clears on any outcome', () => {
    expect(page).toMatch(/markGoogleAttempt\(\)[\s\S]*?await signInWithGoogle\(\)/)
    // /login guards it to the latest attempt, since a click while pending reopens the popup (#3357).
    expect(page).toMatch(/finally \{\s*(?:\/\/[^\n]*\n\s*)?(?:if \(attempt === googleAttemptRef\.current\) \{\s*)?clearGoogleAttempt\(\)/)
  })

  it('reads the mark, says so, and counts it', () => {
    expect(page).toContain('takeUnfinishedGoogleAttempt()')
    expect(page).toContain("authAnalytics.unfinished('google', unfinished.secondsAgo)")
    expect(page).toContain('openInSafari()')
  })
})

it.each(['en', 'es'])('ships the copy in %s', (locale) => {
  const messages = JSON.parse(read(`src/messages/${locale}.json`))
  for (const key of ['googleUnfinishedTitle', 'googleUnfinishedBody', 'googleUnfinishedFromApp', 'googleUnfinishedOpenSafari']) {
    expect(messages.login.magicLink[key]).toEqual(expect.any(String))
  }
  for (const key of ['googleUnfinishedBody', 'googleUnfinishedFromApp', 'googleUnfinishedOpenSafari']) {
    expect(messages.oauthConsent[key]).toEqual(expect.any(String))
  }
})
