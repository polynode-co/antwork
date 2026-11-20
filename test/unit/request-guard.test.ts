/** @jest-environment node */
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { requestRefusal } from '@/lib/request-guard'
import { registerRequestGuard } from '@/instrumentation-node'

jest.mock('@/lib/server-error-reporting', () => ({
  reportServerError: jest.fn().mockResolvedValue(undefined),
}))

/**
 * Requests of the kind vulnerability scanners send (#3192). Next means 400 and
 * 405 for them but, with no pages-router `_error` to render, answered 500.
 */

const publicFiles = new Set(['/sitemap.xml', '/robots.txt', '/favicon.ico', '/brand/logo.svg'])
const isPublicFile = (pathname: string) => publicFiles.has(pathname)
const refusal = (method: string, url: string) => requestRefusal(method, url, isPublicFile)

describe('requestRefusal', () => {
  it.each([
    '/%C0%AE%C0%AE/%C0%AE%C0%AE/etc/passwd',
    '/%C0%AE/WEB-INF/web.xml',
    '/%ZZ',
    '/%E0%A4%A',
    '/api/%C0%AE',
    '/api/v1/posts/%ZZ',
    '/_next/static/%C0%AE',
    '/es/%C0%AE',
  ])('answers 400 for a path that cannot be decoded: %s', (url) => {
    expect(refusal('GET', url)).toEqual({ status: 400, body: 'Bad Request' })
  })

  it.each([
    '/.%25%2532%2565/.%25%2532%2565/windows/win.ini',
    '/x%25zz',
    '/blog/100%25-off',
    '/es/x%25',
  ])('answers 400 for a page path that breaks on its second decode: %s', (url) => {
    expect(refusal('GET', url)?.status).toBe(400)
  })

  it('leaves a literal percent alone where the path is decoded once', () => {
    expect(refusal('GET', '/api/media/100%25%20done.png')).toBeNull()
    expect(refusal('GET', '/_next/static/chunks/a%25b.js')).toBeNull()
  })

  it('judges the path only, never the query string', () => {
    expect(refusal('GET', '/pricing?q=%ZZ')).toBeNull()
    expect(refusal('GET', '/api/v1/posts?cursor=%C0%AE')).toBeNull()
  })

  it.each(['/', '/pricing', '/es/blog/caf%C3%A9', '/a%2Fb', '/x%2525', '/api/v1/posts'])(
    'lets a well-formed path through: %s',
    (url) => {
      expect(refusal('GET', url)).toBeNull()
      expect(refusal('POST', url)).toBeNull()
    }
  )

  it.each([
    ['POST', '/sitemap.xml'],
    ['PUT', '/robots.txt'],
    ['DELETE', '/favicon.ico'],
    ['OPTIONS', '/brand/logo.svg'],
    ['POST', '/sitemap.xml?x=1'],
    ['POST', '/es/brand/logo.svg'],
    ['POST', '/_next/static/chunks/main.js'],
  ])('answers 405 for %s on the static file %s', (method, url) => {
    expect(refusal(method, url)).toEqual({
      status: 405,
      body: 'Method Not Allowed',
      allow: 'GET, HEAD',
    })
  })

  it.each(['GET', 'HEAD'])('serves a static file to %s', (method) => {
    expect(refusal(method, '/sitemap.xml')).toBeNull()
    expect(refusal(method, '/_next/static/chunks/main.js')).toBeNull()
  })
})

describe('registerRequestGuard', () => {
  let server: http.Server
  let port: number
  const reachedNext = jest.fn()

  beforeAll(async () => {
    registerRequestGuard()
    // A second call must not wrap the server twice.
    registerRequestGuard()
    server = http.createServer((req, res) => {
      reachedNext(req.url)
      res.statusCode = 200
      res.end('next')
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    port = (server.address() as AddressInfo).port
  })

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve))
  })

  beforeEach(() => reachedNext.mockClear())

  function send(method: string, path: string, body?: string) {
    return new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>(
      (resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, method, path }, (res) => {
          let text = ''
          res.setEncoding('utf8')
          res.on('data', (chunk) => (text += chunk))
          res.on('end', () =>
            resolve({ status: res.statusCode ?? 0, headers: res.headers, body: text })
          )
        })
        req.on('error', reject)
        req.end(body)
      }
    )
  }

  it('answers an undecodable path with 400 before the app sees it', async () => {
    const res = await send('GET', '/%C0%AE%C0%AE/etc/passwd')

    expect(res.status).toBe(400)
    expect(res.body).toBe('Bad Request')
    expect(reachedNext).not.toHaveBeenCalled()
  })

  it('answers a POST to a file in public/ with 405 and the allowed methods', async () => {
    // A real file of this repo's public/ folder, found through process.cwd().
    const res = await send('POST', '/favicon.ico', 'x=1')

    expect(res.status).toBe(405)
    expect(res.headers.allow).toBe('GET, HEAD')
    expect(reachedNext).not.toHaveBeenCalled()
  })

  it('passes every other request on untouched', async () => {
    expect((await send('GET', '/favicon.ico')).body).toBe('next')
    expect((await send('POST', '/api/posts/create', '{}')).body).toBe('next')
    expect(reachedNext).toHaveBeenCalledTimes(2)
  })
})
