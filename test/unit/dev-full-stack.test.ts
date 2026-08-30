import { readFileSync } from 'fs'
import { join } from 'path'

/**
 * `dev:full` is `dev:ngrok` plus the agent-service and its own tunnel.
 *
 * Every failure this pins is silent rather than loud, which is why they are
 * worth a test: a tunnel bound to the wrong host, an agent advertising
 * production endpoints, or a consent page POSTing to localhost all look
 * exactly like a working stack until the OAuth flow dies at a step the user
 * has already approved.
 */
const ROOT = process.cwd()
const PKG = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')

describe('dev:full', () => {
  const cmd: string = PKG.scripts['dev:full']

  it('preflights both ports before starting anything', () => {
    // `concurrently` starts every process regardless, so a busy port has to
    // fail the whole command up front, not race with it.
    expect(cmd).toContain('preflight-dev-port.js &&')
    expect(cmd).toContain('preflight-agent-port.js &&')
    expect(cmd.indexOf('preflight-agent-port.js')).toBeLessThan(cmd.indexOf('concurrently'))
  })

  it('runs the app, the agent, both tunnels and the Stripe listener', () => {
    expect(cmd).toContain('start-next-tunneled.js')
    expect(cmd).toContain('start-agent.js')
    expect(cmd).toContain('start-ngrok.js --with-agent')
    expect(cmd).toContain('stripe-listener.js')
  })

  it('leaves dev and dev:ngrok alone', () => {
    // dev is Next only; dev:ngrok is the single-tunnel path. Neither should
    // pick up the agent, which needs uv and a Python environment.
    // (Substring-matching 'agent' here is a trap: --prefix-colors contains
    // "magenta". Match the scripts by name.)
    expect(PKG.scripts['dev']).not.toContain('start-agent.js')
    expect(PKG.scripts['dev:ngrok']).not.toContain('start-agent.js')
    expect(PKG.scripts['dev:ngrok']).not.toContain('--with-agent')
    expect(PKG.scripts['dev:ngrok']).not.toContain('preflight-agent-port.js')
  })

  it('opens one ngrok session with two tunnels, not two sessions', () => {
    // ngrok allows a single agent session per authtoken; a second `ngrok http`
    // exits with ERR_NGROK_108.
    const ngrok = read('scripts/start-ngrok.js')
    expect(ngrok).toContain("'start', '--all'")
    // --config REPLACES the default file, so the user's authtoken is only kept
    // if the global path is passed alongside ours.
    expect(ngrok).toContain('globalConfigPath()')
  })

  it('cleans up both ngrok invocations between runs', () => {
    // dev:ngrok runs `ngrok http`, dev:full runs `ngrok start`. Matching only
    // the first left a live session behind and the next run hit ERR_NGROK_108.
    const kill = read('scripts/kill-ngrok.js')
    expect(kill).toContain('ngrok (http|start)')
  })

  it('gives the agent its public origin, not localhost', () => {
    // app/oauth/router.py `_get_base_url` builds the discovery document from
    // AGENT_SERVICE_URL and defaults to production, so an unset value sends
    // the MCP client to api.antwork.io instead of this machine.
    const agent = read('scripts/start-agent.js')
    expect(agent).toContain('AGENT_SERVICE_URL')
    expect(agent).toContain('NEXTJS_PUBLIC_URL')
  })

  it('points the consent page at the agent tunnel', () => {
    // NEXT_PUBLIC_* is inlined at compile time, so it has to be in the
    // environment next dev is spawned with.
    const next = read('scripts/start-next-tunneled.js')
    expect(next).toContain('NEXT_PUBLIC_AGENT_SERVICE_URL')
    expect(next).toMatch(/spawn\(\s*'next'/)
  })

  it('opens the app tunnel, not whichever ngrok returns first', () => {
    // Two tunnels are live under dev:full and ngrok orders them itself —
    // observed agent-first, which opened the agent origin and landed on
    // {"detail":"Not Found"}. The agent has no `/` route, so that 404 is
    // correct behaviour and reads exactly like a broken tunnel.
    const open = read('scripts/open-ngrok.js')
    expect(open).toContain("endsWith(':3000')")
    // Selecting by index is the bug; it must not come back. Strip comments
    // first — the one explaining this fix names `tunnels[0]` deliberately.
    const code = open.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
    expect(code).not.toMatch(/tunnels\[0\]/)
  })

  it('documents the env vars it depends on', () => {
    const example = read('.env.example')
    expect(example).toContain('AGENT_URL=')
    expect(example).toContain('AGENT_PORT=')
  })
})
