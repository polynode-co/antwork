import fs from 'fs'
import path from 'path'
import { NextRequest } from 'next/server'
import { htmlFragmentToMarkdown, pageHtmlToMarkdown } from '@/lib/page-markdown/html-to-markdown'
import {
  MARKDOWN_EXCLUDED_SECTIONS,
  MARKDOWN_SECTIONS,
  PAGE_MARKDOWN_FETCH_HEADER,
  PAGE_MARKDOWN_PATH_HEADER,
  PAGE_MARKDOWN_ROUTE,
  isMarkdownPage,
  pageForMarkdownPath,
  prefersMarkdown,
} from '@/lib/page-markdown/paths'
import { sitemapLocs } from '../utils/sitemap-locs'

// next-intl ships ESM that jest's CJS loader cannot read; the proxy's locale
// handling is not what these tests are about, so a page request just passes.
jest.mock('next-intl/middleware', () => ({
  __esModule: true,
  default: () => () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { NextResponse } = require('next/server')
    return NextResponse.next()
  },
}))
jest.mock('@/i18n/routing', () => ({ routing: { defaultLocale: 'en', locales: ['en', 'es'] } }))
// The route counts each serve (`page-markdown-discovery.test.ts` checks that).
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))

/**
 * Every public page's Markdown twin (#3295): which URLs have one, how a
 * request asks for it, and what the conversion keeps. That a real server
 * answers every sitemap URL with 200 Markdown is `page-markdown-live.test.ts`.
 */

const opts = { origin: 'https://antwork.io' }

describe('htmlFragmentToMarkdown', () => {
  it('keeps headings, prose, lists, links and code', () => {
    const md = htmlFragmentToMarkdown(
      `<div><h2>Limits</h2><p>Free has <strong>2</strong> accounts. See <a href="/pricing">pricing</a>.</p>
       <ul><li>One <code>post_id</code></li><li>Two<ul><li>Nested</li></ul></li></ul>
       <pre>curl https://api.antwork.io\n</pre></div>`,
      opts
    )
    expect(md).toBe(
      [
        '## Limits',
        'Free has **2** accounts. See [pricing](https://antwork.io/pricing).',
        '- One `post_id`\n- Two\n  - Nested',
        '```\ncurl https://api.antwork.io\n```',
      ].join('\n\n')
    )
  })

  it('turns text written straight into divs into paragraphs, with a space between side-by-side spans', () => {
    expect(htmlFragmentToMarkdown('<div><div><span>2</span><span>social accounts</span></div><div>Pro</div></div>', opts)).toBe(
      '2 social accounts\n\nPro'
    )
  })

  it('drops chrome, controls, images and anything hidden or marked data-md-skip', () => {
    const md = htmlFragmentToMarkdown(
      `<div><header>Site header</header><nav>Menu</nav><p>Kept</p><button>Click</button>
       <img alt="x" src="/a.png"><span aria-hidden="true">icon</span><div data-md-skip>widget</div>
       <form><input value="q"></form><footer>Footer</footer><script>alert(1)</script></div>`,
      opts
    )
    expect(md).toBe('Kept')
  })

  it('reads tables, including a grid of divs with ARIA roles', () => {
    expect(
      htmlFragmentToMarkdown('<table><tr><th>Plan</th><th>Accounts</th></tr><tr><td>Free</td><td>2</td></tr></table>', opts)
    ).toBe('| Plan | Accounts |\n| --- | --- |\n| Free | 2 |')
    expect(
      htmlFragmentToMarkdown(
        `<div role="table"><div role="row"><div role="columnheader">Row</div><div role="columnheader">Free</div></div>
         <div role="row"><div role="rowheader">Storage</div><div role="cell"><span>1 GB</span></div></div></div>`,
        opts
      )
    ).toBe('| Row | Free |\n| --- | --- |\n| Storage | 1 GB |')
  })

  it('escapes pipes and backslashes inside a table cell', () => {
    expect(
      htmlFragmentToMarkdown('<table><tr><th>Path</th></tr><tr><td>a|b C:\\</td></tr></table>', opts)
    ).toBe('| Path |\n| --- |\n| a\\|b C:\\\\ |')
  })

  it("honours the docs' data-md attributes", () => {
    const md = htmlFragmentToMarkdown(
      `<div><div data-md-text="\`POST /api/v1/posts\`"><span>POST</span></div>
       <div data-md-code="npm i -g antwork"><button>npm</button></div>
       <div data-md="callout">Read <a href="#x">this</a> first</div>
       <div data-md="fields"><div data-md-field="text"><div>text</div><div>The post body</div></div></div></div>`,
      opts
    )
    expect(md).toBe(
      ['`POST /api/v1/posts`', '```\nnpm i -g antwork\n```', '> Read this first', '- text: The post body'].join('\n\n')
    )
  })
})

describe('pageHtmlToMarkdown', () => {
  const page = `<!DOCTYPE html><html><head><title>Pricing | Antwork</title>
    <meta name="description" content="Five plans.">
    <link rel="canonical" href="https://antwork.io/pricing"></head>
    <body><header><nav>Home Pricing</nav></header><main><h1>Pricing</h1><p>Body</p></main><footer>Footer</footer></body></html>`

  it('reads the head and converts only the content', () => {
    expect(pageHtmlToMarkdown(page, opts)).toEqual({
      title: 'Pricing | Antwork',
      description: 'Five plans.',
      canonical: 'https://antwork.io/pricing',
      body: '# Pricing\n\nBody',
    })
  })

  it('prefers the docs article to the rest of <main>', () => {
    const docs = `<html><body><main><aside>Sidebar</aside><article data-docs-article><h2>Only</h2></article><p>Other</p></main></body></html>`
    expect(pageHtmlToMarkdown(docs, opts).body).toBe('## Only')
  })
})

describe('which pages have a Markdown twin', () => {
  it('maps .md URLs to their pages', () => {
    expect(pageForMarkdownPath('/pricing.md')).toBe('/pricing')
    expect(pageForMarkdownPath('/es/docs/limits.md')).toBe('/es/docs/limits')
    expect(pageForMarkdownPath('/index.md')).toBe('/')
    expect(pageForMarkdownPath('/es/index.md')).toBe('/es')
    expect(pageForMarkdownPath('/es.md')).toBe('/es')
    expect(pageForMarkdownPath('/pricing')).toBeNull()
  })

  it('covers the public pages and nothing private', () => {
    for (const page of ['/', '/es', '/pricing', '/es/pricing', '/docs/limits', '/automate/claude', '/socials/x', '/blog/some-post', '/tools/character-counter']) {
      expect({ page, twin: isMarkdownPage(page) }).toEqual({ page, twin: true })
    }
    for (const page of ['/login', '/settings', '/workspace/abc', '/billing', '/oauth/consent', '/connect', '/setup', '/live', '/client/x', '/api/v1/posts', '/en/pricing', '/nope', '/docs/../settings', '/Pricing']) {
      expect({ page, twin: isMarkdownPage(page) }).toEqual({ page, twin: false })
    }
  })

  // The rule is the sitemap's: in it, a twin; not in it, none. A new section
  // of the sitemap fails here until it is added to MARKDOWN_SECTIONS or, with
  // a reason, to MARKDOWN_EXCLUDED_SECTIONS.
  it('gives every sitemap URL a twin, bar the documented exclusions', async () => {
    const excluded = new Set(MARKDOWN_EXCLUDED_SECTIONS)
    const missing = (await sitemapLocs()).filter((loc) => {
      const section = loc.replace(/^\/es(?=\/|$)/, '').split('/')[1] ?? ''
      return !excluded.has(section) && !isMarkdownPage(loc)
    })
    expect(missing).toEqual([])
  })

  it('lists only sections that exist as public pages', () => {
    const publicDir = path.join(process.cwd(), 'src/app/[locale]/(public)')
    for (const section of [...MARKDOWN_SECTIONS, ...MARKDOWN_EXCLUDED_SECTIONS].filter(Boolean)) {
      expect({ section, exists: fs.existsSync(path.join(publicDir, section)) }).toEqual({ section, exists: true })
    }
  })
})

describe('Accept: text/markdown', () => {
  it.each([
    ['text/markdown', true],
    ['text/markdown, text/html;q=0.9', true],
    ['text/markdown;q=0.5, text/html', false],
    ['text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', false],
    ['*/*', false],
    [null, false],
  ])('%s → %s', (accept, expected) => {
    expect(prefersMarkdown(accept)).toBe(expected)
  })
})

describe('the proxy', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { proxy } = require('@/proxy') as typeof import('@/proxy')

  const rewriteOf = (res: Response) => res.headers.get('x-middleware-rewrite')

  it('sends <page>.md and Accept: text/markdown to the Markdown route, with the page', async () => {
    const md = await proxy(new NextRequest('https://antwork.io/es/pricing.md'))
    expect(new URL(rewriteOf(md)!).pathname).toBe(PAGE_MARKDOWN_ROUTE)
    expect(md.headers.get(`x-middleware-request-${PAGE_MARKDOWN_PATH_HEADER}`)).toBe('/es/pricing')

    const accept = await proxy(new NextRequest('https://antwork.io/docs/limits', { headers: { accept: 'text/markdown' } }))
    expect(accept.headers.get(`x-middleware-request-${PAGE_MARKDOWN_PATH_HEADER}`)).toBe('/docs/limits')
  })

  it('leaves the page alone for browsers and for its own loopback fetch', async () => {
    const browser = await proxy(new NextRequest('https://antwork.io/pricing', { headers: { accept: 'text/html,*/*;q=0.8' } }))
    expect(browser.headers.get(`x-middleware-request-${PAGE_MARKDOWN_PATH_HEADER}`)).toBeNull()

    const loopback = await proxy(
      new NextRequest('https://antwork.io/pricing', { headers: { accept: 'text/markdown', [PAGE_MARKDOWN_FETCH_HEADER]: '1' } })
    )
    expect(loopback.headers.get(`x-middleware-request-${PAGE_MARKDOWN_PATH_HEADER}`)).toBeNull()
  })

  it('does not answer a private page with Markdown', async () => {
    const res = await proxy(new NextRequest('https://antwork.io/settings', { headers: { accept: 'text/markdown' } }))
    expect(res.headers.get(`x-middleware-request-${PAGE_MARKDOWN_PATH_HEADER}`)).toBeNull()
  })
})

describe('GET /api/page-markdown', () => {
  const realFetch = global.fetch
  afterEach(() => {
    global.fetch = realFetch
  })

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { GET } = require('@/app/api/page-markdown/route') as typeof import('@/app/api/page-markdown/route')

  it('renders the page it fetches over loopback as Markdown, canonical URL first', async () => {
    const fetchMock = jest.fn(async () =>
      new Response(
        '<html><head><title>Pricing</title><link rel="canonical" href="https://antwork.io/pricing"></head><body><main><h1>Pricing</h1><p>Free</p></main></body></html>',
        { status: 200, headers: { 'Content-Type': 'text/html' } }
      )
    )
    global.fetch = fetchMock as unknown as typeof fetch
    const res = await GET(new Request('http://localhost/api/page-markdown', { headers: { [PAGE_MARKDOWN_PATH_HEADER]: '/pricing' } }))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('text/markdown; charset=utf-8')
    const body = await res.text()
    expect(body.split('\n').slice(0, 4)).toEqual(['---', 'title: "Pricing"', 'canonical: https://antwork.io/pricing', '---'])
    expect(body).toContain('# Pricing\n\nFree')
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(new URL(url).pathname).toBe('/pricing')
    expect((init.headers as Record<string, string>)[PAGE_MARKDOWN_FETCH_HEADER]).toBe('1')
  })

  it('is a 404 for a page without a twin, without fetching anything', async () => {
    const fetchMock = jest.fn()
    global.fetch = fetchMock as unknown as typeof fetch
    for (const page of ['/nope', '/settings', '/live']) {
      const res = await GET(new Request(`http://localhost/api/page-markdown?path=${encodeURIComponent(page)}`))
      expect(res.status).toBe(404)
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('is a 404 when the page itself is missing or redirects', async () => {
    for (const status of [404, 308]) {
      global.fetch = jest.fn(async () => new Response('', { status })) as unknown as typeof fetch
      const res = await GET(new Request('http://localhost/api/page-markdown?path=/blog/not-a-post'))
      expect(res.status).toBe(404)
    }
  })
})
