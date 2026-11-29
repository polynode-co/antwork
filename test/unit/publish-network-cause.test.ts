import { readFileSync } from 'node:fs'
import path from 'node:path'
import { networkCauseFields } from '@/lib/platforms/common/network-cause'
import { mediaFileException } from '@/lib/platforms/common/media-file-failure'

/**
 * A publish that fails with a bare `fetch failed` used to record only that, so
 * nothing could say whether it was a start-up connect timeout or something
 * else (#3617). A network failure now records what lies under it.
 */

// The shapes undici and `net.connect` produce, as Node builds them.
const fetchFailed = (cause: unknown) => Object.assign(new TypeError('fetch failed'), { cause })

const connectTimeout = () =>
  fetchFailed(
    Object.assign(
      new Error('Connect Timeout Error (attempted addresses: 157.240.0.10:443, [2a03:2880:f000::10]:443, timeout: 10000ms)'),
      { name: 'ConnectTimeoutError', code: 'UND_ERR_CONNECT_TIMEOUT' },
    ),
  )

const aggregateTimeout = () => {
  const v4 = Object.assign(new Error('connect ETIMEDOUT 157.240.0.10:443'), { code: 'ETIMEDOUT', syscall: 'connect', address: '157.240.0.10', port: 443 })
  const v6 = Object.assign(new Error('connect ENETUNREACH 2a03:2880:f000::10:443'), { code: 'ENETUNREACH', syscall: 'connect', address: '2a03:2880:f000::10', port: 443 })
  // `AggregateError` as Node builds it (the tsconfig lib predates its type).
  const aggregate = Object.assign(new Error(''), { name: 'AggregateError', errors: [v4, v6], code: 'ETIMEDOUT' })
  return fetchFailed(aggregate)
}

const dnsFailure = () =>
  fetchFailed(Object.assign(new Error('getaddrinfo ENOTFOUND graph.threads.net'), { code: 'ENOTFOUND', syscall: 'getaddrinfo', hostname: 'graph.threads.net' }))

describe('networkCauseFields', () => {
  it("names undici's connect timeout and the addresses it tried", () => {
    expect(networkCauseFields(connectTimeout())).toEqual({
      network_cause_code: 'UND_ERR_CONNECT_TIMEOUT',
      network_cause_address: '157.240.0.10:443, [2a03:2880:f000::10]:443',
      network_cause_message: expect.stringContaining('Connect Timeout Error'),
      instance_uptime_s: expect.any(Number),
    })
  })

  it("names #3506's AggregateError and each address it tried", () => {
    expect(networkCauseFields(aggregateTimeout())).toMatchObject({
      network_cause_code: 'ETIMEDOUT',
      network_cause_address: '157.240.0.10:443, 2a03:2880:f000::10:443',
    })
  })

  it('names the host a DNS failure could not resolve', () => {
    expect(networkCauseFields(dnsFailure())).toMatchObject({
      network_cause_code: 'ENOTFOUND',
      network_cause_address: 'graph.threads.net',
      network_cause_message: 'getaddrinfo ENOTFOUND graph.threads.net',
    })
  })

  it('reads through a wrapper that keeps the cause', () => {
    const wrapped = Object.assign(new Error('Failed to process media for Instagram: fetch failed'), { cause: connectTimeout() })
    expect(networkCauseFields(wrapped)).toMatchObject({
      network_cause_code: 'UND_ERR_CONNECT_TIMEOUT',
      network_cause_message: expect.stringContaining('Connect Timeout Error'),
    })
  })

  it('reads through the error a publisher throws for one file', () => {
    const fileError = mediaFileException('Threads', 'file 1 of 2 "a.jpg"', connectTimeout()) as Error
    expect(fileError.message).toContain('UND_ERR_CONNECT_TIMEOUT')
    expect(networkCauseFields(fileError)).toMatchObject({
      network_cause_code: 'UND_ERR_CONNECT_TIMEOUT',
      network_cause_address: '157.240.0.10:443, [2a03:2880:f000::10]:443',
    })
  })

  it('still records a bare fetch failed with nothing under it', () => {
    expect(networkCauseFields(new TypeError('fetch failed'))).toEqual({
      network_cause_code: null,
      network_cause_address: null,
      network_cause_message: null,
      instance_uptime_s: expect.any(Number),
    })
  })

  it('adds nothing to a failure that got an HTTP answer', () => {
    expect(networkCauseFields(new Error('Threads API error (400): {"error":{"message":"Invalid parameter"}}'))).toEqual({})
    expect(networkCauseFields('not an error')).toEqual({})
  })

  it('does not loop on a cause that points back at itself', () => {
    const looped = fetchFailed(undefined) as TypeError & { cause: unknown }
    looped.cause = looped
    expect(networkCauseFields(looped)).toMatchObject({ network_cause_code: null })
  })
})

describe('the publish route', () => {
  it("puts the cause on a failed attempt's event and log line", () => {
    const route = readFileSync(path.join(process.cwd(), 'src/app/api/posts/publish/[platform]/route.ts'), 'utf8')
    expect(route).toMatch(/\.\.\.networkCauseFields\(publishError\)/)
  })
})
