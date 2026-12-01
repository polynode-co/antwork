/**
 * A whole `jest` run that is still going after JEST_RUN_DEADLINE_MINUTES
 * (default 25) fails, instead of holding the build until Cloud Build's own
 * one-hour timeout. The full suite takes about 15 minutes on the 2-vCPU build
 * machine and under two on a laptop.
 *
 * A per-test timeout cannot catch every hang: synchronous work blocks the
 * event loop that would fire it, and a stalled machine never gets that far.
 * This timer lives in jest's parent process (globalSetup runs there), which
 * only waits on its workers (jest.config.js keeps the suite out of the parent,
 * by setting `workerIdleMemoryLimit`).
 *
 * Watch mode has no end, so it gets no deadline.
 */
const { execFileSync } = require('node:child_process')

module.exports = async (globalConfig) => {
  if (globalConfig.watch || globalConfig.watchAll) return
  const minutes = Number(process.env.JEST_RUN_DEADLINE_MINUTES) || 25
  setTimeout(() => {
    process.stderr.write(
      `\njest: the run was still going after ${minutes} minutes and was stopped. ` +
        'A test, or the machine, is stuck: run `npm test` locally to see which suite never finishes.\n'
    )
    // A worker stuck in a synchronous loop outlives its parent and keeps a
    // core busy. Best effort: a build container ends with the step anyway.
    try {
      execFileSync('pkill', ['-KILL', '-P', String(process.pid)], { stdio: 'ignore' })
    } catch {
      // No pkill, or no workers left.
    }
    process.exit(1)
  }, minutes * 60_000).unref()
}
