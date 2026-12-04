'use client'

import { useEffect, useRef, useState } from 'react'

/**
 * Recovery for a tab that outlived a deploy.
 *
 * A Cloud Run deploy swaps every `/_next/static/chunks/*` file at once. A tab
 * loaded on the previous build keeps running the old runtime, and the next
 * client navigation that needs a chunk it has not loaded yet either cannot
 * fetch it (ChunkLoadError, failed dynamic import) or fetches a NEW chunk that
 * evaluates against OLD modules already in memory — `(0 , t.default) is not a
 * function` thrown from a module's top-level code. Either way the nearest error
 * boundary shows "Something went wrong", and a reload fixes it every time
 * (compose -> posts via the "View post" toast right after a deploy, or
 * /connections loading a lucide-react icon chunk).
 *
 * So the boundaries reload ONCE on their own. A sessionStorage marker with a
 * short TTL makes a second failure inside the window show the normal error
 * screen instead of reloading again, so this can never loop.
 *
 * Error tier: log line. We know what this is and the reload recovers it, so it
 * files no `$exception` (AGENTS.md, "Error reporting"). When the reload did not
 * help, the boundary reports as usual.
 */

const RELOAD_MARKER_KEY = 'antwork:stale-deploy-reload'

/** How long a reload attempt blocks the next one. */
export const STALE_DEPLOY_RELOAD_TTL_MS = 60_000

/**
 * Browser and bundler messages for a chunk or dynamic import that could not be
 * fetched. Each names the failure itself, never something an app bug produces.
 */
const CHUNK_FETCH_MESSAGES: RegExp[] = [
  // Turbopack runtime: `Failed to load chunk /_next/static/chunks/x.js from module 123`
  /^Failed to load chunk /,
  // webpack runtime: `Loading chunk 123 failed.` / `Loading CSS chunk 123 failed.`
  /Loading (CSS )?chunk \S+ failed/,
  // Chrome / Edge
  /Failed to fetch dynamically imported module/,
  // Safari
  /Importing a module script failed/,
  // Firefox
  /error loading dynamically imported module/i,
]

/**
 * A Chrome stack frame for a module's top-level code inside one of our built
 * chunks: `at module evaluation (https://antwork.io/_next/static/chunks/x.js:2:2311)`.
 */
const MODULE_EVALUATION_IN_CHUNK = /module evaluation[^\n]*\/_next\/static\/chunks\//

/**
 * The bundler's own call to an imported function: `(0 , ea.O)(…)` is how a
 * built chunk calls `byConnectOrder(…)` imported from another module. Hand
 * written code never has this shape, and TypeScript refuses a call to an import
 * that is not a function, so `(0 , ea.O) is not a function` means the binding
 * was undefined at runtime: the module graph in this tab, not our code.
 *
 * Seen 2026-11-25 (#3311) on Connections after client navigations from Home,
 * thrown in render, not at module evaluation, on one consistent build where
 * every copy of the module exports `O`; a full reload fixed it. So it gets the
 * same single guarded reload, and a second failure inside the TTL still reports.
 */
const BUNDLED_IMPORT_CALL = /^\(0 ?, ?[\w$]+\.[\w$]+\) is not a function$/

/** A stack frame inside one of our built chunks. */
const FRAME_IN_CHUNK = /\/_next\/static\/chunks\//

/**
 * Firestore's `doc()` given something that is not a Firestore. Every caller of
 * ours passes `db` from `@/lib/firebase`, and TypeScript refuses anything else,
 * so at runtime this means the tab's `db` binding is wrong: the same family as
 * `BUNDLED_IMPORT_CALL`. Seen 2026-11-25 (#3370) in the auth provider's profile
 * read on `/`; it stayed wrong for the life of the page (three sign-ins bounced
 * to /login) and a full reload fixed it.
 */
const BROKEN_FIRESTORE_BINDING =
  /^Expected first argument to doc\(\) to be a CollectionReference, a DocumentReference or FirebaseFirestore$/

/**
 * React refusing an element whose component is missing, the render-time form
 * of `BUNDLED_IMPORT_CALL`: a page from one build rendered against client
 * modules from another names a component the tab's module graph does not
 * export.
 *
 * - #306: a `lazy()` component resolved to something that is not a component
 *   (`next/dynamic` and the RSC client references are lazy).
 * - #130 with `undefined`: an element whose type is undefined, an import binding
 *   that resolved to nothing. Only the `undefined` form: an object or a string
 *   given as a component is a bug in our code, not a missing binding.
 *
 * Production builds throw the minified message, development the full one. A
 * real bug of either shape fails again after the reload, inside the TTL, and is
 * reported then.
 */
const MISSING_COMPONENT: RegExp[] = [
  /^Minified React error #306[;:]/,
  /^Element type is invalid\. Received a promise that resolves to: /,
  /^Minified React error #130[;:].*[?&]args\[\]=undefined(&|$)/,
  /^Element type is invalid: expected a string \(for built-in components\) or a class\/function \(for composite components\) but got: undefined\./,
]

/**
 * True when an error looks like deploy version skew rather than a bug.
 *
 * Deliberately conservative. A real `x is not a function` in our code must keep
 * reaching Error Tracking, so the TypeError case requires the stack to show it
 * was thrown while a built chunk was evaluating its top-level code — which is
 * where mixed old/new chunks fail, and where an ordinary bug in a handler or
 * render does not. The one exception is the bundler's import-call shape
 * (`BUNDLED_IMPORT_CALL`), which no bug in our source produces, and Firestore's
 * refusal of a `db` that is not one (`BROKEN_FIRESTORE_BINDING`), which no
 * type-checked caller of ours produces, and React's missing-component errors
 * (`MISSING_COMPONENT`). Browsers that do not name that frame (Safari, Firefox) are
 * not matched; for them only the explicit chunk-fetch failures recover.
 */
export function isStaleDeployError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false
  }
  const { name, message, stack } = error as { name?: unknown; message?: unknown; stack?: unknown }
  const msg = typeof message === 'string' ? message : ''

  if (name === 'ChunkLoadError') {
    return true
  }
  if (CHUNK_FETCH_MESSAGES.some((pattern) => pattern.test(msg))) {
    return true
  }
  if (name === 'FirebaseError' && BROKEN_FIRESTORE_BINDING.test(msg)) {
    return true
  }
  if (MISSING_COMPONENT.some((pattern) => pattern.test(msg))) {
    return true
  }

  if (name !== 'TypeError' || typeof stack !== 'string') {
    return false
  }
  if (BUNDLED_IMPORT_CALL.test(msg) && FRAME_IN_CHUNK.test(stack)) {
    return true
  }
  return /is not a function/.test(msg) && MODULE_EVALUATION_IN_CHUNK.test(stack)
}

interface ReloadDeps {
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null
  now?: () => number
}

function defaultStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  if (typeof window === 'undefined') {
    return null
  }
  try {
    return window.sessionStorage
  } catch {
    // error-reporting: log-only — storage blocked (privacy mode, sandboxed
    // frame). Without it the reload cannot be guarded, so none happens.
    return null
  }
}

/**
 * Whether a stale-deploy reload may happen now: storage works and no reload was
 * attempted within the TTL. Read-only, so it is safe in a render.
 */
export function canReloadForStaleDeploy(deps: ReloadDeps = {}): boolean {
  const storage = deps.storage === undefined ? defaultStorage() : deps.storage
  if (!storage) {
    return false
  }
  const now = (deps.now ?? Date.now)()
  try {
    const last = Number(storage.getItem(RELOAD_MARKER_KEY))
    return !(Number.isFinite(last) && last > 0 && now - last < STALE_DEPLOY_RELOAD_TTL_MS)
  } catch {
    // error-reporting: log-only — unreadable storage means the guard cannot
    // hold, so the boundary falls back to its normal error screen.
    return false
  }
}

/**
 * Write the marker. Returns false when it could not be written, in which case
 * the caller must not reload: an unguarded reload is the loop this prevents.
 */
export function markStaleDeployReload(deps: ReloadDeps = {}): boolean {
  const storage = deps.storage === undefined ? defaultStorage() : deps.storage
  if (!storage) {
    return false
  }
  try {
    storage.setItem(RELOAD_MARKER_KEY, String((deps.now ?? Date.now)()))
    return true
  } catch {
    // error-reporting: log-only — quota or blocked storage; no marker, no reload.
    return false
  }
}

/**
 * Reload the page once for a stale-deploy error. Returns true when the reload
 * was started, false when the caller should show and report the error.
 */
export function reloadOnceForStaleDeploy(
  error: unknown,
  deps: ReloadDeps & { reload?: () => void } = {}
): boolean {
  if (!isStaleDeployError(error) || !canReloadForStaleDeploy(deps)) {
    return false
  }
  if (!markStaleDeployReload(deps)) {
    return false
  }
  console.warn("[stale-deploy] this tab's module graph is broken; reloading once", error)
  ;(deps.reload ?? (() => window.location.reload()))()
  return true
}

/**
 * For a route `error.tsx`: returns true while the page is reloading itself, so
 * the boundary renders nothing instead of flashing the error screen. Calls
 * `report` exactly when the error is NOT being recovered by a reload.
 */
export function useStaleDeployRecovery(error: unknown, report: () => void): boolean {
  // Decided once, at mount, from a read-only check, so the first paint is
  // already blank when a reload is coming.
  const [recovering, setRecovering] = useState(
    () => isStaleDeployError(error) && canReloadForStaleDeploy()
  )
  const reportRef = useRef(report)
  useEffect(() => {
    reportRef.current = report
  })

  useEffect(() => {
    if (recovering) {
      if (reloadOnceForStaleDeploy(error)) {
        return
      }
      // The marker could not be written, so no reload: show the error screen.
      // Rare (storage readable but not writable), and the report below runs on
      // the re-render this triggers.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setRecovering(false)
      return
    }
    reportRef.current()
  }, [error, recovering])

  return recovering
}
