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
    expect(isConnectComingSoon('tiktok', false)).toBe(false)
    expect(isConnectComingSoon('tiktok')).toBe(false)
  })

  it('the connect route still refuses a held platform, but not a reconnect', () => {
    const route = readFileSync(join(process.cwd(), 'src/app/api/socials/tiktok/connect/route.ts'), 'utf8')
    expect(route).toContain("isConnectComingSoon('tiktok', isComingSoonExempt(userId)) && !reauthenticate")
  })

  it('the MCP and API connect links come from the one builder, which reads this list', () => {
    const builder = readFileSync(join(process.cwd(), 'src/lib/connections/connect-links.ts'), 'utf8')
    expect(builder).toContain('isConnectComingSoon(p, isComingSoonExempt(userId))')
    const server = readFileSync(join(process.cwd(), 'agent-service/app/mcp/server.py'), 'utf8')
    expect(server).not.toMatch(/^COMING_SOON_PLATFORMS/m)
  })
})
