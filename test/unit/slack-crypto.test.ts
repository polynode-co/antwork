/**
 * Slack's request signatures (every click and /antwork) and the sealing of
 * bot tokens, webhook URLs and the install's state.
 */
import { createHmac } from 'node:crypto'
import { openInstallState, openSlackSecret, sealInstallState, sealSlackSecret, verifySlackSignature } from '@/lib/slack/crypto'

const SECRET = 'signing-secret'
const sign = (ts: number, body: string, secret = SECRET) =>
  'v0=' + createHmac('sha256', secret).update(`v0:${ts}:${body}`).digest('hex')

describe('verifySlackSignature', () => {
  const now = 1_800_000_000_000
  const ts = Math.floor(now / 1000)
  const body = 'payload=%7B%22type%22%3A%22block_actions%22%7D'

  it('accepts a request Slack signed in the last five minutes', () => {
    expect(verifySlackSignature(SECRET, { timestamp: String(ts), signature: sign(ts, body), body }, now)).toBe(true)
  })

  it('refuses another secret, a changed body, or a missing header', () => {
    expect(verifySlackSignature(SECRET, { timestamp: String(ts), signature: sign(ts, body, 'other'), body }, now)).toBe(false)
    expect(verifySlackSignature(SECRET, { timestamp: String(ts), signature: sign(ts, body), body: body + 'x' }, now)).toBe(false)
    expect(verifySlackSignature(SECRET, { timestamp: String(ts), signature: null, body }, now)).toBe(false)
    expect(verifySlackSignature(SECRET, { timestamp: null, signature: sign(ts, body), body }, now)).toBe(false)
  })

  it('refuses a replay older than five minutes', () => {
    const old = ts - 301
    expect(verifySlackSignature(SECRET, { timestamp: String(old), signature: sign(old, body), body }, now)).toBe(false)
  })

  it('refuses everything when no signing secret is configured', () => {
    expect(verifySlackSignature('', { timestamp: String(ts), signature: sign(ts, body, ''), body }, now)).toBe(false)
  })
})

describe('sealing', () => {
  const previous = process.env.MCP_CONNECT_SECRET
  beforeEach(() => {
    process.env.MCP_CONNECT_SECRET = 'test-connect-secret'
  })
  afterAll(() => {
    process.env.MCP_CONNECT_SECRET = previous
  })

  it('round-trips a bot token, and a tampered value does not open', () => {
    const sealed = sealSlackSecret('xoxb-123')!
    expect(sealed).not.toContain('xoxb')
    expect(openSlackSecret(sealed)).toBe('xoxb-123')
    expect(openSlackSecret(sealed.slice(0, -2) + 'AA')).toBeNull()
  })

  it('fails closed without MCP_CONNECT_SECRET', () => {
    delete process.env.MCP_CONNECT_SECRET
    expect(sealSlackSecret('xoxb-123')).toBeNull()
  })

  it('an install state opens for 15 minutes, then expires', () => {
    const now = 1_800_000_000_000
    const state = sealInstallState({ workspaceId: 'ws1', userId: 'u1' }, now)!
    expect(openInstallState(state, now + 60_000)).toEqual({ workspaceId: 'ws1', userId: 'u1', exp: now + 15 * 60_000 })
    expect(openInstallState(state, now + 16 * 60_000)).toBe('expired')
    expect(openInstallState('nonsense', now)).toBe('invalid')
  })

  it('a sealed token is not a valid install state (domain-separated keys)', () => {
    const token = sealSlackSecret(JSON.stringify({ w: 'ws1', u: 'u1', exp: Date.now() + 60_000 }))
    expect(openInstallState(token)).toBe('invalid')
  })
})
