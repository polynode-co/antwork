import { spawn } from 'child_process'
import { readFileSync, readdirSync } from 'fs'
import { join } from 'path'

/**
 * Ctrl+C on `npm run dev:full` must return the prompt.
 *
 * It did not, and the cause was not the obvious one. Every launcher DID exit —
 * node has no SIGINT handler, so it dies the moment the terminal signals the
 * foreground process group. The grandchild did not: `uv run uvicorn --reload`
 * outlived its wrapper and went on holding the stdout pipe `concurrently`
 * reads, and `concurrently` waits for those streams to END, not merely for the
 * processes it spawned to exit. One orphan on one pipe held the whole run open.
 *
 * The behavioural cases below spawn real processes, because the failure is a
 * process-lifetime one and a source assertion cannot see it. They run in about
 * a second between them.
 */

const ROOT = process.cwd()
const HELPER = join(ROOT, 'scripts/lib/child-shutdown.js')

/** A child that ignores every polite signal, like uvicorn's reloader mid-handshake. */
const STUBBORN = "process.on('SIGINT',()=>{});process.on('SIGTERM',()=>{});setInterval(()=>{},1000)"

/**
 * Run a wrapper, signal it, and report how long it took to die.
 *
 * Signals the process GROUP, which is what a terminal does on Ctrl+C — an
 * earlier version of this signalled the wrapper alone and reported the bug
 * fixed while it was still there.
 */
function runAndSignal(source: string, signal: NodeJS.Signals = 'SIGINT') {
  return new Promise<{ ms: number; code: number | null; childPid: number | null }>((resolve, reject) => {
    const child = spawn(process.execPath, ['-e', source], {
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    })
    const started = Date.now()
    const timeout = setTimeout(() => {
      try {
        process.kill(-child.pid!, 'SIGKILL')
      } catch {
        /* already gone */
      }
      reject(new Error('wrapper did not exit within 8s'))
    }, 8000)

    // The wrapper prints its child's pid, so a test can check afterwards that
    // the grandchild really went — the whole point of the fix.
    let childPid: number | null = null
    child.stdout.once('data', (chunk: Buffer) => {
      const match = /child:(\d+)/.exec(chunk.toString())
      childPid = match ? Number(match[1]) : null
      // Only signal once the wrapper has its own child up.
      setTimeout(() => {
        try {
          process.kill(-child.pid!, signal)
        } catch {
          /* already gone */
        }
      }, 100)
    })

    child.on('exit', (code) => {
      clearTimeout(timeout)
      resolve({ ms: Date.now() - started, code, childPid })
    })
  })
}

const supervisedWrapper = (graceMs: number) => `
  const { spawn } = require('child_process')
  const { superviseChild } = require(${JSON.stringify(HELPER)})
  const child = spawn(process.execPath, ['-e', ${JSON.stringify(STUBBORN)}], {
    stdio: 'inherit',
    detached: true,
  })
  superviseChild(child, { name: 'stubborn', detached: true, graceMs: ${graceMs} })
  console.log('child:' + child.pid)
`

describe('dev launcher shutdown', () => {
  jest.setTimeout(20000)

  it('kills a child that ignores the signal, rather than waiting forever', async () => {
    const { ms } = await runAndSignal(supervisedWrapper(600))
    // Without the escalation this never returns at all.
    expect(ms).toBeLessThan(5000)
  })

  it('leaves nothing behind holding the pipe', async () => {
    // THE ACTUAL BUG. The old wrapper exited fine; what hung `concurrently` was
    // the grandchild it left holding the stdout pipe. So the assertion has to
    // be about the grandchild, by pid — not about the wrapper's exit code.
    const { childPid } = await runAndSignal(supervisedWrapper(400))
    expect(childPid).toBeGreaterThan(0)

    // Give the kill a moment to be reaped, then ask the kernel directly.
    await new Promise((resolve) => setTimeout(resolve, 300))
    const alive = () => {
      try {
        process.kill(childPid!, 0)
        return true
      } catch {
        return false
      }
    }
    expect(alive()).toBe(false)
  })

  it('exits as soon as a well-behaved child does, without waiting out the timer', async () => {
    const polite = `
      const { spawn } = require('child_process')
      const { superviseChild } = require(${JSON.stringify(HELPER)})
      const child = spawn(process.execPath, ['-e', "process.on('SIGINT',()=>process.exit(0));setInterval(()=>{},1000)"], {
        stdio: 'inherit',
        detached: true,
      })
      superviseChild(child, { name: 'polite', detached: true, graceMs: 5000 })
      console.log('child:' + child.pid)
    `
    const { ms } = await runAndSignal(polite)
    // The grace period is 5s. Waiting it out would mean the escalation timer is
    // driving the exit rather than the child actually leaving.
    expect(ms).toBeLessThan(3000)
  })

  it('answers SIGTERM too, which is how a supervisor asks', async () => {
    const { ms } = await runAndSignal(supervisedWrapper(600), 'SIGTERM')
    expect(ms).toBeLessThan(5000)
  })
})

describe('every dev launcher supervises its child', () => {
  // A new launcher copied from an old one is exactly how this reappears.
  const LAUNCHERS = readdirSync(join(ROOT, 'scripts'))
    .filter((file) => /^(start-|stripe-listener)/.test(file) && file.endsWith('.js'))
    .map((file) => [file, readFileSync(join(ROOT, 'scripts', file), 'utf8')] as const)

  it('finds them', () => {
    expect(LAUNCHERS.length).toBeGreaterThanOrEqual(4)
  })

  it.each(LAUNCHERS.map(([name, source]) => [name, source]))(
    '%s hands its child to superviseChild',
    (_name, source) => {
      expect(source).toContain('superviseChild(')
    }
  )

  it.each(LAUNCHERS.map(([name, source]) => [name, source]))(
    '%s does not exit on its own while the child may still be running',
    (_name, source) => {
      // The shape that orphaned uvicorn: react to the child's exit, or to a
      // signal, by calling `process.exit` directly. `superviseChild` owns that
      // now, and it waits.
      const stripped = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
      expect(stripped).not.toMatch(/on\('exit',\s*\(code\)\s*=>\s*process\.exit/)
      expect(stripped).not.toMatch(/process\.on\('SIG(INT|TERM)'/)
    }
  )

  it('does not reach for --kill-others, which would kill the run on success', () => {
    // `dev:full`'s OPEN command opens a browser tab and exits 0 by design.
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
    for (const [name, script] of Object.entries(pkg.scripts as Record<string, string>)) {
      if (!name.startsWith('dev')) continue
      expect(`${name}: ${script}`).not.toContain('--kill-others')
    }
  })
})
