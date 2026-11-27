import { sendWithProgress } from '@/lib/media/send-with-progress'
import { isNetworkFailure } from '@/lib/error-reporting'

/**
 * The compose upload's bytes go out through XMLHttpRequest so the stall
 * watchdog can see them move (#3386). It must read and fail like a fetch.
 */

type Listener = (event: { loaded: number; total: number; lengthComputable: boolean }) => void

class FakeXhr {
  static last: FakeXhr | null = null
  method = ''
  url = ''
  headers: Record<string, string> = {}
  body: unknown = null
  status = 0
  responseText = ''
  responseType = ''
  aborted = false
  upload: { onprogress: Listener | null } = { onprogress: null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  private responseHeaders: Record<string, string> = {}

  constructor() {
    FakeXhr.last = this
  }
  open(method: string, url: string) {
    this.method = method
    this.url = url
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value
  }
  send(body: unknown) {
    this.body = body
  }
  abort() {
    this.aborted = true
    this.onabort?.()
  }
  getResponseHeader(name: string) {
    return this.responseHeaders[name.toLowerCase()] ?? null
  }
  // Test drivers.
  progress(loaded: number, total: number) {
    this.upload.onprogress?.({ loaded, total, lengthComputable: true })
  }
  respond(status: number, text = '', contentType?: string) {
    this.status = status
    this.responseText = text
    if (contentType) this.responseHeaders['content-type'] = contentType
    this.onload?.()
  }
}

const original = (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest
beforeEach(() => {
  ;(globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = FakeXhr
  FakeXhr.last = null
})
afterAll(() => {
  ;(globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = original
})

const body = new Blob([new Uint8Array(10)], { type: 'video/mp4' })

describe('sendWithProgress', () => {
  it('sends the body with its headers, reports progress, and answers a Response', async () => {
    const seen: Array<[number, number]> = []
    const sent = sendWithProgress('https://storage.example/put', {
      method: 'PUT',
      headers: { 'Content-Type': 'video/mp4' },
      body,
      onProgress: (loaded, total) => seen.push([loaded, total]),
    })
    const xhr = FakeXhr.last!
    expect(xhr.method).toBe('PUT')
    expect(xhr.url).toBe('https://storage.example/put')
    expect(xhr.headers).toEqual({ 'Content-Type': 'video/mp4' })
    expect(xhr.body).toBe(body)

    xhr.progress(4, 10)
    xhr.progress(10, 10)
    xhr.respond(200, '{"publicUrl":"https://x"}', 'application/json')

    const res = await sent
    expect(seen).toEqual([[4, 10], [10, 10]])
    expect(res.ok).toBe(true)
    expect(await res.json()).toEqual({ publicUrl: 'https://x' })
  })

  it('answers a refusal as a non-ok Response, not a throw', async () => {
    const sent = sendWithProgress('https://x', { method: 'POST', headers: {}, body, onProgress: () => {} })
    FakeXhr.last!.respond(403, '{"error":"no"}', 'application/json')
    const res = await sent
    expect(res.status).toBe(403)
  })

  it('accepts a status that cannot carry a body', async () => {
    const sent = sendWithProgress('https://x', { method: 'PUT', headers: {}, body, onProgress: () => {} })
    FakeXhr.last!.respond(204, '')
    expect((await sent).status).toBe(204)
  })

  it("passes a resumable session's 308 and its Range through (#3498)", async () => {
    const sent = sendWithProgress('https://x', { method: 'PUT', headers: {}, body, onProgress: () => {} })
    const xhr = FakeXhr.last!
    ;(xhr as unknown as { responseHeaders: Record<string, string> }).responseHeaders.range = 'bytes=0-262143'
    xhr.respond(308, '')
    const res = await sent
    expect(res.status).toBe(308)
    expect(res.headers.get('Range')).toBe('bytes=0-262143')
  })

  it('fails a dropped connection the way fetch does', async () => {
    const sent = sendWithProgress('https://x', { method: 'PUT', headers: {}, body, onProgress: () => {} })
    FakeXhr.last!.onerror?.()
    const error = await sent.catch((e: unknown) => e)
    expect(error).toBeInstanceOf(TypeError)
    expect(isNetworkFailure(error)).toBe(true)
  })

  it('aborts the request and rejects with the signal reason', async () => {
    const controller = new AbortController()
    const sent = sendWithProgress('https://x', {
      method: 'PUT',
      headers: {},
      body,
      signal: controller.signal,
      onProgress: () => {},
    })
    const xhr = FakeXhr.last!
    controller.abort(new DOMException('upload stalled', 'TimeoutError'))
    await expect(sent).rejects.toMatchObject({ name: 'TimeoutError' })
    expect(xhr.aborted).toBe(true)
  })

  it('never starts when the signal already fired', async () => {
    const controller = new AbortController()
    controller.abort(new DOMException('late', 'TimeoutError'))
    await expect(
      sendWithProgress('https://x', { method: 'PUT', headers: {}, body, signal: controller.signal, onProgress: () => {} })
    ).rejects.toMatchObject({ name: 'TimeoutError' })
    expect(FakeXhr.last).toBeNull()
  })
})
