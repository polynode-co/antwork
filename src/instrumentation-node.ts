/**
 * Node-only half of `instrumentation.ts`.
 *
 * `register()` is evaluated for the edge bundle as well as the node one. The
 * `NEXT_RUNTIME` check there stops these handlers from *running* on edge, but
 * the bundler still statically sees `process.on` in the module and warns:
 *
 *   A Node.js API is used (process.on) which is not supported in the Edge Runtime.
 *
 * Keeping the calls behind a dynamic import from inside that guard means the
 * edge bundle never contains them, so the warning has nothing to fire on.
 */
export async function registerProcessErrorHandlers() {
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
