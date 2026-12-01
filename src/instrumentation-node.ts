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
import { Server, type IncomingMessage, type ServerResponse } from 'node:http'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { requestRefusal, sendRefusal } from '@/lib/request-guard'
import { isWorkerService, lengthenConnectAttempts, warmWorkerRoutes } from '@/lib/server-startup'
import { retryUnopenedConnections } from '@/lib/connect-retry'

/**
 * Runs before the first request, since Next awaits `register()`: outbound
 * connects survive a stalled event loop, and on the worker its routes are
 * loaded before a publish opens a connection (#3506), and a request whose
 * connection never opened is sent again in place (#3689).
 */
export async function prepareConnections() {
  lengthenConnectAttempts()
  if (isWorkerService(process.env.K_SERVICE)) retryUnopenedConnections()
  await warmWorkerRoutes()
}

const GUARD_INSTALLED = Symbol.for('antwork.requestGuard')

/** Every file under `public/`, as the pathname it is served at. Read once. */
function publicFiles(): Set<string> {
  const root = path.join(/* turbopackIgnore: true */ process.cwd(), 'public')
  const files = new Set<string>()
  try {
    for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
      if (entry.isFile()) {
        const relative = path.relative(root, path.join(entry.parentPath, entry.name))
        files.add(`/${relative.split(path.sep).join('/')}`)
      }
    }
  } catch (error) {
    // error-reporting: log-only — without the list only the 405 is lost, and Next answers as before
    console.warn('[request-guard] could not list public/', error)
  }
  return files
}

/**
 * Answers the requests Next would turn into a 500 before Next sees them. See
 * `@/lib/request-guard` for which and why.
 *
 * Next owns the HTTP server and offers no hook in front of its router (the
 * proxy runs after the path is decoded), so this wraps the `request` event of
 * `http.Server` itself. `register()` runs in the process that serves requests,
 * in `next start` and in the standalone `server.js` alike.
 */
export function registerRequestGuard() {
  const proto = Server.prototype as Server & { [GUARD_INSTALLED]?: true }
  if (proto[GUARD_INSTALLED]) {
    return
  }
  proto[GUARD_INSTALLED] = true

  let files: Set<string> | undefined
  const isPublicFile = (pathname: string) => (files ??= publicFiles()).has(pathname)

  const emit = proto.emit as (this: Server, event: string | symbol, ...args: unknown[]) => boolean
  proto.emit = function guardedEmit(this: Server, event: string | symbol, ...args: unknown[]) {
    if (event === 'request') {
      const [req, res] = args as [IncomingMessage, ServerResponse]
      const refusal = requestRefusal(req.method, req.url, isPublicFile)
      if (refusal) {
        sendRefusal(req, res, refusal)
        return true
      }
    }
    return emit.call(this, event, ...args)
  } as typeof proto.emit
}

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
