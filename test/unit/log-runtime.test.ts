/**
 * `log` must keep writing raw JSON to stderr in Node, and must not reference a
 * Node API in a way the edge bundler can see.
 *
 * This module is reachable from the EDGE bundle — `instrumentation.ts` calls
 * `onRequestError`, which imports `server-error-reporting`, which imports
 * `log`. A dynamic `import()` defers execution but not bundling. Before this,
 * `next dev` printed a "Node.js API is used (process.stderr)" warning plus
 * "Ecmascript file had an error" for the edge instrumentation on EVERY request,
 * which both buried real output and left the edge error hook in a failed module.
 */
import { readFileSync } from 'fs'
import { join } from 'path'

describe('log', () => {
  const originalEnv = process.env.NEXT_PUBLIC_ENV

  afterEach(() => {
    process.env.NEXT_PUBLIC_ENV = originalEnv
    jest.restoreAllMocks()
  })

  it('writes one JSON line to stderr, not through console', () => {
    // THE PRODUCTION PROPERTY. Cloud Run parses a JSON line on stderr into
    // queryable `jsonPayload` fields and honours its `severity`. Next patches
    // `console`, and a prefix prepended to the line would turn a structured
    // entry back into an opaque string — looking exactly like success until
    // someone queried a field.
    const stderr = jest.spyOn(process.stderr, 'write').mockReturnValue(true)
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {})

    const { log } = require('@/lib/log')
    log.info('cron finished', { job: 'metrics_refresh', event: 'cron_run_completed' })

    expect(consoleError).not.toHaveBeenCalled()
    expect(stderr).toHaveBeenCalledTimes(1)

    const line = stderr.mock.calls[0][0] as string
    expect(line.endsWith('\n')).toBe(true)
    const entry = JSON.parse(line)
    expect(entry.severity).toBe('INFO')
    expect(entry.message).toBe('cron finished')
    expect(entry.job).toBe('metrics_refresh')
  })

  it('maps each level to a Cloud Logging severity', () => {
    const stderr = jest.spyOn(process.stderr, 'write').mockReturnValue(true)
    const { log } = require('@/lib/log')

    log.info('a')
    log.warn('b')
    log.error('c')

    const severities = stderr.mock.calls.map((c) => JSON.parse(c[0] as string).severity)
    expect(severities).toEqual(['INFO', 'WARNING', 'ERROR'])
  })

  it('survives an unserialisable field instead of taking the caller down', () => {
    const stderr = jest.spyOn(process.stderr, 'write').mockReturnValue(true)
    const { log } = require('@/lib/log')

    const circular: Record<string, unknown> = {}
    circular.self = circular

    expect(() => log.error('boom', { circular })).not.toThrow()
    expect(stderr.mock.calls[0][0]).toContain('<unserialisable fields>')
  })

  it('does not expose process.stderr to the edge bundler scan', () => {
    // The guard has to be structural, not a runtime `if`. Turbopack warns on the
    // member access itself, so `process.stderr` must not appear as a plain
    // expression anywhere in this module — see `instrumentation.ts`, which keeps
    // its process handlers in a separate file for the same reason.
    const source = readFileSync(join(process.cwd(), 'src/lib/log.ts'), 'utf8')
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    expect(code).not.toMatch(/(^|[^.\w])process\s*\.\s*stderr/)
    expect(code).toContain('globalThis')
  })
})
