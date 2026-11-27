/**
 * When an upload should stop for a while without failing: the browser is
 * offline, or a phone has hidden the page.
 *
 * A phone suspends the requests of a page it hides (another app, a locked
 * screen), so an upload in flight dies there. On 2026-11-27 two bursts of
 * twenty and nineteen videos from one phone all failed this way (#3517), each
 * file reported as `client_flow_failed`. An upload now pauses instead: the
 * watchdog stops counting, the request is let go, and the file carries on from
 * the bytes its resumable session holds once the page is back and online.
 *
 * Desktop browsers keep a hidden tab's requests running, so there a hidden
 * page is no reason to pause; only going offline is.
 */
export type UploadPauseGate = {
  /** True while uploads should not run. */
  isPaused(): boolean
  /** Calls `listener` each time uploads should stop; returns the unsubscribe. */
  onPause(listener: () => void): () => void
  /** Calls `listener` on every pause and resume; returns the unsubscribe. */
  onChange(listener: (paused: boolean) => void): () => void
  /** Resolves once uploads may run: at once when they may already. */
  whenResumed(): Promise<void>
}

/**
 * Whether this browser suspends a hidden page's requests: a touch-first
 * device (a phone or tablet), where the page is hidden by switching apps or
 * locking the screen.
 */
export function hiddenPagesSuspendUploads(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(pointer: coarse)').matches
}

/** Resolves once the page is visible: at once if it already is. */
export function untilPageVisible(): Promise<void> {
  return new Promise<void>((resolve) => {
    if (document.visibilityState === 'visible') return resolve()
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      document.removeEventListener('visibilitychange', onVisible)
      resolve()
    }
    document.addEventListener('visibilitychange', onVisible)
  })
}

export function browserUploadPauseGate(options: { pauseWhenHidden: boolean }): UploadPauseGate {
  const isPaused = () =>
    (typeof navigator !== 'undefined' && navigator.onLine === false) ||
    (options.pauseWhenHidden && document.visibilityState === 'hidden')

  const onChange = (listener: (paused: boolean) => void) => {
    let last = isPaused()
    const check = () => {
      const now = isPaused()
      if (now === last) return
      last = now
      listener(now)
    }
    window.addEventListener('offline', check)
    window.addEventListener('online', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.removeEventListener('offline', check)
      window.removeEventListener('online', check)
      document.removeEventListener('visibilitychange', check)
    }
  }

  return {
    isPaused,
    onChange,
    onPause: (listener) => onChange((paused) => { if (paused) listener() }),
    whenResumed: () =>
      new Promise<void>((resolve) => {
        if (!isPaused()) return resolve()
        const stop = onChange((paused) => {
          if (paused) return
          stop()
          resolve()
        })
      }),
  }
}
