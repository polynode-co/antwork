import { readFileSync, existsSync } from 'fs'
import { join } from 'path'
import { MCP_CLIENTS } from '@/lib/mcp-install'

/**
 * Guards that every MCP client has a reachable, indexable docs page.
 *
 * Like the social-connect coverage test, this checks wiring rather than
 * behaviour, because the bug it prevents is an absence rather than a wrong
 * value — and that exact absence already shipped once. The welcome emails have
 * linked to `/docs/mcp/<client>` in both locales since they were written, and
 * every one of those eight URLs returned 404 in production: only the parent
 * `/docs/mcp` route existed. Nothing errored and no test failed.
 *
 * Two ways the same gap can come back:
 *
 * 1. Someone adds a ninth client to MCP_CLIENTS. The route renders it (it maps
 *    MCP_CLIENTS directly) but `next-sitemap.config.js` parses ids out of the
 *    source with a regex, so a shape change there silently drops pages from the
 *    sitemap. `next-sitemap` cannot enumerate a dynamic route's params itself —
 *    its `(public)` scan explicitly skips any segment starting with '[' — so the
 *    config is the only thing putting these URLs in the sitemap at all.
 *
 * 2. The welcome email's client slugs drift from the route ids, restoring the
 *    original 404s for every new signup.
 */

const MCP_INSTALL_SRC = join(process.cwd(), 'src/lib/mcp-install.ts')
const CLIENT_ROUTE = join(process.cwd(), 'src/app/[locale]/(public)/docs/mcp/[client]/page.tsx')
const EMAIL_TEMPLATES = ['en', 'es'].map((locale) =>
  join(process.cwd(), `src/templates/emails/welcome-email-${locale}.html`),
)

/** The exact expression `next-sitemap.config.js` uses. Keep the two in step. */
const SITEMAP_ID_REGEX = /^\s*id: '([a-z0-9-]+)',$/gm

describe('MCP per-client docs coverage', () => {
  const ids = MCP_CLIENTS.map((c) => c.id)

  it('has at least one client to document', () => {
    expect(ids.length).toBeGreaterThan(0)
  })

  it('the dynamic client route exists', () => {
    expect(existsSync(CLIENT_ROUTE)).toBe(true)
  })

  it('the route builds its params from MCP_CLIENTS, so new clients are covered automatically', () => {
    const src = readFileSync(CLIENT_ROUTE, 'utf8')
    expect(src).toContain('generateStaticParams')
    expect(src).toContain('MCP_CLIENTS')
  })

  it("next-sitemap's regex extracts exactly the MCP_CLIENTS ids", () => {
    const src = readFileSync(MCP_INSTALL_SRC, 'utf8')
    const parsed = Array.from(src.matchAll(SITEMAP_ID_REGEX)).map((m) => m[1])
    // Sorted: the sitemap does not care about order, only about coverage.
    expect(parsed.slice().sort()).toEqual(ids.slice().sort())
  })

  it('next-sitemap.config.js still emits the per-client docs paths', () => {
    const config = readFileSync(join(process.cwd(), 'next-sitemap.config.js'), 'utf8')
    expect(config).toContain('/docs/mcp/${clientId}')
  })

  it('every client slug linked from the welcome emails resolves to a real client', () => {
    for (const template of EMAIL_TEMPLATES) {
      const html = readFileSync(template, 'utf8')
      const linked = Array.from(html.matchAll(/antwork\.io\/docs\/mcp\/([a-z0-9-]+)/g)).map(
        (m) => m[1],
      )
      expect(linked.length).toBeGreaterThan(0)
      for (const slug of linked) {
        expect(ids).toContain(slug)
      }
    }
  })
})
