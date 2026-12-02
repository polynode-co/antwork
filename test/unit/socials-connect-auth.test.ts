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
      // Past the 30-minute lifetime (15 until 2026-10-12).
      Date.now = () => realNow() + 31 * 60 * 1000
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
    process.env.MCP_CONNECT_SECRET = 'ticket-test-secret'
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

  const ticketFor = async (uid: string, wid: string, now?: number) => {
    const { mintConnectTicket } = await import('@/lib/socials/connect-ticket')
    return mintConnectTicket(uid, wid, now) as string
  }

  it('refuses the web path with no ticket, even if userId is supplied', async () => {
    mcp.mockReturnValue(null)
    expect(await run('workspaceId=w1&userId=u1')).toMatchObject({ ok: false, status: 401 })
    expect(member).not.toHaveBeenCalled()
  })

  it('no longer accepts a raw ID token in the URL', async () => {
    mcp.mockReturnValue(null)
    verify.mockResolvedValue({ uid: 'u1' })
    member.mockResolvedValue(true)
    expect(await run('workspaceId=w1&userId=u1&token=abc')).toMatchObject({ ok: false, status: 401 })
    expect(verify).not.toHaveBeenCalled()
  })

  it('takes the uid from the signed ticket, not the query string', async () => {
    mcp.mockReturnValue(null)
    member.mockResolvedValue(true)
    const t = await ticketFor('real-user', 'w1')
    const res = await run(`workspaceId=w1&userId=someone-else&ticket=${encodeURIComponent(t)}`)
    expect(res).toEqual({ ok: true, principal: { userId: 'real-user', workspaceId: 'w1', surface: 'web' } })
  })

  it('refuses a ticket minted for another workspace', async () => {
    mcp.mockReturnValue(null)
    member.mockResolvedValue(true)
    const t = await ticketFor('u1', 'w2')
    expect(await run(`workspaceId=w1&ticket=${encodeURIComponent(t)}`)).toMatchObject({ ok: false, status: 401 })
  })

  it('refuses an expired or tampered ticket', async () => {
    mcp.mockReturnValue(null)
    member.mockResolvedValue(true)
    const old = await ticketFor('u1', 'w1', Date.now() - 3 * 60_000)
    expect(await run(`workspaceId=w1&ticket=${encodeURIComponent(old)}`)).toMatchObject({ ok: false, status: 401 })
    const t = await ticketFor('u1', 'w1')
    const [, sig] = t.split('.')
    const forged = `${Buffer.from(JSON.stringify({ uid: 'attacker', wid: 'w1', exp: 9e9 })).toString('base64url')}.${sig}`
    expect(await run(`workspaceId=w1&ticket=${encodeURIComponent(forged)}`)).toMatchObject({ ok: false, status: 401 })
  })

  it('refuses a ticket holder who has since left the workspace', async () => {
    mcp.mockReturnValue(null)
    member.mockResolvedValue(false)
    const t = await ticketFor('u1', 'w1')
    expect(await run(`workspaceId=w1&ticket=${encodeURIComponent(t)}`)).toMatchObject({ ok: false, status: 403 })
  })
})

/**
 * An MCP connect link clicked after its token expired used to answer with a
 * bare JSON "Sign-in required". It now sends the user to sign in and on to the
 * connections page with `?connect=<platform>`, where the connect they clicked
 * starts again by itself.
 */
describe('connectAuthFailureResponse', () => {
  beforeEach(() => {
    jest.resetModules()
    jest.doMock('@/lib/mcp-connect-token', () => ({ verifyMcpConnectToken: jest.fn() }))
    jest.doMock('@/lib/workspace-access', () => ({ isWorkspaceMember: jest.fn() }))
    jest.doMock('@/lib/firebase-admin', () => ({ verifyIdToken: jest.fn() }))
    process.env.APP_URL = 'https://antwork.io'
  })

  const respond = async (
    status: 400 | 401 | 403,
    qs: string,
    pathname = '/api/socials/instagram/connect'
  ) => {
    const { connectAuthFailureResponse } = await import('@/lib/socials/connect-auth')
    return connectAuthFailureResponse(
      { ok: false, status, error: 'x' },
      { pathname, searchParams: new URLSearchParams(qs) }
    )
  }

  it('sends an expired MCP link to sign-in, then restarts that platform on connections', async () => {
    const res = await respond(401, 'workspaceId=abc123&userId=u1&mcpToken=expired')
    expect(res.status).toBe(307)
    expect(res.headers.get('location')).toBe(
      'https://antwork.io/login?returnUrl=%2Fworkspace%2Fabc123%2Fconnections%3Fconnect%3Dinstagram'
    )
  })

  it('names the platform from the route it was refused on', async () => {
    for (const p of ['linkedin', 'x', 'facebook', 'threads', 'tiktok', 'youtube', 'pinterest']) {
      const res = await respond(401, 'workspaceId=abc123', `/api/socials/${p}/connect`)
      expect(res.headers.get('location')).toBe(
        `https://antwork.io/login?returnUrl=${encodeURIComponent(`/workspace/abc123/connections?connect=${p}`)}`
      )
    }
  })

  it('keeps the plain connections return when the path names no known platform', async () => {
    const res = await respond(401, 'workspaceId=abc123', '/api/socials/myspace/connect')
    expect(res.headers.get('location')).toBe(
      'https://antwork.io/login?returnUrl=%2Fworkspace%2Fabc123%2Fconnections'
    )
  })

  it('remembers a chat link as the origin, so the restarted connect still ends back in the AI', async () => {
    const fromChat = await respond(401, 'workspaceId=abc123&mcpToken=expired')
    expect(fromChat.cookies.get('antwork_connect_origin')?.value).toBe('mcp')
    const fromWeb = await respond(401, 'workspaceId=abc123&ticket=stale')
    expect(fromWeb.cookies.get('antwork_connect_origin')).toBeUndefined()
  })

  // An expired reconnect link restarts as that account's reconnect, not a new
  // connect: the account id rides along as `reconnect`.
  it('keeps the reconnect target of an expired reconnect link', async () => {
    const res = await respond(401, 'workspaceId=abc123&mcpToken=expired&reauthenticate=true&accountId=Acc_1-x')
    expect(res.headers.get('location')).toBe(
      `https://antwork.io/login?returnUrl=${encodeURIComponent('/workspace/abc123/connections?connect=instagram&reconnect=Acc_1-x')}`
    )
  })

  it('carries no reconnect target without reauthenticate, a platform, or a safe id', async () => {
    const plain = `https://antwork.io/login?returnUrl=${encodeURIComponent('/workspace/abc123/connections?connect=instagram')}`
    expect((await respond(401, 'workspaceId=abc123&accountId=acc1')).headers.get('location')).toBe(plain)
    for (const id of ['a/b', '..%2Fx', 'a%26connect%3Dx', 'https://evil.com']) {
      const res = await respond(401, `workspaceId=abc123&reauthenticate=true&accountId=${id}`)
      expect(res.headers.get('location')).toBe(plain)
    }
    const unknown = await respond(401, 'workspaceId=abc123&reauthenticate=true&accountId=acc1', '/api/socials/myspace/connect')
    expect(unknown.headers.get('location')).toBe('https://antwork.io/login?returnUrl=%2Fworkspace%2Fabc123%2Fconnections')
  })

  it('never builds a redirect from a workspace id that could carry a path or host', async () => {
    for (const wid of ['..%2F..%2Fevil', 'https://evil.com', 'a/b', 'a?b']) {
      const res = await respond(401, `workspaceId=${wid}`)
      expect(res.status).toBe(401)
      expect(res.headers.get('location')).toBeNull()
    }
  })

  it('keeps 400 and 403 as JSON, with nothing to recover to', async () => {
    expect((await respond(403, 'workspaceId=abc123')).status).toBe(403)
    expect((await respond(400, '')).status).toBe(400)
  })
})

describe('connectOriginFor', () => {
  it('keeps the chat origin through a web restart, and only when asked', async () => {
    const { connectOriginFor } = await import('@/lib/socials/connect-origin')
    expect(connectOriginFor('mcp', new URLSearchParams())).toBe('mcp')
    expect(connectOriginFor('web', new URLSearchParams('origin=mcp'))).toBe('mcp')
    expect(connectOriginFor('web', new URLSearchParams())).toBe('web')
    expect(connectOriginFor('web', new URLSearchParams('origin=evil'))).toBe('web')
  })
})
