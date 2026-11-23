import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readExpiredConnectState, signConnectState, verifyConnectState } from '@/lib/socials/oauth-state'

/**
 * An Instagram login that took 25 minutes came back to a refused state and a
 * generic failure, filed as an `$exception` (prd, 2026-10-11). The state now
 * lives 30 minutes, and an expired one is told apart from a forged one so the
 * user is sent back to their Connections with a reason.
 */
describe('connect state expiry', () => {
  const realNow = Date.now
  beforeAll(() => {
    process.env.MCP_CONNECT_SECRET = 'test-secret'
  })
  afterEach(() => {
    Date.now = realNow
  })

  const signAt = (ms: number) => {
    Date.now = () => ms
    return signConnectState({ workspaceId: 'ws1', userId: 'u1' })!
  }

  it('honours a state for 30 minutes', () => {
    const t0 = 1_800_000_000_000
    const state = signAt(t0)
    Date.now = () => t0 + 29 * 60 * 1000
    expect(verifyConnectState(state)).toMatchObject({ workspaceId: 'ws1', userId: 'u1' })
    expect(readExpiredConnectState(state)).toBeNull()
  })

  it('refuses an expired state but can still say whose it was', () => {
    const t0 = 1_800_000_000_000
    const state = signAt(t0)
    Date.now = () => t0 + 31 * 60 * 1000
    expect(verifyConnectState(state)).toBeNull()
    expect(readExpiredConnectState(state)).toEqual({ workspaceId: 'ws1', userId: 'u1' })
  })

  it('never reads a tampered state, expired or not', () => {
    const t0 = 1_800_000_000_000
    const state = signAt(t0)
    const tampered = state.slice(0, -2) + (state.endsWith('A') ? 'BB' : 'AA')
    Date.now = () => t0 + 31 * 60 * 1000
    expect(verifyConnectState(tampered)).toBeNull()
    expect(readExpiredConnectState(tampered)).toBeNull()
  })

  it('every callback answers a bad state the same way, and none files an exception for it', () => {
    for (const p of ['facebook', 'instagram', 'linkedin', 'pinterest', 'threads', 'tiktok', 'x', 'youtube']) {
      const source = readFileSync(join(process.cwd(), `src/app/api/socials/${p}/callback/route.ts`), 'utf8')
      // Facebook also passes the split's arm (#3255).
      expect(source).toMatch(new RegExp(`return respondToBadConnectState\\('${p}', state(, loginTypeOfState\\(state\\))?\\)`))
      expect(source).not.toContain("throw new Error('Invalid state data')")
    }
  })
})
