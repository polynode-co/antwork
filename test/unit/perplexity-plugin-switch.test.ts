/**
 * The Perplexity plugin switch (`perplexityPluginEnabled`): the page leads
 * with the official listing either way, and the switch decides whether the
 * plugin and its ZIP are offered under it. Off in prd, where the download
 * 404s, on everywhere else; PERPLEXITY_PLUGIN_ENABLED overrides either way.
 */
import { PERPLEXITY_PLUGIN_DOWNLOAD_PATH, perplexityPluginEnabled } from '@/lib/perplexity-plugin'
import { resetPerplexityPluginCache } from '@/lib/perplexity-plugin-zip'
import { resolveClientAngle } from '@/lib/client-angle-server'
import { ANTWORK_MCP_URL } from '@/lib/mcp-install'
import { GET } from '@/app/downloads/antwork-perplexity-plugin.zip/route'

jest.mock('next-intl/server', () => ({ getTranslations: jest.fn() }))

const ENV = { ...process.env }
const fetchMock = jest.fn()
beforeEach(() => {
  resetPerplexityPluginCache()
  fetchMock.mockReset()
  global.fetch = fetchMock as unknown as typeof fetch
  delete process.env.PERPLEXITY_PLUGIN_ENABLED
})
afterEach(() => {
  process.env = { ...ENV }
})

function setEnv(env: 'dev' | 'prd', flag?: 'true' | 'false') {
  process.env.NEXT_PUBLIC_ENV = env
  if (flag) process.env.PERPLEXITY_PLUGIN_ENABLED = flag
}

describe('perplexityPluginEnabled', () => {
  it('is off in prd and on in dev', () => {
    setEnv('prd')
    expect(perplexityPluginEnabled()).toBe(false)
    setEnv('dev')
    expect(perplexityPluginEnabled()).toBe(true)
  })

  it('PERPLEXITY_PLUGIN_ENABLED overrides the environment', () => {
    setEnv('prd', 'true')
    expect(perplexityPluginEnabled()).toBe(true)
    setEnv('dev', 'false')
    expect(perplexityPluginEnabled()).toBe(false)
  })
})

describe('off (prd until antwork-skills#36)', () => {
  beforeEach(() => setEnv('prd'))

  it('the download route answers 404 without fetching the release', async () => {
    const res = await GET()
    expect(res.status).toBe(404)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(['en', 'es'] as const)('the %s page is the listing and the custom connector, with nothing pointing at the download', async (locale) => {
    const angle = await resolveClientAngle('perplexity', locale)
    expect(angle.steps[1].title).toContain('Connect')
    expect(angle.otherPaths?.items.map((i) => i.copy)).toEqual([ANTWORK_MCP_URL])
    expect(angle.metaTitle).toBeUndefined()
    expect(angle.heroPrefix).toBeUndefined()
    const text = JSON.stringify(angle)
    expect(text).not.toContain(PERPLEXITY_PLUGIN_DOWNLOAD_PATH)
    expect(text).not.toContain('antwork-perplexity-plugin.zip')
    expect(text).not.toContain('antwork-skills')
  })
})

describe('on (dev, and prd once #36 ships)', () => {
  beforeEach(() => setEnv('dev'))

  it('the download route serves the ZIP', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, arrayBuffer: async () => new Uint8Array([0x50, 0x4b, 3, 4]).buffer })
    const res = await GET()
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('application/zip')
  })

  it.each(['en', 'es'] as const)('the %s page offers the plugin under the listing', async (locale) => {
    const angle = await resolveClientAngle('perplexity', locale)
    expect(angle.steps[1].title).toContain('Connect')
    expect(angle.otherPaths?.items).toHaveLength(3)
    expect(angle.otherPaths?.items[0].link?.href).toBe(PERPLEXITY_PLUGIN_DOWNLOAD_PATH)
  })
})
