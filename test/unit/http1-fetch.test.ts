import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { http1Fetch } from '@/lib/platforms/common/http1-fetch'

/**
 * #3461: on Node 26 the global `fetch` negotiates HTTP/2 with Google, and
 * parallel YouTube uploads sharing one connection were reset with
 * `NGHTTP2_ENHANCE_YOUR_CALM`. The upload path now goes through `http1Fetch`.
 * What matters: it is HTTP/1.1, it carries the request exactly, it answers a
 * `Response` the resumable protocol can read (308 + Range), and a dropped
 * connection rejects the way `fetch` does, so the classifier still files it
 * as transient.
 */

interface Seen {
  method?: string
  httpVersion: string
  headers: http.IncomingHttpHeaders
  body: string
}

let server: http.Server
let base: string
let seen: Seen[] = []
let answer: (req: http.IncomingMessage, res: http.ServerResponse) => void

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const parts: Buffer[] = []
    req.on('data', (p: Buffer) => parts.push(p))
    req.on('end', () => {
      seen.push({ method: req.method, httpVersion: req.httpVersion, headers: req.headers, body: Buffer.concat(parts).toString() })
      answer(req, res)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(async () => {
  server.closeAllConnections()
  await new Promise<void>((resolve) => server.close(() => resolve()))
})

beforeEach(() => {
  seen = []
})

describe('http1Fetch', () => {
  it('speaks HTTP/1.1 and sends the method, headers and body unchanged', async () => {
    answer = (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ id: 'vid_1' }))
    }
    const body = new Uint8Array([1, 2, 3, 4])
    const res = await http1Fetch(`${base}/upload`, {
      method: 'PUT',
      headers: { 'Content-Range': 'bytes 0-3/4', 'Content-Type': 'video/mp4' },
      body,
    })

    expect(res).toBeInstanceOf(Response)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ id: 'vid_1' })
    expect(seen[0].httpVersion).toBe('1.1')
    expect(seen[0].method).toBe('PUT')
    expect(seen[0].headers['content-range']).toBe('bytes 0-3/4')
    expect(seen[0].headers['content-length']).toBe('4')
    expect(seen[0].body).toBe('\u0001\u0002\u0003\u0004')
  })

  it('sizes a string body itself, so the session POST is not sent chunked', async () => {
    answer = (_req, res) => {
      res.writeHead(200, { Location: 'https://upload.example/session' })
      res.end()
    }
    const json = JSON.stringify({ snippet: { title: 'é' } })
    const res = await http1Fetch(`${base}/open`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: json })

    expect(res.headers.get('location')).toBe('https://upload.example/session')
    expect(seen[0].headers['content-length']).toBe(String(Buffer.byteLength(json)))
    expect(seen[0].headers['transfer-encoding']).toBeUndefined()
    expect(seen[0].body).toBe(json)
  })

  it('answers a 308 with its Range header, as the resumable protocol needs', async () => {
    answer = (_req, res) => {
      res.writeHead(308, { Range: 'bytes=0-8388607' })
      res.end()
    }
    const res = await http1Fetch(`${base}/status`, { method: 'PUT', headers: { 'Content-Range': 'bytes */100' } })
    expect(res.status).toBe(308)
    expect(res.headers.get('range')).toBe('bytes=0-8388607')
  })

  it('carries a 204 without a body instead of throwing', async () => {
    answer = (_req, res) => {
      res.writeHead(204)
      res.end()
    }
    const res = await http1Fetch(`${base}/empty`)
    expect(res.status).toBe(204)
  })

  it('rejects a dropped connection as `fetch failed`, with the cause attached', async () => {
    answer = (req) => req.socket.destroy()
    const failure = http1Fetch(`${base}/drop`, { method: 'PUT', body: 'x' })
    await expect(failure).rejects.toThrow(TypeError)
    // The cause is Node's own error (another realm than Jest's `Error`).
    await expect(http1Fetch(`${base}/drop`)).rejects.toMatchObject({
      message: 'fetch failed',
      cause: expect.objectContaining({ code: expect.stringMatching(/^E[A-Z]+/) }),
    })
  })

  it('gives up on a server that never answers', async () => {
    answer = () => {
      /* hold the request open */
    }
    await expect(http1Fetch(`${base}/hang`, { timeoutMs: 50 })).rejects.toMatchObject({
      message: 'fetch failed',
      cause: expect.objectContaining({ message: expect.stringContaining('No response') }),
    })
  })
})
