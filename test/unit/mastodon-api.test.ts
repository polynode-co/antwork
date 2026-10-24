/**
 * The Mastodon client: what a typed server name becomes, the SSRF guard on
 * every call, and how a server proves it is Mastodon.
 */
const resolved: Record<string, string> = {}
jest.mock('node:dns/promises', () => ({
  lookup: async (host: string) => [{ address: resolved[host] ?? '93.184.216.34', family: 4 }],
}))

import { SsrfError } from '@/lib/ssrf-safe-fetch'
import {
  MastodonApiError,
  accountKey,
  isTokenRevoked,
  mastodon,
  normalizeInstance,
  readInstance,
  remoteAccountId,
} from '@/lib/platforms/mastodon/api'
import { statusHtmlToText } from '@/lib/platforms/mastodon/text'

const fetchMock = jest.fn()
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

beforeEach(() => {
  for (const key of Object.keys(resolved)) delete resolved[key]
  fetchMock.mockReset()
  global.fetch = fetchMock as unknown as typeof fetch
})

describe('normalizeInstance', () => {
  it.each([
    ['mastodon.social', 'https://mastodon.social'],
    [' Mastodon.Social ', 'https://mastodon.social'],
    ['https://mastodon.social/', 'https://mastodon.social'],
    ['https://mastodon.social/@someone', 'https://mastodon.social'],
    ['@someone@hachyderm.io', 'https://hachyderm.io'],
    ['someone@fosstodon.org', 'https://fosstodon.org'],
    ['http://mastodon.social', 'https://mastodon.social'],
  ])('%s → %s', (raw, origin) => {
    expect(normalizeInstance(raw)).toBe(origin)
  })

  it.each([
    '',
    'localhost',
    'mastodon',
    '127.0.0.1',
    '10.0.0.5',
    '[::1]',
    'https://user:pass@mastodon.social',
    'https://mastodon.social:8443',
    'metadata.google.internal',
    'printer.local',
    'ftp://mastodon.social',
    'bad_host.example',
  ])('refuses %p', (raw) => {
    expect(normalizeInstance(raw)).toBeNull()
  })
})

describe('mastodon()', () => {
  it('refuses a server whose name resolves to a private address, before any request', async () => {
    resolved['evil.example'] = '169.254.169.254'
    await expect(mastodon('https://evil.example', '/api/v2/instance')).rejects.toBeInstanceOf(SsrfError)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('does not follow a redirect', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } }))
    await expect(mastodon('https://m.example', '/api/v1/statuses', { token: 't' })).rejects.toBeInstanceOf(SsrfError)
    expect(fetchMock.mock.calls[0][1].redirect).toBe('manual')
  })

  it('puts the status in the error message, where the error parser reads it', async () => {
    fetchMock.mockResolvedValue(json({ error: 'The access token is invalid' }, 401))
    const error = (await mastodon('https://m.example', '/api/v1/accounts/verify_credentials', { token: 't' }).catch((e) => e)) as MastodonApiError
    expect(error).toBeInstanceOf(MastodonApiError)
    expect(error.message).toBe('Mastodon /api/v1/accounts/verify_credentials failed (401): The access token is invalid')
    expect(isTokenRevoked(error)).toBe(true)
  })
})

describe('readInstance', () => {
  it('reads the server\'s own post limit from /api/v2/instance', async () => {
    fetchMock.mockResolvedValue(
      json({ domain: 'm.example', title: 'M', version: '4.3.0', configuration: { statuses: { max_characters: 5000 } } }),
    )
    expect(await readInstance('https://m.example')).toEqual({
      origin: 'https://m.example',
      host: 'm.example',
      title: 'M',
      version: '4.3.0',
      maxCharacters: 5000,
    })
  })

  it('falls back to /api/v1/instance on a 3.x server, and to 500', async () => {
    fetchMock.mockImplementation(async (input: string | URL) => {
      const url = new URL(String(input))
      if (url.pathname === '/api/v2/instance') return json({ error: 'Not found' }, 404)
      return json({ uri: 'old.example', title: 'Old', version: '3.5.3' })
    })
    expect((await readInstance('https://old.example')).maxCharacters).toBe(500)
  })

  it('refuses a website that is not a Mastodon server', async () => {
    fetchMock.mockImplementation(async () => new Response('<html></html>', { status: 200 }))
    await expect(readInstance('https://blog.example')).rejects.toBeInstanceOf(MastodonApiError)
  })
})

describe('account ids', () => {
  it('scopes the numeric id by server', () => {
    const key = accountKey('mastodon.social', '109')
    expect(key).toBe('mastodon.social:109')
    expect(remoteAccountId({ accountId: key })).toBe('109')
  })
})

describe('statusHtmlToText', () => {
  it('turns Mastodon HTML back into the text the author typed', () => {
    const html =
      '<p>Shipped it &amp; wrote it up <a href="https://a.io" class="mention hashtag" rel="tag">#<span>buildinpublic</span></a></p><p>line<br />two</p>'
    expect(statusHtmlToText(html)).toBe('Shipped it & wrote it up #buildinpublic\n\nline\ntwo')
    expect(statusHtmlToText('<p>&#39;quoted&#x27;</p>')).toBe("'quoted'")
  })
})
