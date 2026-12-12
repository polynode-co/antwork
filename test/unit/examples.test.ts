/**
 * The examples in `examples/` stay runnable: the REST script against a local
 * stand-in for the API, the shell script in dry-run mode on a throwaway repo,
 * the Python agent parsed, and no real-looking key anywhere in them.
 * `npm run type-check` covers the REST script's types (the root tsconfig
 * includes it).
 */
import { execFile, execFileSync } from 'child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'fs'
import { createServer, type IncomingMessage, type Server } from 'http'
import type { AddressInfo } from 'net'
import { tmpdir } from 'os'
import { join } from 'path'
import { promisify } from 'util'

const run = promisify(execFile)
const EXAMPLES = join(__dirname, '..', '..', 'examples')

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? filesUnder(path) : [path]
  })
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let body = ''
    req.on('data', (chunk) => (body += chunk))
    req.on('end', () => resolve(body))
  })
}

describe('examples/rest-api', () => {
  let server: Server
  let url: string
  const seen: { method?: string; path?: string; auth?: string; body?: unknown }[] = []

  beforeAll(async () => {
    server = createServer(async (req, res) => {
      const body = await readBody(req)
      seen.push({ method: req.method, path: req.url, auth: req.headers.authorization, body: body ? JSON.parse(body) : undefined })
      res.setHeader('Content-Type', 'application/json')
      if (req.method === 'GET' && req.url === '/api/v1/accounts') {
        res.end(
          JSON.stringify({
            object: 'list',
            accounts: [
              { object: 'account', id: 'acc_off', workspaceId: 'ws_1', platform: 'x', name: 'Off', active: false, tokenHealth: 'expired' },
              { object: 'account', id: 'acc_li', workspaceId: 'ws_1', platform: 'linkedin', name: 'Test Co', active: true, tokenHealth: 'ok' },
            ],
          }),
        )
        return
      }
      if (req.method === 'POST' && req.url === '/api/v1/posts') {
        res.statusCode = 202
        res.end(
          JSON.stringify({
            object: 'post_batch',
            campaignId: null,
            posts: [
              {
                object: 'post_result',
                id: 'post_1',
                accountId: 'acc_li',
                platform: 'linkedin',
                status: 'accepted',
                reason: null,
                message: null,
                readiness: null,
                editUrl: 'https://example.test/compose/post_1',
                settingsUrl: null,
              },
            ],
          }),
        )
        return
      }
      res.statusCode = 404
      res.end(JSON.stringify({ error: { type: 'invalid_request_error', code: 'not_found', message: 'No such route' } }))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`
  })

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

  it('lists accounts and saves a draft on the first active one, never a publish', async () => {
    seen.length = 0
    const { stdout } = await run(process.execPath, ['draft-post.ts'], {
      cwd: join(EXAMPLES, 'rest-api'),
      env: { ...process.env, ANTWORK_API_KEY: 'ak_test_example', ANTWORK_API_URL: url },
    })
    expect(stdout).toContain('Draft saved for linkedin: https://example.test/compose/post_1')
    expect(seen.map((r) => `${r.method} ${r.path}`)).toEqual(['GET /api/v1/accounts', 'POST /api/v1/posts'])
    expect(seen.every((r) => r.auth === 'Bearer ak_test_example')).toBe(true)
    expect(seen[1].body).toEqual({ accounts: ['acc_li'], text: expect.any(String), draft: true })
  })

  it('refuses to start without a key, and calls nothing', async () => {
    seen.length = 0
    const env: NodeJS.ProcessEnv = { ...process.env, ANTWORK_API_URL: url }
    delete env.ANTWORK_API_KEY
    await expect(run(process.execPath, ['draft-post.ts'], { cwd: join(EXAMPLES, 'rest-api'), env })).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringContaining('Set ANTWORK_API_KEY'),
    })
    expect(seen).toEqual([])
  })
})

describe('examples/post-what-shipped', () => {
  const script = join(EXAMPLES, 'post-what-shipped', 'post-what-shipped.sh')

  it('builds the prompt from the commits, and allows no tool that sends a post', () => {
    const repo = mkdtempSync(join(tmpdir(), 'antwork-example-'))
    try {
      const git = (...args: string[]) =>
        execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: repo })
      git('init', '-q')
      git('commit', '-q', '--allow-empty', '-m', 'feat: dark mode for the docs')
      const out = execFileSync('bash', [script, '1 day ago', 'bluesky'], { cwd: repo, env: { ...process.env, DRY_RUN: '1' } }).toString()
      expect(out).toContain('- feat: dark mode for the docs')
      expect(out).toContain('Write one bluesky post')
    } finally {
      rmSync(repo, { recursive: true, force: true })
    }
    const allowed = readFileSync(script, 'utf8').match(/--allowedTools "([^"]+)"/)?.[1].split(',')
    expect(allowed).toEqual(['mcp__antwork__list_social_accounts', 'mcp__antwork__get_post_context', 'mcp__antwork__create_post'])
  })
})

describe('examples/openai-agents-mcp', () => {
  const agent = join(EXAMPLES, 'openai-agents-mcp', 'agent.py')

  it('is valid Python', () => {
    expect(() =>
      execFileSync('python3', ['-I', '-c', 'import ast, sys; ast.parse(open(sys.argv[1]).read())', agent]),
    ).not.toThrow()
  })

  it('lets the agent draft only', () => {
    const allowed = readFileSync(agent, 'utf8').match(/^ALLOWED_TOOLS = (\[.*\])$/m)?.[1]
    expect(JSON.parse(allowed ?? 'null')).toEqual(['list_social_accounts', 'get_post_context', 'create_post'])
  })
})

describe('examples hold no keys', () => {
  it.each(filesUnder(EXAMPLES).map((f) => [f.slice(EXAMPLES.length + 1), f]))('%s', (_name, file) => {
    const text = readFileSync(file, 'utf8')
    // Placeholders (`ak_...`, `sk-...`) and the test's own `ak_test_example` are fine.
    expect(text).not.toMatch(/\bak_(?!test_example\b)[A-Za-z0-9]{6,}/)
    expect(text).not.toMatch(/\bsk-[A-Za-z0-9_-]{12,}/)
  })
})
