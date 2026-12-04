/**
 * Asks before the page unloads while a media upload runs. The resumable
 * session lives in memory, so a reload or close mid-upload starts the file
 * from nothing, and a file whose bytes landed but whose library write had not
 * gone out is never registered.
 *
 * The guard belongs to the upload, not to the page that started it: moving to
 * another page of the app keeps the upload running (nothing aborts it on
 * unmount), and a later full-page leave from there (a connect link that
 * redirects to the network's sign-in, a reload) still asks. Every upload
 * entry point shares one count, so the listener is on exactly while at least
 * one runs.
 *
 * A tab the browser discards in the background cannot be warned.
 */

let inFlight = 0

function onBeforeUnload(event: BeforeUnloadEvent) {
  event.preventDefault()
  // Older browsers only show the prompt when `returnValue` is set.
  event.returnValue = ''
}

/** Uploads holding the guard right now; for tests. */
export function uploadsHoldingLeaveGuard(): number {
  return inFlight
}

/**
 * Runs `work` with the leave guard armed, and releases it when `work`
 * settles, whether it resolves or rejects.
 */
export async function whileUploading<T>(work: () => Promise<T>): Promise<T> {
  const hasWindow = typeof window !== 'undefined'
  if (hasWindow) {
    inFlight += 1
    if (inFlight === 1) window.addEventListener('beforeunload', onBeforeUnload)
  }
  try {
    return await work()
  } finally {
    if (hasWindow) {
      inFlight -= 1
      if (inFlight === 0) window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }
}
