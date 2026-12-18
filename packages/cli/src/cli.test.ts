import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { UsageError, parseToolArgs } from './args.js'
import { mcpUrl } from './config.js'
import { formatToolHelp, formatWhoami, whoamiPayload } from './format.js'
import { ToolError, callTool } from './mcp.js'
import { LOGIN_TIMEOUT_MS, challengeFor, pkce } from './oauth.js'
import * as store from './store.js'
import { upload } from './upload.js'

describe('PKCE', () => {
  it('derives the S256 challenge from RFC 7636 Appendix B', () => {
    // The published vector. A round-trip assertion (hash it, hash it again)
    // would pass with any hash function; this only passes with SHA-256 and
    // base64url-without-padding, which is what the server verifies against.
    expect(challengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'
    )
  })

  it('generates verifiers inside the RFC 7636 character set and length', () => {
    for (let i = 0; i < 20; i++) {
      const { verifier } = pkce()
      expect(verifier).toMatch(/^[A-Za-z0-9\-._~]{43,128}$/)
    }
  })

  it('never repeats a verifier', () => {
    const seen = new Set(Array.from({ length: 50 }, () => pkce().verifier))
    expect(seen.size).toBe(50)
  })
})

describe('login timeout', () => {
  // The server's authorization code expires after 10 minutes
  // (AUTH_CODE_TTL in agent-service/app/oauth/storage.py). The listener has to
  // give up before that, or the user sits through a wait that could never have
  // succeeded and then gets an expiry error instead of a timeout one.
  const SERVER_AUTH_CODE_TTL_MS = 10 * 60 * 1000

  it('gives up before the authorization code expires server-side', () => {
    expect(LOGIN_TIMEOUT_MS).toBeLessThan(SERVER_AUTH_CODE_TTL_MS)
  })

  it('waits long enough for a human to actually sign in', () => {
    // Consent can involve a magic-link round trip through email, so anything
    // under a minute would fail people who are doing nothing wrong.
    expect(LOGIN_TIMEOUT_MS).toBeGreaterThanOrEqual(60_000)
  })
})

describe('MCP URL', () => {
  const original = process.env.ANTWORK_MCP_URL
  afterEach(() => {
    if (original === undefined) delete process.env.ANTWORK_MCP_URL
    else process.env.ANTWORK_MCP_URL = original
  })

  it('has no trailing slash by default', () => {
    delete process.env.ANTWORK_MCP_URL
    expect(mcpUrl()).toBe('https://api.antwork.io/mcp')
    expect(mcpUrl().endsWith('/')).toBe(false)
  })

  it('strips a trailing slash from an override', () => {
    // `POST /mcp/` never reaches the MCP handler: the ASGI middleware matches
    // `path != "/mcp"` by exact string, so it falls through to FastAPI and 404s.
    // A user setting the env var with a slash would otherwise get an error that
    // looks like the server is down.
    process.env.ANTWORK_MCP_URL = 'https://api-dev.antwork.io/mcp/'
    expect(mcpUrl()).toBe('https://api-dev.antwork.io/mcp')
  })

  it('strips repeated trailing slashes', () => {
    process.env.ANTWORK_MCP_URL = 'https://example.test/mcp///'
    expect(mcpUrl()).toBe('https://example.test/mcp')
  })
})

describe('tool argument parsing', () => {
  it('keeps plain values as strings', () => {
    expect(parseToolArgs(['platform=linkedin'])).toEqual({ platform: 'linkedin' })
  })

  it('splits on the first = only, so values may contain =', () => {
    expect(parseToolArgs(['text=a=b=c'])).toEqual({ text: 'a=b=c' })
  })

  it('coerces booleans and null', () => {
    expect(parseToolArgs(['draft=true', 'x=false', 'y=null'])).toEqual({
      draft: true,
      x: false,
      y: null,
    })
  })

  it('coerces numbers only when the round trip is lossless', () => {
    expect(parseToolArgs(['limit=20'])).toEqual({ limit: 20 })
    // A leading zero is a formatted id, not a number — coercing it would change
    // the value that reaches the server.
    expect(parseToolArgs(['id=0123'])).toEqual({ id: '0123' })
    // Beyond Number.MAX_SAFE_INTEGER the round trip is lossy.
    expect(parseToolArgs(['id=12345678901234567890'])).toEqual({ id: '12345678901234567890' })
  })

  it('parses JSON arrays and objects', () => {
    expect(parseToolArgs(['tags=["a","b"]'])).toEqual({ tags: ['a', 'b'] })
  })

  it('falls back to string when a brace-leading value is not JSON', () => {
    // A caption that opens with a brace is far likelier than a malformed literal.
    expect(parseToolArgs(['text={not json'])).toEqual({ text: '{not json' })
  })

  it('escapes coercion with a leading backslash', () => {
    expect(parseToolArgs(['text=\\true', 'other=\\@handle'])).toEqual({
      text: 'true',
      other: '@handle',
    })
  })

  it('rejects a pair with no =', () => {
    expect(() => parseToolArgs(['platform'])).toThrow(/key=value/)
  })

  it('rejects an empty key', () => {
    expect(() => parseToolArgs(['=value'])).toThrow(/key=value/)
  })

  // The exit code is the contract a script reads: 2 means the command line was
  // wrong, 1 means the request was refused. A plain Error lands in the generic
  // catch and exits 1, which made a typo indistinguishable from a quota.
  it('throws UsageError, so the process exits 2 rather than 1', () => {
    expect(() => parseToolArgs(['platform'])).toThrow(UsageError)
    expect(() => parseToolArgs(['=value'])).toThrow(UsageError)
  })

  it('reads and parses @file.json', () => {
    const dir = mkdtempSync(join(tmpdir(), 'antwork-cli-'))
    const file = join(dir, 'analysis.json')
    writeFileSync(file, JSON.stringify({ tone: 'direct' }))
    expect(parseToolArgs([`analysis=@${file}`])).toEqual({ analysis: { tone: 'direct' } })
  })

  it('names the file when it is not valid JSON', () => {
    const dir = mkdtempSync(join(tmpdir(), 'antwork-cli-'))
    const file = join(dir, 'broken.json')
    writeFileSync(file, '{oops')
    expect(() => parseToolArgs([`analysis=@${file}`])).toThrow(/broken\.json is not valid JSON/)
  })
})

describe('whoami rendering', () => {
  // The `account` payload `list_workspaces` in `agent-service/app/mcp/server.py`
  // returns, flattened by `whoamiPayload`. Both bugs this guards were the CLI
  // reading a shape the server does not send, so these fixtures are only
  // useful while they stay faithful to it.
  const payload = {
    userId: 'TestUid090000000000000000000',
    email: 'someone@example.com',
    displayName: 'Someone',
    plan: 'pro',
    subscriptionStatus: 'active',
    defaultWorkspaceId: 'AcmeWorkspace0000001',
    quota: {
      posts: { used: 3, limit: 20, remaining: 17, cycleEnd: '2026-10-01T00:00:00.000Z', unlimited: false },
      workspaces: { used: 1, limit: null, remaining: null, unlimited: true },
    },
  }

  const listed = {
    workspaces: [
      { id: 'w0', name: 'Other', isDefault: false },
      { id: 'AcmeWorkspace0000001', name: 'Acme', isDefault: true },
    ],
    totalCount: 2,
    defaultWorkspaceId: 'AcmeWorkspace0000001',
    account: {
      userId: payload.userId,
      email: payload.email,
      displayName: payload.displayName,
      plan: payload.plan,
      subscriptionStatus: payload.subscriptionStatus,
      quota: payload.quota,
    },
    activeWorkspace: { id: 'AcmeWorkspace0000001', name: 'Acme', switchedAt: 1 },
  }

  it('reads the account from list_workspaces and names the active workspace', () => {
    const me = whoamiPayload(listed)
    expect(me.email).toBe('someone@example.com')
    expect(me.defaultWorkspaceId).toBe('AcmeWorkspace0000001')
    expect(formatWhoami(me)).toContain('Acme')
    expect(formatWhoami(me)).toContain('3 / 20 this cycle')
  })

  it('falls back to the default workspace when none is active', () => {
    const me = whoamiPayload({ ...listed, activeWorkspace: undefined })
    expect(formatWhoami(me)).toContain('Acme')
  })

  it('shows the workspace, which is sent as defaultWorkspaceId', () => {
    // This read `me.defaultWorkspace.name`. No such field is ever sent, so the
    // line silently vanished while --help and the docs both promised it.
    expect(formatWhoami(payload)).toContain('AcmeWorkspace0000001')
  })

  it('prefers a workspace name if the tool ever grows one', () => {
    const named = { ...payload, defaultWorkspace: { id: 'w1', name: 'Acme' } }
    expect(formatWhoami(named)).toContain('Acme')
    expect(formatWhoami(named)).not.toContain('AcmeWorkspace0000001')
  })

  it('reads posts from quota.posts, not quota', () => {
    // The old code read `quota.used` / `quota.limit` — one level too shallow —
    // so both were undefined and every user saw "0 / unlimited" regardless of
    // plan or usage. It looked right only on an unlimited account at zero.
    expect(formatWhoami(payload)).toContain('3 / 20 this cycle')
  })

  it('does not report a limit as unlimited', () => {
    expect(formatWhoami(payload)).not.toContain('unlimited')
  })

  it('says no limit when the plan really is unlimited', () => {
    const unlimited = {
      ...payload,
      quota: { ...payload.quota, posts: { used: 0, limit: null, unlimited: true } },
    }
    expect(formatWhoami(unlimited)).toMatch(/no limit/)
  })

  it('refuses to report usage the server said is not real', () => {
    // `usageUnavailable` means `used` is not a count. Printing it would report
    // zero usage as fact, which is the one number a user would act on.
    const degraded = {
      ...payload,
      quota: { ...payload.quota, posts: { used: 0, limit: 20, unlimited: false, usageUnavailable: true } },
    }
    expect(formatWhoami(degraded)).toContain('usage unavailable')
    expect(formatWhoami(degraded)).not.toContain('0 / 20')
  })

  it('falls back to the user id, and omits absent fields rather than printing empties', () => {
    // The server sends "" for an absent string, which `??` does not catch.
    const sparse = { userId: 'abc', email: '', plan: '', defaultWorkspaceId: null }
    const out = formatWhoami(sparse)
    expect(out).toContain('abc')
    expect(out).toContain('unknown')
    expect(out).not.toContain('Workspace')
    expect(out).not.toContain('Posts')
  })
})

describe('tool help', () => {
  // A small hand-written schema with the shapes the server actually sends:
  // required and optional arguments, an enum and an array.
  const tool = {
    name: 'create_post',
    description: 'Create a post.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'The post text.' },
        platform: { type: 'string', enum: ['linkedin', 'x'], description: 'Where to post.' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Tags to add.' },
        draft: { type: 'boolean' },
      },
      required: ['text', 'platform'],
    },
  }

  it('prints the description and each argument with its type, requirement and description', () => {
    const out = formatToolHelp(tool)
    expect(out).toContain('create_post')
    expect(out).toContain('Create a post.')
    expect(out).toMatch(/text\s+string\s+required\s+The post text\./)
    expect(out).toMatch(/platform\s+string\s+required\s+One of: linkedin, x\. Where to post\./)
    expect(out).toMatch(/tags\s+array<string>\s+optional\s+Tags to add\./)
    expect(out).toMatch(/draft\s+boolean\s+optional/)
  })

  it('says so when a tool takes no arguments', () => {
    expect(formatToolHelp({ name: 'ping', description: 'Ping.' })).toContain('Arguments: none')
  })

  it('treats arguments as optional when the schema has no required list', () => {
    const out = formatToolHelp({ name: 'search', inputSchema: { properties: { q: { type: 'string' } } } })
    expect(out).toMatch(/q\s+string\s+optional/)
  })
})

describe('tool call failures', () => {
  const original = process.env.ANTWORK_CREDENTIALS
  const realFetch = global.fetch
  let rpcResult: unknown

  beforeEach(() => {
    const dir = mkdtempSync(join(tmpdir(), 'antwork-mcp-'))
    process.env.ANTWORK_CREDENTIALS = join(dir, 'credentials.json')
    store.save({
      clientId: 'mcp_abc',
      refreshToken: 'rt_1',
      scope: 'read write publish media',
      mcpUrl: 'https://api.antwork.io/mcp',
      updatedAt: '2026-08-24T00:00:00.000Z',
    })

    const json = (body: unknown) =>
      Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) } as Response)

    global.fetch = jest.fn((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('oauth-protected-resource')) {
        return json({ authorization_servers: ['https://api.antwork.io'] })
      }
      if (url.includes('oauth-authorization-server')) {
        return json({
          authorization_endpoint: 'https://api.antwork.io/oauth/authorize',
          token_endpoint: 'https://api.antwork.io/oauth/token',
          registration_endpoint: 'https://api.antwork.io/oauth/register',
        })
      }
      if (url.includes('/oauth/token')) return json({ access_token: 'at_1' })
      return json({ jsonrpc: '2.0', id: 1, result: rpcResult })
    }) as unknown as typeof fetch
  })

  afterEach(() => {
    global.fetch = realFetch
    if (original === undefined) delete process.env.ANTWORK_CREDENTIALS
    else process.env.ANTWORK_CREDENTIALS = original
  })

  // A tool the server has never heard of never reaches server.py, so it comes
  // back with no structuredContent and a plain-text message — the one shape
  // that carries `isError`. Nothing read that flag, so the message was returned
  // as a successful result: printed to stdout, exit 0. A mistyped tool name was
  // indistinguishable from success to any script.
  it('throws on isError with a plain-text body', async () => {
    rpcResult = { content: [{ type: 'text', text: 'Unknown tool: no_such_tool' }], isError: true }
    await expect(callTool('no_such_tool', {})).rejects.toThrow(ToolError)
    await expect(callTool('no_such_tool', {})).rejects.toThrow(/Unknown tool: no_such_tool/)
  })

  it('names the tool when isError carries no message at all', async () => {
    rpcResult = { content: [], isError: true }
    await expect(callTool('list_posts', {})).rejects.toThrow(/list_posts/)
  })

  it('still throws on the structuredContent error shape server.py returns', async () => {
    rpcResult = { structuredContent: { error: 'Post not found' } }
    await expect(callTool('get_post', { post_id: 'x' })).rejects.toThrow(/Post not found/)
  })

  it('still returns a successful payload untouched', async () => {
    rpcResult = { structuredContent: { posts: [{ id: 'p1' }] } }
    await expect(callTool('list_posts', {})).resolves.toEqual({ posts: [{ id: 'p1' }] })
  })

  // `isError` is absent on the success path, and a falsy check must not turn a
  // legitimate result into a failure.
  it('does not treat a missing isError as a failure', async () => {
    rpcResult = { content: [{ type: 'text', text: '{"ok":true}' }] }
    await expect(callTool('list_workspaces', {})).resolves.toEqual({ ok: true })
  })
})

// The store writes a bearer credential for the user's whole account, so the
// file mode is a security property, not a detail. Windows has no POSIX modes.
const describePosix = process.platform === 'win32' ? describe.skip : describe

describePosix('credential store', () => {
  const original = process.env.ANTWORK_CREDENTIALS
  let path: string

  beforeEach(() => {
    const dir = mkdtempSync(join(tmpdir(), 'antwork-store-'))
    path = join(dir, 'nested', 'credentials.json')
    process.env.ANTWORK_CREDENTIALS = path
  })

  afterEach(() => {
    if (original === undefined) delete process.env.ANTWORK_CREDENTIALS
    else process.env.ANTWORK_CREDENTIALS = original
  })

  const sample = {
    clientId: 'mcp_abc',
    refreshToken: 'rt_1',
    scope: 'read write publish media',
    mcpUrl: 'https://api.antwork.io/mcp',
    updatedAt: '2026-08-24T00:00:00.000Z',
  }

  it('round-trips, creating parent directories', () => {
    store.save(sample)
    expect(store.load()).toEqual(sample)
  })

  it('writes the file 0600', () => {
    store.save(sample)
    expect(statSync(path).mode & 0o777).toBe(0o600)
  })

  it('leaves no temp file behind', () => {
    store.save(sample)
    const contents = readFileSync(path, 'utf8')
    expect(contents).toContain('rt_1')
    expect(() => statSync(`${path}.${process.pid}.tmp`)).toThrow()
  })

  it('overwrites atomically on rotation', () => {
    // Refresh tokens rotate on every use, so this path runs constantly and a
    // torn write costs the user their session.
    store.save(sample)
    store.save({ ...sample, refreshToken: 'rt_2' })
    expect(store.load()?.refreshToken).toBe('rt_2')
    expect(statSync(path).mode & 0o777).toBe(0o600)
  })

  it('treats a missing file as simply not signed in', () => {
    expect(store.load()).toBeNull()
  })

  it('treats a corrupt file as not signed in rather than throwing', () => {
    store.save(sample)
    writeFileSync(path, 'not json at all')
    expect(store.load()).toBeNull()
  })

  it('treats a file missing the refresh token as not signed in', () => {
    store.save(sample)
    writeFileSync(path, JSON.stringify({ clientId: 'mcp_abc' }))
    expect(store.load()).toBeNull()
  })

  it('clear() removes it and is safe to call twice', () => {
    store.save(sample)
    store.clear()
    expect(store.load()).toBeNull()
    expect(() => store.clear()).not.toThrow()
  })
})

describe('upload', () => {
  const original = process.env.ANTWORK_CREDENTIALS
  const realFetch = global.fetch
  let calls: Array<{ url: string; init?: RequestInit }>
  let putResponse: { status: number; body: string }

  beforeEach(() => {
    const dir = mkdtempSync(join(tmpdir(), 'antwork-upload-'))
    process.env.ANTWORK_CREDENTIALS = join(dir, 'credentials.json')
    store.save({
      clientId: 'mcp_abc',
      refreshToken: 'rt_1',
      scope: 'read write publish media',
      mcpUrl: 'https://api.antwork.io/mcp',
      updatedAt: '2026-08-24T00:00:00.000Z',
    })
    calls = []
    putResponse = { status: 200, body: JSON.stringify({ mediaId: 'm1', attached: ['p1'] }) }
    const json = (body: unknown) =>
      Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) } as Response)
    global.fetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      calls.push({ url, init })
      if (url.includes('oauth-protected-resource')) return json({ authorization_servers: ['https://api.antwork.io'] })
      if (url.includes('oauth-authorization-server')) {
        return json({
          authorization_endpoint: 'https://api.antwork.io/oauth/authorize',
          token_endpoint: 'https://api.antwork.io/oauth/token',
          registration_endpoint: 'https://api.antwork.io/oauth/register',
        })
      }
      if (url.includes('/oauth/token')) return json({ access_token: 'at_1' })
      if (url.includes('/uploads/')) {
        return Promise.resolve({
          ok: putResponse.status < 400,
          status: putResponse.status,
          text: () => Promise.resolve(putResponse.body),
        } as Response)
      }
      return json({ jsonrpc: '2.0', id: 1, result: { structuredContent: { uploadUrl: 'https://api.antwork.io/uploads/t1', method: 'PUT' } } })
    }) as unknown as typeof fetch
  })

  afterEach(() => {
    global.fetch = realFetch
    if (original === undefined) delete process.env.ANTWORK_CREDENTIALS
    else process.env.ANTWORK_CREDENTIALS = original
  })

  it('asks for a ticket with the size and posts, then PUTs the file to it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'antwork-file-'))
    const file = join(dir, 'a.png')
    writeFileSync(file, Buffer.from([1, 2, 3, 4]))

    await expect(upload(file, ['p1'])).resolves.toEqual({ mediaId: 'm1', attached: ['p1'] })

    const rpc = calls.find((c) => c.url.endsWith('/mcp') && typeof c.init?.body === 'string' && c.init.body.includes('tools/call'))
    const sent = JSON.parse(String(rpc?.init?.body))
    expect(sent.params).toEqual({ name: 'add_media', arguments: { upload: { byte_size: 4 }, attach_to_post_ids: ['p1'] } })
    const put = calls.find((c) => c.url === 'https://api.antwork.io/uploads/t1')
    expect(put?.init?.method).toBe('PUT')
  })

  it('reports the server refusal from the PUT', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'antwork-file-'))
    const file = join(dir, 'a.txt')
    writeFileSync(file, 'hello')
    putResponse = { status: 415, body: JSON.stringify({ error: 'unsupported_type', message: 'Text files are not media.' }) }
    await expect(upload(file, [])).rejects.toThrow(/Text files are not media/)
  })

  it('refuses a missing file before calling anything', async () => {
    await expect(upload('/no/such/file.png', [])).rejects.toThrow(UsageError)
    expect(calls).toHaveLength(0)
  })
})
