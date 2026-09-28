/**
 * A background poll that stops when nobody is there.
 *
 * `subscription_context.load` ran a bare `setInterval(…, 60_000)`. A tab left
 * open on a sleeping laptop kept it going: one `client_flow_failed {reason:
 * offline}` a minute, then — once the Firebase ID token expired and its refresh
 * needed the network — one `$exception` "auth/network-request-failed" a minute.
 * Nobody was looking at that page; every one of those events described the lid
 * being shut.
 *
 * So a tick does nothing while the tab is hidden or the browser reports itself
 * offline, the poll comes back with one immediate run when either condition
 * clears, and consecutive failures stretch the gap (base, 2x, 4x … up to
 * `maxIntervalMs`) instead of retrying at full speed into the same wall.
 */
export type PollOutcome = 'ok' | 'failed' | 'skipped'

export interface BackgroundPollerOptions {
  intervalMs: number
  maxIntervalMs: number
  /** One poll. Resolve 'failed' to back off; 'skipped' leaves the streak as is. */
  run: () => Promise<PollOutcome>
}

export interface BackgroundPoller {
  stop: () => void
  /** Consecutive failed runs, for callers that report once per streak. */
  failureStreak: () => number
}

function isAway(): boolean {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return true
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  return false
}

export function nextDelay(intervalMs: number, maxIntervalMs: number, failures: number): number {
  if (failures <= 0) return intervalMs
  return Math.min(maxIntervalMs, intervalMs * 2 ** failures)
}

export function startBackgroundPoller({
  intervalMs,
  maxIntervalMs,
  run,
}: BackgroundPollerOptions): BackgroundPoller {
  let failures = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  let stopped = false
  let running = false

  const schedule = () => {
    if (stopped) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(tick, nextDelay(intervalMs, maxIntervalMs, failures))
  }

  const tick = async () => {
    timer = null
    if (stopped) return
    // Away: stop ticking entirely. `resume` restarts on visible/online.
    if (isAway() || running) return
    running = true
    try {
      const outcome = await run()
      if (outcome === 'ok') failures = 0
      else if (outcome === 'failed') failures += 1
    } finally {
      running = false
    }
    schedule()
  }

  const resume = () => {
    if (stopped || isAway()) return
    if (timer) clearTimeout(timer)
    timer = null
    void tick()
  }

  const hasWindow = typeof window !== 'undefined'
  if (hasWindow) {
    window.addEventListener('online', resume)
    document.addEventListener('visibilitychange', resume)
  }
  schedule()

  return {
    stop: () => {
      stopped = true
      if (timer) clearTimeout(timer)
      if (hasWindow) {
        window.removeEventListener('online', resume)
        document.removeEventListener('visibilitychange', resume)
      }
    },
    failureStreak: () => failures,
  }
}
