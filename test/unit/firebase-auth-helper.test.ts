/**
 * `/__/auth/*` on an instance whose outbound network is not up yet (#437).
 */
import { helperUnavailablePage, serveFirebaseAuthHelper } from '@/lib/firebase-auth-helper'

/** What Node's `fetch` throws when no address of the host connects in time (an `AggregateError` as the cause). */
const connectTimeout = () =>
  Object.assign(new TypeError('fetch failed'), {
    cause: Object.assign(new Error('AggregateError'), {
      code: 'ETIMEDOUT',
      errors: [Object.assign(new Error('connect ETIMEDOUT'), { code: 'ETIMEDOUT', syscall: 'connect' })],
    }),
  })
const html = () =>
  new Response('<html>handler</html>', {
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'max-age=1800', 'x-served-by': 'cache' },
  })

const fetchMock = jest.fn()
const realFetch = globalThis.fetch
beforeEach(() => {
  fetchMock.mockReset()
  globalThis.fetch = fetchMock as unknown as typeof fetch
  jest.spyOn(process.stderr, 'write').mockReturnValue(true)
})
afterEach(() => {
  globalThis.fetch = realFetch
  jest.restoreAllMocks()
})

const serve = (path: string, headers: Record<string, string> = {}, query = '') =>
  serveFirebaseAuthHelper(new Request(`https://antwork.io/__/auth/${path}${query}`, { headers }), path.split('/'), {
    projectId: 'demo',
    retryDelayMs: 0,
  })

describe('serveFirebaseAuthHelper', () => {
  it.each(['handler', 'iframe', 'handler.js'])('answers %s when the first connection times out and the next opens', async (path) => {
    fetchMock.mockRejectedValueOnce(connectTimeout()).mockResolvedValueOnce(html())
    const response = await serve(path)
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('<html>handler</html>')
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(response.headers.get('cache-control')).toBe('max-age=1800')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[0][0]).toBe(`https://demo.firebaseapp.com/__/auth/${path}`)
  })

  it('tries again after a 5xx, and passes a 404 on as it is', async () => {
    fetchMock.mockResolvedValueOnce(new Response('', { status: 503 })).mockResolvedValueOnce(html())
    expect((await serve('handler')).status).toBe(200)
    fetchMock.mockReset().mockResolvedValueOnce(new Response('no', { status: 404 }))
    expect((await serve('nothing')).status).toBe(404)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('sends on neither the cookies nor the sign-in code in the query', async () => {
    fetchMock.mockResolvedValueOnce(html())
    await serve('handler', { cookie: 'session=secret' }, '?state=s&code=secret')
    expect(JSON.stringify(fetchMock.mock.calls)).not.toContain('secret')
  })

  it('shows a page with a way to try again, in the visitor’s language, when every attempt fails', async () => {
    fetchMock.mockImplementation(async () => { throw connectTimeout() })
    for (const [path, headers, text] of [
      ['handler', {}, 'Try again'],
      ['iframe', { 'accept-language': 'es-ES,es;q=0.9' }, 'Reintentar'],
      ['handler', { 'accept-language': 'en', cookie: 'a=1; NEXT_LOCALE=es' }, 'Reintentar'],
      ['handler', { 'accept-language': 'es', cookie: 'NEXT_LOCALE=en' }, 'Try again'],
    ] as const) {
      const response = await serve(path, headers)
      expect(response.status).toBe(503)
      expect(response.headers.get('cache-control')).toBe('no-store')
      expect(response.headers.get('content-type')).toMatch(/^text\/html/)
      expect(await response.text()).toContain(text)
    }
    expect(fetchMock).toHaveBeenCalledTimes(12)
  })

  it('does not answer a script with a page', async () => {
    fetchMock.mockImplementation(async () => { throw connectTimeout() })
    const response = await serve('iframe.js')
    expect(response.status).toBe(503)
    expect(await response.text()).not.toContain('<')
  })

  it('fetches nothing for a path that climbs out of /__/auth/', async () => {
    const request = new Request('https://antwork.io/x')
    for (const path of [['..', 'x'], ['a/b'], ['%2e%2e'], ['']]) {
      expect((await serveFirebaseAuthHelper(request, path, { projectId: 'demo' })).status).toBe(404)
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('the page shown when the helper cannot be reached', () => {
  /** Runs the page's script with a fake `location`, `fetch` and timers. */
  async function run(answers: Array<{ ok: boolean } | Error>) {
    const script = helperUnavailablePage('en').split('<script>')[1].split('</script>')[0]
    const reload = jest.fn()
    const pageFetch = jest.fn(async () => {
      const next = answers.shift() ?? { ok: false }
      if (next instanceof Error) throw next
      return next
    })
    const timers: Array<() => void> = []
    new Function('location', 'fetch', 'setTimeout', script)({ href: 'https://antwork.io/__/auth/iframe#id=1', reload }, pageFetch, (f: () => void) => timers.push(f))
    while (timers.length > 0) {
      timers.shift()!()
      await new Promise((resolve) => setImmediate(resolve))
    }
    return { reload, pageFetch }
  }

  it('loads itself again as soon as the helper answers', async () => {
    const { reload, pageFetch } = await run([{ ok: false }, new Error('offline'), { ok: true }])
    expect(pageFetch).toHaveBeenCalledTimes(3)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('stops after a few tries and leaves the button', async () => {
    const { reload, pageFetch } = await run([])
    expect(pageFetch).toHaveBeenCalledTimes(5)
    expect(reload).not.toHaveBeenCalled()
  })
})
