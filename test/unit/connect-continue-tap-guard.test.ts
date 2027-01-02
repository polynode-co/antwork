/**
 * The mobile connect page's "Continue to {platform}" acts once per window
 * (#3134): one person tapped it 9 times in 2 seconds and started 5 connects.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { CONNECT_TAP_WINDOW_MS, createTapGuard } from '@/lib/connections/tap-guard'

describe('createTapGuard', () => {
  it('lets the first tap act and ignores the next ones inside the window', () => {
    const guard = createTapGuard()
    const assign = jest.fn()
    const tap = (now: number) => {
      if (guard.take(now)) assign('/api/socials/facebook/connect')
    }
    for (const now of [1_000, 1_200, 1_500, 2_900, 1_000 + CONNECT_TAP_WINDOW_MS - 1]) tap(now)
    expect(assign).toHaveBeenCalledTimes(1)
  })

  it('opens again once the window has passed, so a blocked navigation can be retried', () => {
    const guard = createTapGuard(10_000)
    expect(guard.take(0)).toBe(true)
    expect(guard.take(9_999)).toBe(false)
    expect(guard.take(10_000)).toBe(true)
  })

  it('opens again at once after reset (the page back from the back/forward cache)', () => {
    const guard = createTapGuard()
    expect(guard.take(0)).toBe(true)
    guard.reset()
    expect(guard.take(1)).toBe(true)
  })

  it('waits about 10 seconds', () => {
    expect(CONNECT_TAP_WINDOW_MS).toBe(10_000)
  })
})

describe('connect page wiring', () => {
  const page = readFileSync(join(process.cwd(), 'src/app/[locale]/(public)/connect/[platform]/page.tsx'), 'utf8')

  it('passes the guard before tracking or navigating', () => {
    const body = page.slice(page.indexOf('const continueHere = () => {'), page.indexOf('const pageUrl'))
    expect(body).toMatch(/if \(!connectUrl \|\| !tapGuard\.current\.take\(\)\) return;\s*setOpening\(true\);\s*if \(!keepPages\) track\('continue'\);\s*if \(igOnIPhone\) markConnectStarted\('instagram'\);[\s\S]*window\.location\.assign\(/)
  })

  it('shows the tap took: disabled, busy, a spinner and "Opening {platform}…"', () => {
    const button = page.slice(page.indexOf('onClick={continueHere}'), page.indexOf('</RaisedButton>', page.indexOf('onClick={continueHere}')))
    expect(button).toContain('disabled={opening}')
    expect(button).toContain('aria-busy={opening}')
    expect(button).toContain('animate-spin')
    expect(button).toContain("opening ? t('opening', { platform: name }) : t('continue', { platform: name })")
  })

  it('re-enables after the window and on a back/forward-cache return', () => {
    expect(page).toMatch(/tapGuard\.current\.reset\(\);\s*setOpening\(false\);\s*\}, CONNECT_TAP_WINDOW_MS\)/)
    expect(page).toContain("window.addEventListener('pageshow', onShow)")
  })
})
