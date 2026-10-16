import { readFileSync } from 'fs'
import { join } from 'path'
import { COMING_SOON_PLATFORMS, isConnectComingSoon } from '@/lib/connections/connect-intent'

/**
 * An unaudited TikTok client has every public post
 * refused, so new connects are held behind "Coming soon"; the
 * founder and the test account can still connect to test.
 */
describe('TikTok connect: coming soon', () => {
  it('holds TikTok and nothing else', () => {
    expect(COMING_SOON_PLATFORMS).toEqual(['tiktok'])
    expect(isConnectComingSoon('tiktok', 'someExternalUser')).toBe(true)
    expect(isConnectComingSoon('tiktok')).toBe(true)
    expect(isConnectComingSoon('instagram', 'someExternalUser')).toBe(false)
  })

  it('lets the test account through', () => {
    expect(isConnectComingSoon('tiktok', 'RedactedUid03000000000000000')).toBe(false)
  })

  it('the connect route refuses a new connect but not a reconnect', () => {
    const route = readFileSync(join(process.cwd(), 'src/app/api/socials/tiktok/connect/route.ts'), 'utf8')
    expect(route).toContain("isConnectComingSoon('tiktok', userId) && !reauthenticate")
    expect(route).toContain("code: 'tiktok_coming_soon'")
  })

  it('the MCP connect list holds the same platforms', () => {
    const server = readFileSync(join(process.cwd(), 'agent-service/app/mcp/server.py'), 'utf8')
    const block = server.match(/^COMING_SOON_PLATFORMS = \{([\s\S]*?)^\}/m)
    expect(block).not.toBeNull()
    const keys = [...block![1].matchAll(/^\s+"([a-z]+)":/gm)].map((m) => m[1])
    expect(keys).toEqual([...COMING_SOON_PLATFORMS])
  })
})
