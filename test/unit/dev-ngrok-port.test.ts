import { readFileSync } from 'fs'
import { join } from 'path'

/**
 * `dev:ngrok` must not start when port 3000 is taken.
 *
 * `next dev` moves to 3001 on a busy port and only warns. Two other processes
 * in that same command are pinned to 3000 and do not move with it — the ngrok
 * tunnel and `stripe listen --forward-to localhost:3000`. So the browser talks
 * to whatever stale server owns 3000 while the new one logs nothing on 3001,
 * and webhooks go to the stale one too.
 *
 * That cost a morning on 2026-08-27: a 500 on `/api/user/subscription` that
 * could not be reproduced, because the server being debugged was not the server
 * answering the request.
 */
const PKG = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8'))
const PREFLIGHT = readFileSync(
  join(process.cwd(), 'scripts/preflight-dev-port.js'),
  'utf8'
)

describe('dev:ngrok port preflight', () => {
  it('runs before anything is started', () => {
    const cmd: string = PKG.scripts['dev:ngrok']
    expect(cmd).toContain('preflight-dev-port.js')
    // Must gate the whole command, not run alongside it — `concurrently` would
    // start the tunnel regardless.
    expect(cmd.indexOf('preflight-dev-port.js')).toBeLessThan(cmd.indexOf('concurrently'))
    expect(cmd).toContain('preflight-dev-port.js &&')
  })

  it('checks the port the tunnel and Stripe are pinned to', () => {
    const cmd: string = PKG.scripts['dev:ngrok']
    expect(PREFLIGHT).toContain('const PORT = 3000')
    // If either of these ever moves off 3000, the preflight must move with it.
    expect(cmd).toContain('start-ngrok.js')
    const listener = readFileSync(join(process.cwd(), 'scripts/stripe-listener.js'), 'utf8')
    expect(listener).toContain('localhost:3000')
  })

  it('fails the command rather than warning', () => {
    expect(PREFLIGHT).toContain('process.exit(1)')
  })

  it('reports who holds the port instead of killing it', () => {
    // This checkout is shared by several sessions; the process on 3000 may be
    // someone else's, so the human decides.
    expect(PREFLIGHT).toContain('kill ${busy.pid}')
    expect(PREFLIGHT).not.toMatch(/execSync\(`kill/)
  })
})
