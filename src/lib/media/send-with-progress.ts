/**
 * Send a file as a request body and hear how many bytes have gone out.
 *
 * `fetch` cannot say how much of a request body has left the browser, and that
 * count is the only way to tell a slow upload from a dead one. Compose used to
 * give up on a fixed deadline instead and cut off a 13.7 MB video that was
 * still moving (#3386); `XMLHttpRequest`'s upload progress is what it watches
 * now.
 *
 * It answers a `Response` and fails the way `fetch` does, so a caller reads it
 * like one: a dropped connection is a `TypeError` (`isNetworkFailure` counts
 * it), an abort rejects with the signal's reason (a `TimeoutError` from the
 * compose watchdog).
 */

/** Statuses a `Response` may not carry a body with. */
const NULL_BODY_STATUSES = new Set([101, 204, 205, 304])

/**
 * Response headers a caller reads. `Range` is how a resumable upload session
 * says how many bytes it holds (`resumable-upload.ts`); Cloud Storage's
 * upload endpoint exposes it cross-origin.
 */
const PASSED_HEADERS = ['Content-Type', 'Range'] as const

export function sendWithProgress(
  url: string,
  init: {
    method: 'PUT' | 'POST'
    headers: Record<string, string>
    body: Blob
    signal?: AbortSignal
    /** Bytes of the body sent so far, and the body's size. */
    onProgress: (loaded: number, total: number) => void
  }
): Promise<Response> {
  const { signal } = init
  return new Promise<Response>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason)
      return
    }

    const xhr = new XMLHttpRequest()
    const onAbort = () => {
      xhr.abort()
      reject(signal?.reason)
    }
    const settle = () => signal?.removeEventListener('abort', onAbort)

    xhr.open(init.method, url)
    for (const [name, value] of Object.entries(init.headers)) xhr.setRequestHeader(name, value)
    xhr.responseType = 'text'

    xhr.upload.onprogress = (event) => {
      init.onProgress(event.loaded, event.lengthComputable ? event.total : init.body.size)
    }
    xhr.onload = () => {
      settle()
      const headers: Record<string, string> = {}
      for (const name of PASSED_HEADERS) {
        const value = xhr.getResponseHeader(name)
        if (value) headers[name] = value
      }
      resolve(
        new Response(NULL_BODY_STATUSES.has(xhr.status) ? null : xhr.responseText, {
          status: xhr.status,
          headers,
        })
      )
    }
    xhr.onerror = () => {
      settle()
      reject(new TypeError('Network request failed'))
    }
    // Only our own `xhr.abort()` lands here, and `onAbort` has already
    // rejected with the signal's reason.
    xhr.onabort = settle

    signal?.addEventListener('abort', onAbort, { once: true })
    xhr.send(init.body)
  })
}
