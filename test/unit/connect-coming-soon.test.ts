import { readFileSync } from 'fs'
import { join } from 'path'
import { COMING_SOON_PLATFORMS, isConnectComingSoon } from '@/lib/connections/connect-intent'

/**
 * Nothing is held behind "Coming soon". The switch stays for the next
 * platform that needs it.
 */
describe('connect: coming soon', () => {
  it('holds nothing, TikTok included', () => {
    expect(COMING_SOON_PLATFORMS).toEqual([])
    expect(isConnectComingSoon('tiktok', 'someExternalUser')).toBe(false)
    expect(isConnectComingSoon('tiktok')).toBe(false)
  })

  it('the connect route still refuses a held platform, but not a reconnect', () => {
    const route = readFileSync(join(process.cwd(), 'src/app/api/socials/tiktok/connect/route.ts'), 'utf8')
    expect(route).toContain("isConnectComingSoon('tiktok', userId) && !reauthenticate")
  })

  it('the MCP connect list holds the same platforms', () => {
    const server = readFileSync(join(process.cwd(), 'agent-service/app/mcp/server.py'), 'utf8')
    const block = server.match(/^COMING_SOON_PLATFORMS[^=]*= \{([^}]*)\}/m)
    expect(block).not.toBeNull()
    const keys = [...block![1].matchAll(/^\s+"([a-z]+)":/gm)].map((m) => m[1])
    expect(keys).toEqual([...COMING_SOON_PLATFORMS])
  })
})
