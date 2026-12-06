/**
 * "Once the page has been shown": when public pages start what their first
 * paint must not wait for or compete with (#3355): the PostHog SDK
 * (`posthog-provider.tsx`) once the page is shown, the full stylesheet
 * (`critical-styles.tsx`) at the first interaction.
 */

/** First interactions that start it early: the visitor may be about to leave the page. */
const INTERACTIONS = ['pointerdown', 'keydown'] as const

/**
 * Run `start` once, at the visitor's first pointer or key press. For what only
 * an interacting visitor can need, and that costs the main thread whenever it
 * lands: the full stylesheet (`critical-styles.tsx`). Returns a cleanup.
 */
export function onFirstInteraction(
  start: () => void,
  win: Pick<Window, 'addEventListener' | 'removeEventListener'> = window
): () => void {
  let done = false
  const stop = () => {
    for (const name of INTERACTIONS) win.removeEventListener(name, fire, true)
  }
  const fire = () => {
    if (done) return
    done = true
    stop()
    start()
  }
  for (const name of INTERACTIONS) win.addEventListener(name, fire, { capture: true, passive: true })
  return () => {
    done = true
    stop()
  }
}

/** After `load`, wait at most this long for the main thread to go idle. */
export const IDLE_TIMEOUT_MS = 2000

/** Never wait longer than this for `load` itself (a slow image keeps it from firing). */
export const LOAD_TIMEOUT_MS = 5000

type PaintWindow = Pick<Window, 'addEventListener' | 'removeEventListener' | 'setTimeout' | 'clearTimeout'> & {
  document: Pick<Document, 'readyState'>
  requestIdleCallback?: Window['requestIdleCallback']
  cancelIdleCallback?: Window['cancelIdleCallback']
}

/**
 * Run `start` once, when the page has been shown: after the window's `load`
 * event and the next idle moment, at the first pointer press or key press, or
 * `LOAD_TIMEOUT_MS` after the call, whichever comes first. Called from an
 * effect, which runs after hydration, so the server-rendered page has already
 * painted. Returns a cleanup that cancels it.
 */
export function afterFirstPaint(start: () => void, win: PaintWindow = window): () => void {
  return whenShown(start, win, true)
}

/**
 * Run `start` once, after the window's `load` event and the next idle moment,
 * or `LOAD_TIMEOUT_MS` after the call. Unlike `afterFirstPaint`, a tap or key
 * press does not start it early: for work that is heavy and optional (Google's
 * One Tap script, ~100 KB), which started from a tap would run inside that
 * tap's frame and make the interaction itself slow (INP, #3746).
 */
export function afterLoadIdle(start: () => void, win: PaintWindow = window): () => void {
  return whenShown(start, win, false)
}

function whenShown(start: () => void, win: PaintWindow, onInteraction: boolean): () => void {
  let done = false
  let idleHandle: number | undefined
  let idleTimer: ReturnType<PaintWindow['setTimeout']> | undefined

  const fire = () => {
    if (done) return
    done = true
    stop()
    start()
  }
  const onLoad = () => {
    if (done) return
    if (typeof win.requestIdleCallback === 'function') {
      idleHandle = win.requestIdleCallback(fire, { timeout: IDLE_TIMEOUT_MS })
    } else {
      // Safari has no requestIdleCallback: the next task after `load`.
      idleTimer = win.setTimeout(fire, 0)
    }
  }
  const capTimer = win.setTimeout(fire, LOAD_TIMEOUT_MS)
  const stop = () => {
    win.clearTimeout(capTimer)
    if (idleTimer !== undefined) win.clearTimeout(idleTimer)
    if (idleHandle !== undefined) win.cancelIdleCallback?.(idleHandle)
    win.removeEventListener('load', onLoad)
    if (onInteraction) for (const name of INTERACTIONS) win.removeEventListener(name, fire, true)
  }

  if (onInteraction) for (const name of INTERACTIONS) win.addEventListener(name, fire, { capture: true, passive: true })
  if (win.document.readyState === 'complete') onLoad()
  else win.addEventListener('load', onLoad)

  return () => {
    done = true
    stop()
  }
}

/** A hidden tab never paints: past this, `afterNextPaint` runs its task anyway. */
export const NEXT_PAINT_CAP_MS = 100

type NextPaintWindow = Pick<Window, 'setTimeout' | 'clearTimeout'> & {
  requestAnimationFrame?: Window['requestAnimationFrame']
}

/**
 * Run `task` once the frame the browser is about to draw has been drawn: the
 * next animation frame, then a task after it. A click handler that calls this
 * lets the page answer the tap first, and the work runs outside the
 * interaction that INP measures (#3746). A tab that went to the background
 * (a link opened a new one) draws no frames, so `NEXT_PAINT_CAP_MS` runs it
 * regardless.
 */
export function afterNextPaint(task: () => void, win: NextPaintWindow = window): void {
  let done = false
  const run = () => {
    if (done) return
    done = true
    win.clearTimeout(cap)
    task()
  }
  const cap = win.setTimeout(run, NEXT_PAINT_CAP_MS)
  if (typeof win.requestAnimationFrame === 'function') {
    win.requestAnimationFrame(() => win.setTimeout(run, 0))
  }
}
