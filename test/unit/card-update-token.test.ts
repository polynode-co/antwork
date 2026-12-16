/**
 * The no-sign-in card link (`billing/card-update-token.ts`): what the token
 * allows, how long, and that nothing else verifies as one.
 *
 * `agent-service/tests/fixtures/card_update_token_fixture.json` was minted by
 * Python `mint_card_update_token` (the MCP `billingNotice`); here TypeScript
 * mints the same bytes and verifies them, so a link from either side opens.
 */
import fs from 'fs'
import path from 'path'
import {
  cardUpdateExpiry,
  cardUpdateUrl,
  mintCardUpdateToken,
  verifyCardUpdateToken,
} from '@/lib/billing/card-update-token'
import { mintConnectToken, verifyMcpConnectToken } from '@/lib/mcp-connect-token'
import { mintConnectTicket } from '@/lib/socials/connect-ticket'

const FIXTURE = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../../agent-service/tests/fixtures/card_update_token_fixture.json'), 'utf8')
) as { secret: string; cases: Array<{ name: string; uid: string; exp: number; token: string }> }

const DAY = 86_400_000
const NOW = Date.parse('2026-12-12T09:00:00Z')
const SECRET = 'test-secret'

const ORIGINAL_SECRET = process.env.MCP_CONNECT_SECRET
beforeEach(() => {
  process.env.MCP_CONNECT_SECRET = SECRET
})
afterAll(() => {
  if (ORIGINAL_SECRET === undefined) delete process.env.MCP_CONNECT_SECRET
  else process.env.MCP_CONNECT_SECRET = ORIGINAL_SECRET
})

describe.each(FIXTURE.cases)('fixture $name', (c) => {
  it('mints in TypeScript exactly the token Python minted, and verifies it', () => {
    expect(mintCardUpdateToken(c.uid, c.exp, FIXTURE.secret)).toBe(c.token)
    expect(verifyCardUpdateToken(c.token, (c.exp - 60) * 1000, FIXTURE.secret)).toEqual({ uid: c.uid, exp: c.exp })
  })
})

describe('scope and expiry', () => {
  it('carries only the user and the expiry', () => {
    const token = mintCardUpdateToken('u1', 2_000_000_000)!
    const payload = JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString('utf8'))
    expect(payload).toEqual({ uid: 'u1', exp: 2_000_000_000 })
  })

  it('lasts two weeks past the grace end, while Stripe still retries, and at least a day', () => {
    const graceEnd = NOW + 5 * DAY
    expect(cardUpdateExpiry(graceEnd, NOW)).toBe((graceEnd + 14 * DAY) / 1000)
    // A link minted after the grace ended still works for a day.
    expect(cardUpdateExpiry(NOW - 20 * DAY, NOW)).toBe((NOW + DAY) / 1000)
    // No stamp yet: a full grace from now, plus the margin.
    expect(cardUpdateExpiry(null, NOW)).toBe((NOW + 21 * DAY) / 1000)
  })

  it('stops working at its expiry', () => {
    const exp = Math.floor(NOW / 1000) + 3600
    const token = mintCardUpdateToken('u1', exp)!
    expect(verifyCardUpdateToken(token, NOW)).toEqual({ uid: 'u1', exp })
    expect(verifyCardUpdateToken(token, exp * 1000)).toBeNull()
    expect(verifyCardUpdateToken(token, exp * 1000 + DAY)).toBeNull()
  })

  it('builds the public link on the redirect route', () => {
    const url = new URL(cardUpdateUrl('u1', NOW + 5 * DAY, NOW, { baseUrl: 'https://antwork.io/' })!)
    expect(url.origin + url.pathname).toBe('https://antwork.io/api/billing/update-card')
    expect(verifyCardUpdateToken(url.searchParams.get('t'), NOW)?.uid).toBe('u1')
  })

  it('has no link without a secret', () => {
    delete process.env.MCP_CONNECT_SECRET
    expect(mintCardUpdateToken('u1', 2_000_000_000)).toBeNull()
    expect(cardUpdateUrl('u1', NOW, NOW)).toBeNull()
    expect(verifyCardUpdateToken(FIXTURE.cases[0].token, NOW)).toBeNull()
  })
})

describe('forgery', () => {
  const exp = Math.floor(NOW / 1000) + 3600
  const good = () => mintCardUpdateToken('u1', exp)!

  it('rejects a token signed with another secret', () => {
    expect(verifyCardUpdateToken(mintCardUpdateToken('u1', exp, 'other-secret'), NOW)).toBeNull()
  })

  it('rejects a payload changed to another user or a later expiry', () => {
    const [, sig] = good().split('.')
    for (const claims of [{ uid: 'u2', exp }, { uid: 'u1', exp: exp + 86_400 * 365 }]) {
      const payload = Buffer.from(JSON.stringify(claims)).toString('base64url')
      expect(verifyCardUpdateToken(`${payload}.${sig}`, NOW)).toBeNull()
    }
  })

  it('rejects garbage', () => {
    for (const raw of [null, '', '.', 'abc', 'a.', '.b', `${good()}.x`, good().slice(0, -2), 'x'.repeat(2000)]) {
      expect(verifyCardUpdateToken(raw, NOW)).toBeNull()
    }
  })

  it('is not a connect token, and a connect token or ticket is not one', () => {
    const card = good()
    expect(verifyMcpConnectToken(card)).toBeNull()
    expect(verifyCardUpdateToken(mintConnectToken('u1', 'w1', { nowMs: NOW }), NOW)).toBeNull()
    expect(verifyCardUpdateToken(mintConnectTicket('u1', 'w1', NOW), NOW)).toBeNull()
  })
})
