/**
 * The connect token in two languages, held to one fixture.
 *
 * `agent-service/tests/fixtures/connect_token_fixture.json` was minted by
 * Python `mint_connect_token` with a fixed secret and clock, and
 * `tests/mcp/test_connect_token_fixture.py` re-mints it on every agent run.
 * Here the TypeScript minter must produce the same bytes, and the verifier the
 * connect routes use must accept both: a Python-minted link (MCP) and a
 * TS-minted one (the REST API) are the same credential.
 */
import fs from 'fs'
import path from 'path'
import { mintConnectToken, verifyMcpConnectToken } from '@/lib/mcp-connect-token'

const FIXTURE = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../../agent-service/tests/fixtures/connect_token_fixture.json'), 'utf8'),
) as {
  secret: string
  nowSeconds: number
  cases: Array<{ name: string; uid: string; wid: string; ttlSeconds: number; token: string }>
}

const ORIGINAL_SECRET = process.env.MCP_CONNECT_SECRET
beforeAll(() => {
  process.env.MCP_CONNECT_SECRET = FIXTURE.secret
})
afterAll(() => {
  if (ORIGINAL_SECRET === undefined) delete process.env.MCP_CONNECT_SECRET
  else process.env.MCP_CONNECT_SECRET = ORIGINAL_SECRET
})

describe.each(FIXTURE.cases)('$name', (c) => {
  it('mints in TypeScript exactly the token Python minted', () => {
    // Python truncates `time.time()`; a clock 750 ms past the second must not round up.
    expect(mintConnectToken(c.uid, c.wid, { ttlSeconds: c.ttlSeconds, nowMs: FIXTURE.nowSeconds * 1000 + 750 })).toBe(c.token)
  })

  it('verifies the Python-minted token with the claims it carries', () => {
    expect(verifyMcpConnectToken(c.token)).toEqual({
      uid: c.uid,
      wid: c.wid,
      intent: 'social-connect',
      exp: FIXTURE.nowSeconds + c.ttlSeconds,
    })
  })
})

describe('the TypeScript minter on its own', () => {
  it('mints a token the verifier accepts now, and refuses once expired', () => {
    const fresh = mintConnectToken('u1', 'w1')
    expect(verifyMcpConnectToken(fresh)).toMatchObject({ uid: 'u1', wid: 'w1' })
    const stale = mintConnectToken('u1', 'w1', { nowMs: Date.now() - 3600_000 })
    expect(verifyMcpConnectToken(stale)).toBeNull()
  })

  it('refuses a token signed with another secret', () => {
    expect(verifyMcpConnectToken(mintConnectToken('u1', 'w1', { secret: 'other' }))).toBeNull()
  })

  it('throws rather than minting an unverifiable link when the secret is unset', () => {
    delete process.env.MCP_CONNECT_SECRET
    try {
      expect(() => mintConnectToken('u1', 'w1')).toThrow('MCP_CONNECT_SECRET')
    } finally {
      process.env.MCP_CONNECT_SECRET = FIXTURE.secret
    }
  })
})
