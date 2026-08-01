import type { Instrumentation } from 'next'

/**
 * Runs once per server process, before any request.
 *
 * Narrow on purpose: this catches only what escapes everything else and takes
 * the process down. Request-scoped errors are handled by `onRequestError` below.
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

/**
 * Every server-side error Next catches, in one place.
 *
 * This is the reason the app moved to Next 15. Next catches whatever a route
 * handler or server component throws and turns it into a 500 without the error
 * ever reaching the process-level handlers above — so before this hook existed,
 * a defect in any of the 69 route handlers was invisible unless that specific
 * handler had been wrapped by hand. Three had been. Sixty-six had not.
 *
 * The scope is `route.app` / `route.pages` rather than the path, deliberately:
 * the path belongs in properties, and folding it into the grouping key would
 * give every dynamic URL its own issue and scatter one bug across hundreds.
 */
export const onRequestError: Instrumentation.onRequestError = async (
  err,
  request,
  context
) => {
  const { reportServerError } = await import('@/lib/server-error-reporting')

  await reportServerError(err, `route.${context.routerKind.toLowerCase()}`, {
    path: request.path,
    method: request.method,
    routeType: context.routeType,
    routePath: context.routePath,
    renderSource: context.renderSource,
  })
}
