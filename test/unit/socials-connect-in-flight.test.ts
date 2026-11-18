import fs from 'node:fs'
import path from 'node:path'

/**
 * The one-connect-at-a-time guard on Connections lets go again.
 *
 * On mobile a provider link can open the network's own app, so the page never
 * unloads and no bfcache `pageshow` fires: on 2026-11-17 "Connect Instagram"
 * stayed dead (four taps and a rage click) until a reload.
 */
const TAB = fs.readFileSync(path.join(process.cwd(), 'src/components/workspace/socials-tab.tsx'), 'utf8')

describe('the connect in-flight guard', () => {
  it('clears when the page is visible again', () => {
    expect(TAB).toMatch(/visibilitychange[\s\S]{0,40}onVisible/)
    expect(TAB).toMatch(/document\.visibilityState === 'visible'\) connectInFlightRef\.current = false/)
  })

  it('and on a timer after the navigation starts', () => {
    expect(TAB).toMatch(/window\.location\.href = url\.toString\(\);[\s\S]{0,200}setTimeout\(\(\) => \{ connectInFlightRef\.current = false; \}, CONNECT_IN_FLIGHT_MS\)/)
  })
})
