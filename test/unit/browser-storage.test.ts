import { readFileSync } from 'fs'
import { join } from 'path'
import { localStorageLost, localStore } from '@/lib/browser-storage'

// WebKit answers `window.localStorage` with null after `window.close()`, even
// when iOS Safari keeps the tab (#3625); blocked storage throws instead.
function withWindow(localStorage: () => unknown, run: () => void) {
  const g = globalThis as { window?: unknown }
  const before = g.window
  g.window = Object.defineProperty({}, 'localStorage', { get: localStorage })
  try {
    run()
  } finally {
    g.window = before
  }
}

describe('browser storage', () => {
  const store = { getItem: () => 'x' }

  it('hands over a working store', () => {
    withWindow(() => store, () => {
      expect(localStore()).toBe(store)
      expect(localStorageLost()).toBe(false)
    })
  })

  it("reads WebKit's null after window.close() as lost", () => {
    withWindow(() => null, () => {
      expect(localStore()).toBeNull()
      expect(localStorageLost()).toBe(true)
    })
  })

  it('reads storage blocked from the start as absent, not lost', () => {
    withWindow(() => { throw new Error('SecurityError') }, () => {
      expect(localStore()).toBeNull()
      expect(localStorageLost()).toBe(false)
    })
  })

  it('has no store on the server', () => {
    expect(localStore()).toBeNull()
    expect(localStorageLost()).toBe(false)
  })
})

describe('where storage can vanish', () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

  it('the consent page swaps a refused close without storage for a reload card', () => {
    const page = read('src/app/[locale]/(public)/oauth/consent/consent-screen.tsx')
    const notNow = page.slice(page.indexOf('const handleNotNow = '), page.indexOf('// Swap to the restart screen'))
    expect(notNow).toContain('setStorageLost(localStorageLost())')
    expect(page).toContain('if (storageLost) {')
    expect(page).toContain('window.location.reload()')
    for (const locale of ['en', 'es']) {
      const m = JSON.parse(read(`src/messages/${locale}.json`)).oauthConsent
      expect(m.closedChangedMind?.length).toBeGreaterThan(0)
      expect(m.closedContinueHere?.length).toBeGreaterThan(0)
    }
  })

  it('a sent magic link never fails on remembering its address', () => {
    const ctx = read('src/components/auth/auth-context.tsx')
    expect(ctx).not.toMatch(/window\.localStorage\.(get|set|remove)Item\(EMAIL_FOR_SIGNIN_KEY/)
  })
})
