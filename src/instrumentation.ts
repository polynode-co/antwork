/**
 * Next.js instrumentation hook. Runs once per server process, before any request.
 *
 * Scope is deliberately narrow: this catches errors that escape everything else
 * and take the process down. Next catches errors thrown inside route handlers
 * and server components itself and turns them into a 500, so those never arrive
 * here — they need `withErrorReporting` from `@/lib/server-error-reporting`.
 *
 * (Next 15 adds an `onRequestError` export that does catch them centrally. This
 * app is on 14.2, where that hook does not exist. When it moves to 15, replace
 * the per-route wrappers with `onRequestError` rather than keeping both.)
 */
export async function register() {
  // Also runs in the edge runtime, where `process.on` is not available.
  if (process.env.NEXT_RUNTIME !== 'nodejs') {
    return
  }

  const { reportServerError } = await import('@/lib/server-error-reporting')

  process.on('uncaughtException', (error) => {
    // Awaiting is not an option in this handler — the process is going down.
    // `flushAt: 1` means the send is already in flight, which is the best that
    // can be done here.
    void reportServerError(error, 'process.uncaught_exception', { fatal: true })
  })

  process.on('unhandledRejection', (reason) => {
    void reportServerError(reason, 'process.unhandled_rejection', { fatal: false })
  })
}
