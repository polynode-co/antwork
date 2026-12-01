/**
 * #3689: on a newly started worker, a publish's connect could still fail in
 * the burst that runs once the preload ends. A request whose connection never
 * opened is sent again once, in place.
 */
import net from 'node:net'
import { Readable } from 'node:stream'
import { isUnopenedConnection, withConnectRetry } from '@/lib/connect-retry'

/** `fetch failed` over `cause`, as undici throws it. */
function fetchFailed(cause: unknown): TypeError {
  return Object.assign(new TypeError('fetch failed'), { cause })
}

/** Node's `AggregateError` of one failed attempt per address. */
function attempts(...errors: Array<Record<string, unknown>>): Error {
  return Object.assign(new Error(''), {
    name: 'AggregateError',
    code: 'ETIMEDOUT',
    errors: errors.map((e) => Object.assign(new Error(`${e.syscall} ${e.code}`), e)),
  })
}

/** A connect timeout to Graph, as undici throws it. */
function prdConnectTimeout(): TypeError {
  return fetchFailed(
    Object.assign(
      new Error('Connect Timeout Error (attempted addresses: 57.144.120.192:443, 2a03:2880::43fe:443, timeout: 10000ms)'),
      {
        name: 'ConnectTimeoutError',
        code: 'UND_ERR_CONNECT_TIMEOUT',
        cause: attempts(
          { code: 'ETIMEDOUT', syscall: 'connect', address: '57.144.120.192' },
          { code: 'ENETUNREACH', syscall: 'connect', address: '2a03:2880::43fe' }
        ),
      }
    )
  )
}

/** The bare `AggregateError` undici throws when Node's attempts all time out first. */
function attemptsTimedOut(): TypeError {
  return fetchFailed(attempts({ code: 'ETIMEDOUT', syscall: 'connect', address: '57.144.120.192' }))
}

function failure(cause: Record<string, unknown>): TypeError {
  return fetchFailed(Object.assign(new Error(String(cause.code)), cause))
}

/** A real refused connect: a port that was just closed. */
async function refusedFetch(): Promise<unknown> {
  const port = await new Promise<number>((resolve) => {
    const server = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address() as net.AddressInfo
      server.close(() => resolve(port))
    })
  })
  return fetch(`http://127.0.0.1:${port}/`).catch((error: unknown) => error)
}

describe('which failures never opened a connection', () => {
  it("counts undici's connect timeout and Node's timed-out attempts", () => {
    expect(isUnopenedConnection(prdConnectTimeout())).toBe(true)
    expect(isUnopenedConnection(attemptsTimedOut())).toBe(true)
  })

  it('counts a refused connect, as fetch really throws it', async () => {
    expect(isUnopenedConnection(await refusedFetch())).toBe(true)
  })

  it('leaves out anything that can come after the request was sent', () => {
    expect(isUnopenedConnection(failure({ code: 'UND_ERR_SOCKET' }))).toBe(false)
    expect(isUnopenedConnection(failure({ code: 'ECONNRESET', syscall: 'read' }))).toBe(false)
    expect(isUnopenedConnection(failure({ code: 'ETIMEDOUT', syscall: 'read' }))).toBe(false)
    expect(isUnopenedConnection(failure({ code: 'UND_ERR_HEADERS_TIMEOUT' }))).toBe(false)
    expect(isUnopenedConnection(new DOMException('aborted', 'AbortError'))).toBe(false)
    expect(isUnopenedConnection(new Error('Threads API error: 500'))).toBe(false)
    expect(isUnopenedConnection(undefined)).toBe(false)
  })
})

describe('withConnectRetry', () => {
  const ok = () => new Response('{}', { status: 200 })

  it('sends a request whose connection never opened once more, with the same arguments', async () => {
    const inner = jest.fn().mockRejectedValueOnce(prdConnectTimeout()).mockResolvedValueOnce(ok())
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    const init = { method: 'POST', body: JSON.stringify({ text: 'hello' }) }
    const response = await withConnectRetry(inner)('https://graph.threads.net/v1.0/me/threads', init)
    expect(response.status).toBe(200)
    expect(inner).toHaveBeenCalledTimes(2)
    expect(inner.mock.calls[1]).toEqual(['https://graph.threads.net/v1.0/me/threads', init])
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('graph.threads.net'))
    warn.mockRestore()
  })

  it('retries only once: a second failure reaches the caller', async () => {
    const second = attemptsTimedOut()
    const inner = jest.fn().mockRejectedValueOnce(prdConnectTimeout()).mockRejectedValueOnce(second)
    jest.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(withConnectRetry(inner)('https://graph.threads.net/')).rejects.toBe(second)
    expect(inner).toHaveBeenCalledTimes(2)
  })

  it('passes any other failure straight through', async () => {
    const reset = failure({ code: 'ECONNRESET', syscall: 'read' })
    const inner = jest.fn().mockRejectedValue(reset)
    await expect(withConnectRetry(inner)('https://graph.threads.net/', { method: 'POST', body: 'x' })).rejects.toBe(reset)
    expect(inner).toHaveBeenCalledTimes(1)
  })

  it('replays the bodies fetch reads afresh on each call', async () => {
    const bodies: BodyInit[] = [
      new URLSearchParams({ a: '1' }),
      new Blob(['x']),
      new FormData(),
      new ArrayBuffer(4),
      Buffer.from('video bytes'),
    ]
    jest.spyOn(console, 'warn').mockImplementation(() => {})
    for (const body of bodies) {
      const inner = jest.fn().mockRejectedValueOnce(prdConnectTimeout()).mockResolvedValueOnce(ok())
      await withConnectRetry(inner)('https://upload.example/', { method: 'POST', body })
      expect(inner).toHaveBeenCalledTimes(2)
    }
  })

  it('leaves a stream body, read once, to the Cloud Tasks retry', async () => {
    const cases: Array<[RequestInfo, RequestInit | undefined]> = [
      ['https://upload.example/', { method: 'POST', body: new ReadableStream(), duplex: 'half' } as RequestInit],
      ['https://upload.example/', { method: 'POST', body: Readable.from(['x']) as unknown as BodyInit, duplex: 'half' } as RequestInit],
      [new Request('https://upload.example/', { method: 'POST', body: 'x' }), undefined],
    ]
    for (const [input, init] of cases) {
      const error = prdConnectTimeout()
      const inner = jest.fn().mockRejectedValue(error)
      await expect(withConnectRetry(inner)(input, init)).rejects.toBe(error)
      expect(inner).toHaveBeenCalledTimes(1)
    }
  })

  it('does not send again a request its caller aborted', async () => {
    const controller = new AbortController()
    const error = prdConnectTimeout()
    const inner = jest.fn().mockImplementation(async () => {
      controller.abort()
      throw error
    })
    await expect(withConnectRetry(inner)('https://graph.threads.net/', { signal: controller.signal })).rejects.toBe(error)
    expect(inner).toHaveBeenCalledTimes(1)
  })

  it('retries a bodiless Request as well', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {})
    const inner = jest.fn().mockRejectedValueOnce(prdConnectTimeout()).mockResolvedValueOnce(ok())
    await withConnectRetry(inner)(new Request('https://graph.threads.net/me'))
    expect(inner).toHaveBeenCalledTimes(2)
  })

  afterEach(() => jest.restoreAllMocks())
})
