import { readFileSync, existsSync } from 'fs'
import { join } from 'path'
import {
  AUTOMATION_MATRIX,
  automationClients,
  automationClientsForPlatform,
  automationPlatformsForClient,
} from '@/lib/automation-pages'

/**
 * Guards that the `/automate` cluster is reachable by a crawler.
 *
 * Wiring, not behaviour — the bug this prevents is an absence, and it already
 * shipped once. `/automate/<client>/<platform>` went out with zero inbound
 * links from anywhere on the site: it was in `sitemap.xml` and linked *out* to
 * three places, but nothing linked back and the page mounted neither the header
 * nor the footer, so it sat outside the link graph entirely. Nothing errored and
 * no test failed. The same shape of gap is recorded twice more in this repo —
 * the eight `/docs/mcp/<client>` URLs that 404'd for the life of the welcome
 * emails, and the 119 `/blog/tags/<tag>` archives.
 *
 * Why this matters more than it looks: discovery here runs footer -> hub ->
 * leaf rather than through any authority the parent pages have of their own. Every one of those hops is asserted below.
 */

const root = process.cwd()
const INDEX_ROUTE = join(root, 'src/app/[locale]/(public)/automate/page.tsx')
const HUB_ROUTE = join(root, 'src/app/[locale]/(public)/automate/[client]/page.tsx')
const LEAF_ROUTE = join(root, 'src/app/[locale]/(public)/automate/[client]/[platform]/page.tsx')
const FOOTER = join(root, 'src/components/landing/ai-native/landing-footer.tsx')
const SOCIALS_TEMPLATE = join(root, 'src/components/socials/social-page-template.tsx')
const SITEMAP_CONFIG = join(root, 'next-sitemap.config.js')
const SOCIALS_HUB = join(root, 'src/components/socials/socials-hub-page.tsx')
const SOCIALS_HUB_ROUTE = join(root, 'src/app/[locale]/(public)/socials/page.tsx')
const DOCS_MCP_ROUTE = join(root, 'src/app/[locale]/(public)/docs/mcp/page.tsx')
const DOCS_CLI_ROUTE = join(root, 'src/app/[locale]/(public)/docs/cli/page.tsx')

const read = (p: string) => readFileSync(p, 'utf8')

describe('/automate link graph', () => {
  it('has at least one pair to link to', () => {
    expect(AUTOMATION_MATRIX.length).toBeGreaterThan(0)
  })

  describe('the hub exists for every client with pairs', () => {
    it('the dynamic hub route exists', () => {
      expect(existsSync(HUB_ROUTE)).toBe(true)
    })

    // The leaf's BreadcrumbList names /automate/<client> as its middle crumb.
    // Before the hub route existed that crumb advertised a URL that 404s.
    it('every client in the matrix resolves to at least one platform', () => {
      for (const client of automationClients()) {
        expect(automationPlatformsForClient(client).length).toBeGreaterThan(0)
      }
    })

    it('the hub is generated from the matrix, not a hardcoded list', () => {
      const src = read(HUB_ROUTE)
      expect(src).toContain('automationClients')
      expect(src).toContain('generateStaticParams')
    })
  })

  describe('site-wide entry point', () => {
    it('the footer links into the cluster', () => {
      expect(read(FOOTER)).toContain('/automate')
    })

    // The footer points at the index, not a hub or a leaf, so it needs no edit
    // as clients and pairs land behind it.
    it('the footer target is the cluster index', () => {
      expect(read(FOOTER)).toContain("href: '/automate'")
    })

    // The footer's agent column is hardcoded so the automate data stays out of
    // every page's bundle. That trade is only safe if drift is caught here.
    it('every agent the footer lists has a hub route', () => {
      const hrefs = Array.from(read(FOOTER).matchAll(/href: '\/automate\/([a-z0-9-]+)'/g)).map(
        (m) => m[1]
      )
      expect(hrefs.length).toBeGreaterThan(0)
      expect([...hrefs].sort()).toEqual([...automationClients()].sort())
    })

    // Found by crawling the built site: the index had no contextual inbound
    // link at all, only the sitewide footer, which is the weakest kind. The
    // cluster's own pages have to point back up to its head.
    it('hubs and leaves link up to the index', () => {
      // Either shape counts. The onward row moved from inline JSX to a list of
      // `{ href, label }` handed to a shared component, so the link is now an
      // object property on these pages rather than an attribute — the same
      // form the footer assertion above already matches. What matters is that
      // the edge exists, not how the route file spells it.
      const linksUp = (source: string) =>
        source.includes('href="/automate"') || source.includes("href: '/automate'")
      expect(linksUp(read(HUB_ROUTE))).toBe(true)
      expect(linksUp(read(LEAF_ROUTE))).toBe(true)
    })

    it('the index route exists', () => {
      expect(existsSync(INDEX_ROUTE)).toBe(true)
    })

    it('the index is generated from the matrix, not a hardcoded list', () => {
      expect(read(INDEX_ROUTE)).toContain('automationClients')
    })
  })

  describe('the leaf is inside the site graph', () => {
    const src = read(LEAF_ROUTE)

    it('mounts the shared header and footer', () => {
      expect(src).toContain('LandingHeader')
      expect(src).toContain('LandingFooter')
    })

    it('links up to its hub', () => {
      expect(src).toContain('/automate/${client}`')
    })

    it('still links to both parents', () => {
      // `/docs/mcp/<client>` was the second parent until it was retired into
      // `/automate/<client>` — the same job off the same array. The reference
      // page is still the edge out of the cluster, so the link stayed and only
      // its depth changed.
      expect(src).toContain("'/docs/mcp'")
      expect(src).toContain('/socials/${platform}`')
    })
  })

  describe('reciprocal edges from the parents', () => {
    it('the socials template renders the automate block', () => {
      const src = read(SOCIALS_TEMPLATE)
      expect(src).toContain('automateLinkLabel')
      expect(src).toContain('automations')
    })

    it('every socials route feeds the block from the matrix', () => {
      const slugs = [
        'linkedin',
        'x',
        'instagram',
        'facebook',
        'youtube',
        'tiktok',
        'threads',
        'pinterest',
      ]
      for (const slug of slugs) {
        const src = read(join(root, `src/app/[locale]/(public)/socials/${slug}/page.tsx`))
        expect(src).toContain(`automationClientsForPlatform('${slug}')`)
      }
    })

    it('the client hub renders its platform grid', () => {
      // This assertion used to read `/docs/mcp/<client>`, which carried the
      // same eight links. That page is gone; the hub is where the client-first
      // reader lands now, and the grid is the edge into the leaves.
      const src = read(HUB_ROUTE)
      expect(src).toContain('automationPlatformsForClient')
      expect(src).toContain('href={p.href')
    })

    // The point of the edge: a platform with a pair must be reachable from the
    // platform page, which is where the platform-first reader lands.
    it('every pair is reachable from its platform', () => {
      for (const { client, platform } of AUTOMATION_MATRIX) {
        const links = automationClientsForPlatform(platform)
        expect(links.map((l) => l.client)).toContain(client)
        expect(links.map((l) => l.href)).toContain(`/automate/${client}/${platform}`)
      }
    })

    it('a platform with no pair gets no block', () => {
      // Every platform in the rules file now has a pair, so this guards the
      // render-nothing path with a platform Antwork does not post to at all.
      expect(automationClientsForPlatform('mastodon')).toEqual([])
    })
  })


  /**
   * The second half of the graph. `/socials` reached its own eight children
   * and `/pricing` and nothing else, and `/docs/mcp` took links from both hubs
   * without returning one, so the reference was a sink. Both hubs now point at
   * each other's members, not just at each other.
   */
  describe('cross-cluster edges', () => {
    it('the socials hub links to every agent hub', () => {
      const src = read(SOCIALS_HUB)
      // Rendered from the `agents` prop rather than a literal list, so assert
      // the route builds that prop from the matrix.
      expect(src).toContain('agents.map')
      const route = read(SOCIALS_HUB_ROUTE)
      expect(route).toContain('automationClients()')
      expect(route).toContain('`/automate/${client}`')
    })

    it('the socials hub carries the onward row', () => {
      const src = read(SOCIALS_HUB)
      for (const href of ['/automate', '/docs/mcp', '/docs/skills', '/pricing']) {
        expect(src).toContain(`href="${href}"`)
      }
    })

    it('the socials hub numbers come from the rules file', () => {
      const route = read(SOCIALS_HUB_ROUTE)
      expect(route).toContain('getPlatformFacts(')
      // A literal ceiling on the hub is the drift this replaced.
      expect(read(SOCIALS_HUB)).not.toMatch(/textLimit:\s*\d/)
    })

    it('the automate index links down to each platform page', () => {
      const src = read(INDEX_ROUTE)
      expect(src).toContain('`/socials/${slug}`')
      expect(src).toContain('getPlatformFacts(')
    })

    it('the docs reference links back to both hubs', () => {
      for (const route of [DOCS_MCP_ROUTE, DOCS_CLI_ROUTE]) {
        const src = read(route)
        expect(src).toContain("href: '/automate'")
        expect(src).toContain("href: '/socials'")
      }
    })
  })

  describe('sitemap', () => {
    const src = read(SITEMAP_CONFIG)

    it('emits the hubs as well as the leaves', () => {
      expect(src).toContain('`/automate/${client}`')
      expect(src).toContain('`/automate/${client}/${platform}`')
    })

    it('derives the hubs from the parsed pairs', () => {
      expect(src).toContain('automationHubs')
    })
  })
})
