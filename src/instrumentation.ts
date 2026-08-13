import type { Instrumentation } from 'next'

/**
 * Runs once per server process, before any request.
 *
 * Narrow on purpose: this catches only what escapes everything else and takes
 * the process down. Request-scoped errors are handled by `onRequestError` below.
 */
export async function register() {
  // Also runs in the edge runtime, where `process.on` is not available. The
  // handlers live in a separate module so the edge bundle never contains the
  // call at all — the guard alone silences execution but not the bundler
  // warning. See instrumentation-node.ts.
  if (process.env.NEXT_RUNTIME !== 'nodejs') {
    return
  }

  const { registerProcessErrorHandlers } = await import('./instrumentation-node')
  await registerProcessErrorHandlers()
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

  // `routerKind` is "App Router" / "Pages Router", so a bare `toLowerCase()`
  // produced `route.app router` — a grouping key with a space in it, and not the
  // one this comment claimed. Take the first word.
  const kind = context.routerKind.split(' ')[0].toLowerCase()

  await reportServerError(err, `route.${kind}`, {
    // Automatic grouping, explicitly. `reportServerError` otherwise defaults the
    // fingerprint to the scope — and the scope here is `route.app` for every
    // thrown route error in the app, so defaulting would merge every unrelated
    // route bug into a single issue. PostHog's own grouping splits them by
    // exception type and frames, which is what this surface needs.
    $exception_fingerprint: undefined,
    path: request.path,
    method: request.method,
    routeType: context.routeType,
    routePath: context.routePath,
    renderSource: context.renderSource,
  })
}
