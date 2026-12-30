/**
 * Server start-up settings for the two Cloud Run services that run this image
 * (#3506). Called from `register()` in instrumentation, which Next awaits
 * before it handles the first request.
 *
 * What failed: on a newly started worker instance, publishes failed their
 * first attempt with `UND_ERR_CONNECT_TIMEOUT` ("timeout: 10000ms") 3 to 5 s
 * into the request. The 10 s figure is undici's, but its timer counts its own
 * ticks and only runs late on a blocked event loop, never early. The error is
 * Node's: `net.connect` tries a host's addresses in turn (IPv4, then IPv6,
 * which Cloud Run refuses at once) and gives each attempt but the last 500 ms.
 * A synchronous stall that starts while the IPv4 handshake is in flight (a
 * route's modules loading on its first request since #3481, a library's
 * first-use setup) lets that attempt's timer run before the loop sees the
 * socket connect, the IPv6 attempt is refused, and the connect fails with an
 * `AggregateError` of `ETIMEDOUT` that undici reports as its own timeout.
 */
import net from 'node:net'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import path from 'node:path'

/**
 * Per address, how long `net.connect` waits before trying the host's next
 * one. Node's default is 500 ms. 5 s outlasts a start-up stall, and still
 * leaves a second address room inside undici's 10 s connect timeout when the
 * first one really is down. In the normal case nothing waits: the first
 * address is IPv4, and it connects.
 */
export const CONNECT_ATTEMPT_TIMEOUT_MS = 5000

/** Every outbound connection of the process: `fetch`, `https`, the SDKs. */
export function lengthenConnectAttempts(): void {
  net.setDefaultAutoSelectFamilyAttemptTimeout(CONNECT_ATTEMPT_TIMEOUT_MS)
}

/**
 * The worker (`antwork-worker-run-<env>-NN`, the infrastructure
 * repo) runs this same image with the app's
 * environment, so the service name Cloud Run injects is what tells them apart.
 */
export function isWorkerService(service: string | undefined): boolean {
  return /-worker-run-/.test(service ?? '')
}

/** The routes the worker serves: Cloud Tasks' publishes, deletes and YouTube uploads, Cloud Scheduler's jobs. */
const WORKER_ROUTE_PREFIXES = ['/api/posts/publish/', '/api/posts/delete/', '/api/youtube-uploads/', '/api/cron/']

/** The worker's routes among the keys of Next's `app-paths-manifest.json`. */
export function workerRoutes(manifest: Record<string, string>): string[] {
  return Object.keys(manifest).filter(
    (route) => route.endsWith('/route') && WORKER_ROUTE_PREFIXES.some((prefix) => route.startsWith(prefix))
  )
}

/** The part of Next's `loadComponents` (next/dist/server/load-components) used here. */
type LoadComponents = (options: {
  distDir: string
  page: string
  isAppPath: boolean
  isDev: boolean
  sriEnabled: boolean
  needsManifestsForLegacyReasons: boolean
}) => Promise<{
  ComponentMod: { patchFetch?: () => void; routeModule?: { ensureUserland?: () => Promise<void> } }
}>

/**
 * Loads the worker's routes before Next takes a request, so their synchronous
 * module loading never runs beside a publish that is opening a connection.
 * Only on the worker: the app keeps loading each route on its first request
 * (#3481), where a page answers sooner that way.
 *
 * Each route is loaded the way `experimental.preloadEntriesOnStart` did
 * (`unstable_preloadEntries` in next-server.js): Next's own `loadComponents`,
 * then `patchFetch`. That alone loads only Next's wrapper of the route, so the
 * route's code is then loaded with `ensureUserland()`, which the route's first
 * request would otherwise call. That request then finds it all loaded.
 * Best effort: a route that fails here loads on its first request as before,
 * and nothing here may throw, since a throw in `register()` fails every request.
 */
export async function warmWorkerRoutes({
  service = process.env.K_SERVICE,
  distDir = path.join(/* turbopackIgnore: true */ process.cwd(), '.next'),
  loadComponents,
}: { service?: string; distDir?: string; loadComponents?: LoadComponents } = {}): Promise<void> {
  if (!isWorkerService(service)) return
  const started = Date.now()
  let routes: string[]
  try {
    routes = workerRoutes(JSON.parse(readFileSync(path.join(distDir, 'server', 'app-paths-manifest.json'), 'utf8')))
    // Resolved at run time from the server's own node_modules, not bundled.
    loadComponents ??= (
      createRequire(path.join(distDir, 'startup.js'))('next/dist/server/load-components') as {
        loadComponents: LoadComponents
      }
    ).loadComponents
  } catch (error) {
    // error-reporting: log-only — without these each route loads on its first request, as on the app
    console.warn('[startup] worker routes not preloaded', error)
    return
  }
  let loaded = 0
  for (const page of routes) {
    try {
      const { ComponentMod } = await loadComponents({
        distDir,
        page,
        isAppPath: true,
        isDev: false,
        sriEnabled: false,
        needsManifestsForLegacyReasons: false,
      })
      ComponentMod.patchFetch?.()
      // The route's own code and its imports: Next 16 evaluates these only on
      // the route's first request, through this same call.
      await ComponentMod.routeModule?.ensureUserland?.()
      loaded++
    } catch (error) {
      // error-reporting: log-only — this route loads on its first request instead, where a real fault still reports
      console.warn(`[startup] could not preload ${page}`, error)
    }
  }
  // `warn`, not `log`: production builds strip `console.log` (next.config.mjs `removeConsole`).
  console.warn(`[startup] preloaded ${loaded}/${routes.length} worker routes in ${Date.now() - started}ms`)
}
