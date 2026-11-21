import fs from 'node:fs'
import path from 'node:path'

/**
 * The one-connect-at-a-time guard on Connections lets go again.
 *
 * On mobile a provider link can open the network's own app, so the page never
 * unloads and no bfcache `pageshow` fires: on 2026-11-17 "Connect Instagram"
 * stayed dead (four taps and a rage click) until a reload.
 *
 * While it holds, the panel's Connect button shows it (disabled, spinner):
 * with no feedback between the click and the provider's page, people clicked
 * again and PostHog filed dead clicks (#3198).
 */
const TAB = fs.readFileSync(path.join(process.cwd(), 'src/components/workspace/socials-tab.tsx'), 'utf8')
const PANEL = fs.readFileSync(path.join(process.cwd(), 'src/components/connections/add-network-panel.tsx'), 'utf8')

describe('the connect in-flight guard', () => {
  it('clears when the page is visible again', () => {
    expect(TAB).toMatch(/visibilitychange[\s\S]{0,40}onVisible/)
    expect(TAB).toMatch(/document\.visibilityState === 'visible'\) \{\s*connectInFlightRef\.current = false;\s*setConnectingPlatform\(null\);/)
  })

  it('and on a timer after the navigation starts', () => {
    expect(TAB).toMatch(/window\.location\.href = url\.toString\(\);[\s\S]{0,200}setTimeout\(endConnect, CONNECT_IN_FLIGHT_MS\)/)
    expect(TAB).toMatch(/const endConnect = \(\) => \{\s*connectInFlightRef\.current = false;\s*setConnectingPlatform\(null\);/)
  })

  it('is shown on the Connect button until the redirect', () => {
    expect(TAB).toMatch(/connectInFlightRef\.current = true;\s*setConnectingPlatform\(platform\);/)
    expect(TAB).toMatch(/connecting=\{connectingPlatform === selectedPlatform\}/)
    expect(PANEL).toMatch(/disabled=\{limitReached \|\| comingSoon \|\| connecting\}/)
    expect(PANEL).toMatch(/connecting \? \(\s*<Loader2 [^>]*animate-spin/)
  })
})
