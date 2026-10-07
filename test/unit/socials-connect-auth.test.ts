/**
 * The two guards on a social connect:
 *
 * - `oauth-state`: the callback writes an account only for a `state` WE signed
 *   and that is still fresh. A forged or expired state verifies to null.
 * - `connect-auth`: the connect route resolves the principal from a signed MCP
 *   token or a revocation-checked Firebase ID token, never the query string,
 *   and confirms workspace membership.
 */

const SECRET = 'test-secret-value'

describe('signed oauth state', () => {
  beforeEach(() => {
    jest.resetModules()
    process.env.MCP_CONNECT_SECRET = SECRET
  })

  it('round-trips a payload we signed', async () => {
    const { signConnectState, verifyConnectState } = await import('@/lib/socials/oauth-state')
    const raw = signConnectState({ workspaceId: 'w1', userId: 'u1', onboarding: true })!
    expect(verifyConnectState(raw)).toMatchObject({ workspaceId: 'w1', userId: 'u1', onboarding: true })
  })

  it('refuses a tampered payload', async () => {
    const { signConnectState, verifyConnectState } = await import('@/lib/socials/oauth-state')
    const raw = signConnectState({ workspaceId: 'w1', userId: 'u1' })!
    const [, sig] = raw.split('.')
    const forgedPayload = Buffer.from(JSON.stringify({ workspaceId: 'victim', userId: 'victim', exp: 9e9 }))
      .toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    expect(verifyConnectState(`${forgedPayload}.${sig}`)).toBeNull()
  })

  it('refuses hand-rolled base64 JSON with no signature (the old format)', async () => {
    const { verifyConnectState } = await import('@/lib/socials/oauth-state')
    const legacy = Buffer.from(JSON.stringify({ workspaceId: 'victim', userId: 'victim' })).toString('base64')
    expect(verifyConnectState(legacy)).toBeNull()
  })

  it('refuses an expired state', async () => {
    const { signConnectState, verifyConnectState } = await import('@/lib/socials/oauth-state')
    const raw = signConnectState({ workspaceId: 'w1', userId: 'u1' })!
    const realNow = Date.now
    try {
      Date.now = () => realNow() + 16 * 60 * 1000
      expect(verifyConnectState(raw)).toBeNull()
    } finally {
      Date.now = realNow
    }
  })

  it('a signature from a different secret does not verify (no cross-env replay)', async () => {
    const { signConnectState } = await import('@/lib/socials/oauth-state')
    const raw = signConnectState({ workspaceId: 'w1', userId: 'u1' })!
    jest.resetModules()
    process.env.MCP_CONNECT_SECRET = 'a-different-secret'
    const { verifyConnectState } = await import('@/lib/socials/oauth-state')
    expect(verifyConnectState(raw)).toBeNull()
  })

  it('mints nothing when no secret is configured', async () => {
    jest.resetModules()
    delete process.env.MCP_CONNECT_SECRET
    const { signConnectState } = await import('@/lib/socials/oauth-state')
    expect(signConnectState({ workspaceId: 'w1', userId: 'u1' })).toBeNull()
  })
})

describe('resolveConnectPrincipal', () => {
  const mcp = jest.fn()
  const member = jest.fn()
  const verify = jest.fn()

  beforeEach(() => {
    jest.resetModules()
    jest.doMock('@/lib/mcp-connect-token', () => ({ verifyMcpConnectToken: mcp }))
    jest.doMock('@/lib/workspace-access', () => ({ isWorkspaceMember: member }))
    jest.doMock('@/lib/firebase-admin', () => ({ verifyIdToken: verify }))
    mcp.mockReset(); member.mockReset(); verify.mockReset()
  })

  const run = async (qs: string) => {
    const { resolveConnectPrincipal } = await import('@/lib/socials/connect-auth')
    return resolveConnectPrincipal(new URLSearchParams(qs))
  }

  it('accepts a valid MCP token for a workspace the user belongs to', async () => {
    mcp.mockReturnValue({ uid: 'u1', wid: 'w1', intent: 'social-connect', exp: 9e9 })
    member.mockResolvedValue(true)
    expect(await run('mcpToken=good')).toEqual({ ok: true, principal: { userId: 'u1', workspaceId: 'w1', surface: 'mcp' } })
    expect(verify).not.toHaveBeenCalled()
  })

  it('refuses an MCP token for a workspace the user is not in', async () => {
    mcp.mockReturnValue({ uid: 'u1', wid: 'w1', intent: 'social-connect', exp: 9e9 })
    member.mockResolvedValue(false)
    expect(await run('mcpToken=good')).toMatchObject({ ok: false, status: 403 })
  })

  it('refuses the web path with no ID token, even if userId is supplied', async () => {
    mcp.mockReturnValue(null)
    expect(await run('workspaceId=w1&userId=u1')).toMatchObject({ ok: false, status: 401 })
    expect(member).not.toHaveBeenCalled()
  })

  it('takes the uid from the verified token, not the query string', async () => {
    mcp.mockReturnValue(null)
    verify.mockResolvedValue({ uid: 'real-user' })
    member.mockResolvedValue(true)
    const res = await run('workspaceId=w1&userId=someone-else&token=abc')
    expect(res).toEqual({ ok: true, principal: { userId: 'real-user', workspaceId: 'w1', surface: 'web' } })
    expect(verify).toHaveBeenCalledWith('abc', true) // checkRevoked
  })

  it('refuses a revoked or disabled user (verifyIdToken throws)', async () => {
    mcp.mockReturnValue(null)
    verify.mockRejectedValue(new Error('auth/id-token-revoked'))
    expect(await run('workspaceId=w1&userId=u1&token=abc')).toMatchObject({ ok: false, status: 401 })
  })

  it('refuses a verified user who is not a workspace member', async () => {
    mcp.mockReturnValue(null)
    verify.mockResolvedValue({ uid: 'u1' })
    member.mockResolvedValue(false)
    expect(await run('workspaceId=w1&userId=u1&token=abc')).toMatchObject({ ok: false, status: 403 })
  })
})
