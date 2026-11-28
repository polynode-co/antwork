/**
 * `/downloads/antwork-perplexity-plugin.zip`: the Perplexity plugin ZIP,
 * fetched from the antwork-skills release that repo's workflow publishes and
 * served as an attachment. GitHub down: the last good copy, else a 502 that
 * points at the GitHub import.
 */
import fs from 'fs'
import {
  PERPLEXITY_PLUGIN_DOWNLOAD_PATH,
  PERPLEXITY_PLUGIN_GITHUB_URL,
  PERPLEXITY_PLUGIN_RELEASE_URL,
} from '@/lib/perplexity-plugin'
import { getPerplexityPluginZip, resetPerplexityPluginCache } from '@/lib/perplexity-plugin-zip'
import { GET } from '@/app/downloads/antwork-perplexity-plugin.zip/route'

const ZIP = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3])

const fetchMock = jest.fn()
beforeEach(() => {
  resetPerplexityPluginCache()
  fetchMock.mockReset()
  global.fetch = fetchMock as unknown as typeof fetch
  jest.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => jest.restoreAllMocks())

function ok(bytes: Uint8Array = ZIP) {
  return { ok: true, status: 200, arrayBuffer: async () => bytes.slice().buffer }
}

describe('the Perplexity plugin download', () => {
  it('serves the release ZIP as an attachment', async () => {
    fetchMock.mockResolvedValue(ok())
    const res = await GET()
    expect(fetchMock).toHaveBeenCalledWith(PERPLEXITY_PLUGIN_RELEASE_URL, expect.objectContaining({ redirect: 'follow' }))
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('application/zip')
    expect(res.headers.get('Content-Disposition')).toBe('attachment; filename="antwork-perplexity-plugin.zip"')
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(ZIP)
  })

  it('is served at the path the page links to', () => {
    expect(PERPLEXITY_PLUGIN_DOWNLOAD_PATH).toBe('/downloads/antwork-perplexity-plugin.zip')
    expect(PERPLEXITY_PLUGIN_RELEASE_URL.endsWith('/antwork-perplexity-plugin.zip')).toBe(true)
  })

  it('fetches once per TTL', async () => {
    fetchMock.mockResolvedValue(ok())
    await getPerplexityPluginZip(0)
    await getPerplexityPluginZip(60_000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await getPerplexityPluginZip(11 * 60_000)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('keeps the last good copy when a refresh fails', async () => {
    fetchMock.mockResolvedValueOnce(ok())
    await getPerplexityPluginZip(0)
    fetchMock.mockRejectedValueOnce(new Error('network down'))
    expect(await getPerplexityPluginZip(11 * 60_000)).toEqual(ZIP)
  })

  it('answers 502 with the GitHub import when there is no copy', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) })
    const res = await GET()
    expect(res.status).toBe(502)
    expect(await res.text()).toContain(PERPLEXITY_PLUGIN_GITHUB_URL)
  })

  it('is let through the proxy before the locale rewrite', () => {
    // `.zip` is not a static extension there, so without this the path is
    // rewritten to `/en/downloads/…` and 404s.
    const proxy = fs.readFileSync('src/proxy.ts', 'utf8')
    const hook = proxy.indexOf("pathname.startsWith('/downloads/')")
    expect(hook).toBeGreaterThan(-1)
    expect(hook).toBeLessThan(proxy.indexOf('intlMiddleware(request)'))
  })

  it('refuses a body that is not a ZIP', async () => {
    fetchMock.mockResolvedValue(ok(new TextEncoder().encode('<html>Not Found</html>')))
    expect(await getPerplexityPluginZip()).toBeNull()
  })
})
