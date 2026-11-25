import { NextRequest } from 'next/server'
import { generatePageMetadata, markdownAlternate } from '@/lib/seo'
import { markdownAgentFamily } from '@/lib/page-markdown/agents'
import { buildMarkdownSitemap, sitemapPaths } from '@/lib/page-markdown/markdown-sitemap'
import {
  PAGE_MARKDOWN_PATH_HEADER,
  PAGE_MARKDOWN_VIA_HEADER,
  isMarkdownPage,
  markdownPathFor,
  pageForMarkdownPath,
} from '@/lib/page-markdown/paths'
import { captureServer } from '@/lib/server-analytics'
import { log } from '@/lib/log'
import { sitemapLocs } from '../utils/sitemap-locs'

// Same stand-ins as page-markdown.test.ts: next-intl's ESM is not what these
// tests are about, so a page request just passes.
jest.mock('next-intl/middleware', () => ({
  __esModule: true,
  default: () => () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { NextResponse } = require('next/server')
    return NextResponse.next()
  },
}))
jest.mock('@/i18n/routing', () => ({ routing: { defaultLocale: 'en', locales: ['en', 'es'] } }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/log', () => ({ log: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }))

/**
 * How agents find the Markdown twins and how their fetches are counted
 * (#3378): the `<link rel="alternate" type="text/markdown">` on each page with
 * a twin, `/sitemap.md` built from the sitemap, the twin's canonical `Link`
 * header, and `page_markdown_served` for both ways of asking.
 */

/** `process.env.X = undefined` would store the string "undefined". */
function restoreEnv(previous: string | undefined): void {
  if (previous === undefined) delete process.env.NEXT_PUBLIC_ENV
  else process.env.NEXT_PUBLIC_ENV = previous
}

describe('<link rel="alternate" type="text/markdown">', () => {
  it('names the twin, locale-correct, on pages that have one', () => {
    expect(markdownAlternate('/pricing')).toEqual({ 'text/markdown': 'https://antwork.io/pricing.md' })
    expect(markdownAlternate('/es/docs/limits')).toEqual({ 'text/markdown': 'https://antwork.io/es/docs/limits.md' })
    expect(markdownAlternate('')).toEqual({ 'text/markdown': 'https://antwork.io/index.md' })
    expect(markdownAlternate('/es')).toEqual({ 'text/markdown': 'https://antwork.io/es/index.md' })
  })

  describe('in prd', () => {
    const previous = process.env.NEXT_PUBLIC_ENV
    beforeEach(() => {
      process.env.NEXT_PUBLIC_ENV = 'prd'
    })
    afterEach(() => restoreEnv(previous))

    it('is absent on pages without a twin and on noindexed ones', () => {
      for (const page of ['/login', '/es/login', '/settings', '/setup', '/live', '/oauth/consent']) {
        expect({ page, link: markdownAlternate(page) }).toEqual({ page, link: undefined })
      }
      expect(markdownAlternate('/blog/retired-post', true)).toBeUndefined()
    })

    it('reaches the page head through generatePageMetadata', () => {
      expect(generatePageMetadata({ path: '/pricing' }).alternates.types).toEqual({
        'text/markdown': 'https://antwork.io/pricing.md',
      })
      expect(generatePageMetadata({ locale: 'es', path: '/docs' }).alternates.types).toEqual({
        'text/markdown': 'https://antwork.io/es/docs.md',
      })
      expect(generatePageMetadata({ path: '' }).alternates.types).toEqual({ 'text/markdown': 'https://antwork.io/index.md' })
      expect(generatePageMetadata({ path: '/login' }).alternates.types).toBeUndefined()
      expect(generatePageMetadata({ path: '/pricing', noIndex: true }).alternates.types).toBeUndefined()
    })
  })

  it("ignores dev's blanket noindex, as the twin route does", () => {
    const previous = process.env.NEXT_PUBLIC_ENV
    process.env.NEXT_PUBLIC_ENV = 'dev'
    try {
      expect(markdownAlternate('/pricing', true)).toEqual({ 'text/markdown': 'https://antwork.io/pricing.md' })
    } finally {
      restoreEnv(previous)
    }
  })

  it('points at a URL the proxy maps back to the same page', () => {
    for (const page of ['/', '/es', '/pricing', '/es/docs/limits', '/automate/claude/linkedin']) {
      expect(pageForMarkdownPath(markdownPathFor(page))).toBe(page)
    }
  })
})

describe('/sitemap.md', () => {
  it('lists every sitemap page with a twin at its .md URL, and nothing else', async () => {
    const locs = await sitemapLocs()
    const listed = Array.from(buildMarkdownSitemap(locs).matchAll(/\]\((https:\/\/antwork\.io\/[^)]+)\)/g)).map((m) => m[1])
    const expected = [...new Set(locs.filter(isMarkdownPage))].map((page) => `https://antwork.io${markdownPathFor(page)}`)
    expect(expected.length).toBeGreaterThan(100)
    expect([...listed].sort()).toEqual([...expected].sort())
    // English first, then Spanish.
    const firstSpanish = listed.findIndex((url) => url.startsWith('https://antwork.io/es/'))
    expect(listed.slice(firstSpanish).every((url) => url.startsWith('https://antwork.io/es/'))).toBe(true)
  })

  it('keeps the .md URLs out of sitemap.xml, where the HTML page is the one to index', async () => {
    expect((await sitemapLocs()).filter((loc) => loc.endsWith('.md'))).toEqual([])
  })

  it('reads the page paths out of sitemap.xml', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
<url><loc>https://antwork.io</loc></url>
<url><loc>https://antwork.io/pricing</loc></url>
<url><loc>https://antwork.io/es/docs/limits/</loc></url>
<url><loc>https://antwork.io/setup</loc></url>
</urlset>`
    expect(sitemapPaths(xml)).toEqual(['/', '/pricing', '/es/docs/limits', '/setup'])
    const md = buildMarkdownSitemap(sitemapPaths(xml))
    expect(md).toContain('(https://antwork.io/index.md)')
    expect(md).toContain('(https://antwork.io/pricing.md)')
    expect(md).toContain('(https://antwork.io/es/docs/limits.md)')
    expect(md).not.toContain('setup')
  })
})

describe('which agent fetched it', () => {
  it.each([
    ['Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)', 'ClaudeBot'],
    ['Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-User/1.0; +Claude-User@anthropic.com)', 'Claude-User'],
    ['Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.2; +https://openai.com/gptbot', 'GPTBot'],
    ['Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot', 'OAI-SearchBot'],
    ['Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot', 'ChatGPT-User'],
    ['Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)', 'Perplexity'],
    ['Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Perplexity-User/1.0; +https://perplexity.ai/perplexity-user)', 'Perplexity'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Safari/605.1.15', 'other'],
    ['curl/8.4.0', 'other'],
    [null, 'other'],
  ])('%s → %s', (ua, family) => {
    expect(markdownAgentFamily(ua)).toBe(family)
  })
})

describe('the proxy', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { proxy } = require('@/proxy') as typeof import('@/proxy')

  it('says how the twin was asked for', async () => {
    const suffix = await proxy(new NextRequest('https://antwork.io/pricing.md'))
    expect(suffix.headers.get(`x-middleware-request-${PAGE_MARKDOWN_VIA_HEADER}`)).toBe('suffix')
    const accept = await proxy(new NextRequest('https://antwork.io/pricing', { headers: { accept: 'text/markdown' } }))
    expect(accept.headers.get(`x-middleware-request-${PAGE_MARKDOWN_VIA_HEADER}`)).toBe('accept')
  })
})

describe('GET /api/page-markdown: canonical and measurement', () => {
  const realFetch = global.fetch
  const capture = captureServer as jest.MockedFunction<typeof captureServer>
  const info = log.info as jest.MockedFunction<typeof log.info>

  beforeEach(() => {
    capture.mockClear()
    info.mockClear()
    global.fetch = jest.fn(async (url: string | URL | Request) => {
      const page = new URL(String(url)).pathname
      const canonical = `https://antwork.io${page === '/' ? '' : page}`
      return new Response(
        `<html><head><title>Pricing</title><link rel="canonical" href="${canonical}"></head><body><main><h1>Pricing</h1><p>Free</p></main></body></html>`,
        { status: 200, headers: { 'Content-Type': 'text/html' } }
      )
    }) as unknown as typeof fetch
  })
  afterEach(() => {
    global.fetch = realFetch
  })

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { GET } = require('@/app/api/page-markdown/route') as typeof import('@/app/api/page-markdown/route')

  const twin = (page: string, via: 'suffix' | 'accept', ua: string) =>
    GET(
      new Request('http://localhost/api/page-markdown', {
        headers: { [PAGE_MARKDOWN_PATH_HEADER]: page, [PAGE_MARKDOWN_VIA_HEADER]: via, 'user-agent': ua },
      })
    )

  it.each([
    ['/pricing', 'suffix', 'ClaudeBot/1.0', 'https://antwork.io/pricing', 'en', 'ClaudeBot'],
    ['/es/docs/limits', 'accept', 'ChatGPT-User/1.0', 'https://antwork.io/es/docs/limits', 'es', 'ChatGPT-User'],
  ] as const)('%s via %s names the HTML page as canonical and is counted', async (page, via, ua, canonical, locale, agent) => {
    const res = await twin(page, via, ua)
    expect(res.status).toBe(200)
    expect(res.headers.get('link')).toBe(`<${canonical}>; rel="canonical"`)
    expect(res.headers.get('x-robots-tag')).toBeNull()
    expect(res.headers.get('vary')).toBe('Accept')

    const props = { path: page, locale, via, agent }
    expect(capture).toHaveBeenCalledTimes(1)
    expect(capture).toHaveBeenCalledWith('antwork-page-markdown', 'page_markdown_served', expect.objectContaining(props))
    const sent = capture.mock.calls[0][2] as Record<string, unknown>
    expect(Object.keys(sent).sort()).toEqual(['$geoip_disable', '$process_person_profile', 'agent', 'locale', 'path', 'via'])
    expect(info).toHaveBeenCalledWith('page markdown served', expect.objectContaining({ event: 'page_markdown_served', ...props }))
  })

  it('counts nothing for a path without a twin', async () => {
    for (const page of ['/logo.png', '/_next/static/chunk', '/settings']) {
      expect((await twin(page, 'suffix', 'GPTBot/1.2')).status).toBe(404)
    }
    expect(capture).not.toHaveBeenCalled()
    expect(info).not.toHaveBeenCalled()
  })
})
