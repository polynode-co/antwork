import { execFileSync, spawn } from 'child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'fs'
import { createRequire } from 'module'
import { tmpdir } from 'os'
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

describe('one Ctrl+C under concurrently', () => {
  jest.setTimeout(20000)

  it('is one stop, not "asked twice": the child still gets to shut down cleanly', async () => {
    // The terminal signals the group, and concurrently's tree-kill signals the
    // launcher again a moment later. Read as a second Ctrl+C, that SIGKILLed
    // the Firebase emulators halfway through their export.
    const slowToStop =
      "process.on('SIGINT',()=>setTimeout(()=>{console.log('clean');process.exit(0)},600));console.log('ready');setInterval(()=>{},1000)"
    const wrapper = `
      const { spawn } = require('child_process')
      const { superviseChild } = require(${JSON.stringify(HELPER)})
      const child = spawn(process.execPath, ['-e', ${JSON.stringify(slowToStop)}], { stdio: 'inherit', detached: true })
      superviseChild(child, { name: 'slow', detached: true, graceMs: 5000 })
    `
    const out = await new Promise<string>((resolve) => {
      const child = spawn(process.execPath, ['-e', wrapper], { stdio: ['ignore', 'pipe', 'pipe'], detached: true })
      let output = ''
      child.stdout.on('data', (chunk: Buffer) => {
        output += chunk.toString()
        if (!output.includes('ready') || output.includes('signalled')) return
        output += 'signalled'
        const signal = (pid: number) => {
          try {
            process.kill(pid, 'SIGINT')
          } catch {
            /* already gone: the expectations below say why */
          }
        }
        setTimeout(() => signal(-child.pid!), 50)
        setTimeout(() => signal(child.pid!), 250)
      })
      child.on('exit', () => resolve(output))
    })
    expect(out).toContain('clean')
    expect(out).not.toContain('killing it')
  })
})

describe('spawnOutsideTree', () => {
  jest.setTimeout(20000)
  const { spawnOutsideTree } = createRequire(__filename)(HELPER) as {
    spawnOutsideTree: (
      command: string,
      args: string[]
    ) => NodeJS.EventEmitter & { pid: number; kill: (signal: NodeJS.Signals) => boolean }
  }
  const psField = (pid: number, field: string) =>
    Number(execFileSync('ps', ['-o', `${field}=`, '-p', String(pid)]).toString().trim())

  it('is reached by neither a tree-kill nor the terminal, only by its own kill()', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'outside-tree-'))
    const started = join(dir, 'started')
    const signals = join(dir, 'signals')
    const program = `
      const fs = require('fs')
      process.on('SIGINT', () => { fs.appendFileSync(${JSON.stringify(signals)}, 'INT\\n'); setTimeout(() => process.exit(0), 200) })
      fs.writeFileSync(${JSON.stringify(started)}, String(process.pid))
      setInterval(() => {}, 1000)
    `
    const handle = spawnOutsideTree(process.execPath, ['-e', program])
    const exited = new Promise((resolve) => handle.once('exit', resolve))

    let pid = 0
    for (let i = 0; i < 100 && !pid; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50))
      if (existsSync(started)) pid = Number(readFileSync(started, 'utf8'))
    }
    expect(pid).toBeGreaterThan(0)
    await new Promise((resolve) => setTimeout(resolve, 200))

    // tree-kill walks parent pids down from the command; the terminal signals
    // the foreground process group. Neither may lead to this process.
    const ancestors: number[] = []
    for (let p = psField(pid, 'ppid'); p > 1 && ancestors.length < 50; p = psField(p, 'ppid')) ancestors.push(p)
    expect(ancestors).not.toContain(process.pid)
    expect(psField(pid, 'pgid')).not.toBe(psField(process.pid, 'pgid'))

    handle.kill('SIGINT')
    await exited
    // Exactly one SIGINT: a second one is what tells the Firebase CLI to skip its export.
    expect(readFileSync(signals, 'utf8')).toBe('INT\n')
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
