import { readFileSync, existsSync, readdirSync } from 'fs'
import { join } from 'path'
import { networkHref } from '@/components/landing/v5/constellation-marks'
import { SOCIAL_SLUGS } from '@/lib/cross-links'
import {
  AUTOMATION_LEAF_PAGES,
  AUTOMATION_MATRIX,
  LEAF_ANGLE,
  PLATFORM_ANGLE,
  automationClients,
  AUTOMATION_URL_SLUGS,
  AUTOMATE_STANDALONE_SOURCES,
  automateSourcesByKind,
  standaloneSourcesForPlatform,
  automationClientsForPlatform,
  automationPlatformsForClient,
  automationSlug,
  clientFromSlug,
  hasAutomationLeafPage,
  SOURCE_KINDS,
} from '@/lib/automation-pages'
import { SOURCE_GROUPS, siteNav } from '@/lib/site-nav'
// Public platforms only: a gated one (src/lib/platforms/gated.ts) has no page, count or list entry yet.
import { PUBLIC_PLATFORMS } from '@/lib/platforms/gated'
import { socialsPath } from '@/components/socials/socials-content'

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
// The footer's directory: a server component, so its hrefs are literal here.
const FOOTER = join(root, 'src/components/landing/ai-native/site-footer.tsx')
const HEADER_VIEW = join(root, 'src/components/landing/ai-native/landing-header-view.tsx')
const HEADER_SERVER = join(root, 'src/components/landing/ai-native/landing-header.tsx')
const HEADER_MENUS = join(root, 'src/components/landing/ai-native/header-menus.tsx')
const NEXT_CONFIG = join(root, 'next.config.mjs')
const SOCIALS_TEMPLATE = join(root, 'src/components/socials/social-page-template.tsx')
const AGENT_CARD = join(root, 'src/components/socials/agent-links-card.tsx')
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
    // The header is on every public page, so its nav link and its menus are
    // the sitewide entry: the index from the nav, every hub from the menus.
    // The footer (M1) links four hubs by name and the cluster's neighbours,
    // not the whole list.
    it('the header links into the cluster index', () => {
      expect(read(HEADER_VIEW)).toContain("href: '/automate'")
      expect(read(HEADER_MENUS)).toContain('href="/automate"')
    })

    // The menus' source and network lists are derived on the server
    // (`siteNav()`), so every hub is linked from every page and a new source
    // or platform needs no header edit.
    it('the header menus list every source hub', () => {
      const nav = siteNav()
      expect(nav.sourceGroups.flatMap((g) => g.links.map((l) => l.href)).sort()).toEqual(
        [
          ...automationClients().map((c) => `/automate/${automationSlug(c)}`),
          ...AUTOMATE_STANDALONE_SOURCES.map((s) => `/automate/${s.slug}`),
        ].sort()
      )
      // Grouped in SOURCE_KINDS order within each column.
      const sources = automateSourcesByKind().flatMap((g) => g.sources)
      for (const group of nav.sourceGroups) {
        const kinds = SOURCE_GROUPS.find((g) => g.id === group.id)!.kinds as readonly string[]
        expect(group.links.map((l) => l.href)).toEqual(sources.filter((s) => kinds.includes(s.kind)).map((s) => s.href))
      }
    })

    it('the header menus list every network hub', () => {
      expect(siteNav().networks.map((l) => l.href)).toEqual(
        PUBLIC_PLATFORMS.map((p) => socialsPath(p))
      )
      for (const p of PUBLIC_PLATFORMS) {
        expect(existsSync(join(root, `src/app/[locale]/(public)${socialsPath(p)}/page.tsx`))).toBe(true)
      }
      expect(read(HEADER_MENUS)).toContain('href="/socials"')
    })

    // Every page the footer's directory names has to exist, or the one link
    // on every page goes to a 404.
    it('the footer directory links to pages that exist', () => {
      // Twelve cells: eleven pages on this site and the repository (`REPOSITORY_URL`).
      const hrefs = [...read(FOOTER).matchAll(/href: '([^']+)'/g)].map((m) => m[1])
      expect(hrefs.length).toBe(11)
      expect(read(FOOTER)).toContain("key: 'github', href: REPOSITORY_URL")
      for (const href of hrefs) {
        const dir = join(root, 'src/app/[locale]/(public)', href)
        const dynamicHub = join(root, 'src/app/[locale]/(public)/automate/[client]/page.tsx')
        const isHub = /^\/automate\/[a-z0-9-]+$/.test(href) && existsSync(dynamicHub)
        expect(existsSync(join(dir, 'page.tsx')) || existsSync(join(dir, 'layout.tsx')) || isHub).toBe(true)
      }
      for (const href of hrefs.filter((h) => h.startsWith('/automate/'))) {
        expect(automationClients().map((c) => `/automate/${automationSlug(c)}`)).toContain(href)
      }
      expect(hrefs).toEqual(expect.arrayContaining(['/socials', '/integrations', '/compare', '/docs']))
    })

    // A client module importing the server half would pull the whole
    // /automate copy into the browser bundle, and nothing else would notice.
    // The header is split the same way, for the same reason.
    describe.each(['landing-footer', 'landing-header'])('no client module imports the server %s', (mod) => {
      it('holds', () => {
        const walk = (dir: string): string[] =>
          readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
            e.isDirectory() ? walk(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []
          )
        const importer = new RegExp(`from '@/components/landing/ai-native/${mod}'|from '\\./${mod}'`)
        const offenders = walk(join(root, 'src')).filter((f) => {
          const src = read(f)
          return /^['"]use client['"]/.test(src.trimStart()) && importer.test(src)
        })
        expect(offenders).toEqual([])
      })
    })

    // The header's AI agents menu splits the same hubs into four columns.
    // Every kind lands in exactly one, so a new kind cannot fall out of the
    // menu unnoticed, and the columns together are every source hub.
    it('the header menu groups every source hub, each kind once', () => {
      const grouped = SOURCE_GROUPS.flatMap((g) => [...g.kinds]).sort()
      expect(grouped).toEqual([...SOURCE_KINDS].sort())
      const nav = siteNav()
      expect(nav.sourceGroups.flatMap((g) => g.links.map((l) => l.href)).sort()).toEqual(
        automateSourcesByKind().flatMap((g) => g.sources.map((s) => s.href)).sort()
      )
      for (const link of [...nav.sourceGroups.flatMap((g) => g.links), ...nav.networks]) {
        expect(link.logo).toBeTruthy()
        expect(existsSync(join(root, 'public', link.logo!))).toBe(true)
      }
    })

    it('the header renders the derived lists, not a hand-kept copy', () => {
      expect(read(HEADER_SERVER)).toContain('siteNav()')
      const menus = read(HEADER_MENUS)
      expect(menus).toContain('nav.sourceGroups')
      expect(menus).toContain('nav.networks')
      expect(menus).not.toMatch(/href: '\/automate\/[a-z0-9-]+'/)
      expect(menus).not.toMatch(/href: '\/socials\/[a-z0-9-]+'/)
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
      expect(src).toContain('/automate/${slug}`')
      expect(src).toContain('automationSlug(client)')
    })

    it('still links to both parents', () => {
      // `/docs/mcp/<client>` was the second parent until it was retired into
      // `/automate/<client>` — the same job off the same array. The reference
      // page is still the edge out of the cluster, so the link stayed and only
      // its depth changed.
      expect(src).toContain("'/docs/mcp'")
      expect(src).toContain('socialsPath(platform)')
    })
  })

  describe('reciprocal edges from the parents', () => {
    it('the socials template renders the automate block', () => {
      const src = read(SOCIALS_TEMPLATE)
      expect(src).toContain('<AgentLinksCard')
      expect(src).toContain('items={automations}')
    })

    it('every socials route feeds the block from the matrix', () => {
      for (const slug of SOCIAL_SLUGS) {
        const src = read(join(root, `src/app/[locale]/(public)${socialsPath(slug)}/page.tsx`))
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

    // Claude's hub links its own guides by the job, ahead of every other band,
    // and answers "Is it free?" from the plan table, on the page and in the
    // FAQPage data alike.
    it('the Claude hub leads with its guides and answers "Is it free?"', () => {
      const src = read(HUB_ROUTE)
      expect(src).toContain("return client === 'claude-desktop'\n}")
      expect(src.indexOf('{guidesFirst ? platformsBand : null}')).toBeGreaterThan(src.indexOf('<DotFieldHero'))
      expect(src.indexOf('{guidesFirst ? platformsBand : null}')).toBeLessThan(src.indexOf('id="prompts"'))
      expect(src).toContain('guideLink: (p: string, c: string) => `Post to ${p} from ${c}`')
      expect(src).toContain('guideLink: (p: string, c: string) => `Publica en ${p} desde ${c}`')
      expect(src).toContain('freePlanFaq(l, c.name)')
      expect(src).toContain('{ question: free.question, answer: free.answer }')
      expect(automationPlatformsForClient('claude-desktop').filter((p) => p.href.startsWith('/automate/claude/'))).toHaveLength(
        AUTOMATION_LEAF_PAGES.filter((p) => p.client === 'claude-desktop').length
      )
    })

    // The point of the edge: every agent that drives a platform must be
    // reachable from the platform page, which is where the platform-first
    // reader lands. It used to land on the pair's own page; for 62 of the 64
    // pairs that page is gone, so the edge now ends at the client hub, which
    // carries the install steps the button is promising.
    it('every agent is reachable from its platform', () => {
      for (const { client, platform } of AUTOMATION_MATRIX) {
        const links = automationClientsForPlatform(platform)
        expect(links.map((l) => l.client)).toContain(client)
        expect(links.map((l) => l.href)).toContain(
          hasAutomationLeafPage(client, platform)
            ? `/automate/${automationSlug(client)}/${platform}`
            : `/automate/${automationSlug(client)}`
        )
      }
    })

    // The mirror, which nothing asserted before: the hub grid is the edge from
    // a client to the platforms it drives.
    it('every platform is reachable from its agent hub', () => {
      for (const { client, platform } of AUTOMATION_MATRIX) {
        const links = automationPlatformsForClient(client)
        expect(links.map((l) => l.platform)).toContain(platform)
        expect(links.map((l) => l.href)).toContain(
          hasAutomationLeafPage(client, platform)
            ? `/automate/${automationSlug(client)}/${platform}`
            : networkHref(platform)
        )
      }
    })

    // The regression this whole change exists to prevent. 64 pairs each had a
    // page, all of them thin, and the two helpers emitted a two-segment URL for
    // every one. If a helper starts doing that again for a pair with no page,
    // the link 301s straight back to the page the reader was already on.
    it('no helper links to a pair that has no page', () => {
      const twoSegment = /^\/automate\/[^/]+\/[^/]+$/
      for (const { client, platform } of AUTOMATION_MATRIX) {
        for (const href of [
          ...automationClientsForPlatform(platform).map((l) => l.href),
          ...automationPlatformsForClient(client).map((l) => l.href),
        ]) {
          if (!twoSegment.test(href)) continue
          const [, , c, p] = href.split('/')
          expect(hasAutomationLeafPage(clientFromSlug(c) ?? '', p)).toBe(true)
        }
      }
    })

    it('a platform with no pair gets no block', () => {
      // Every platform in the rules file now has a pair, so this guards the
      // render-nothing path with a platform Antwork does not post to at all.
      expect(automationClientsForPlatform('myspace')).toEqual([])
    })

    // Zapier, Telegram and WhatsApp have their own /automate pages but no rows
    // in the matrix, so the socials card used to leave them out.
    it('the socials route adds the standalone sources', () => {
      expect(read(join(root, 'src/components/socials/social-route.tsx'))).toContain('standaloneSourcesForPlatform(slug)')
    })

    it('every standalone source is listed where it can post, linking to its own page', () => {
      for (const platform of PUBLIC_PLATFORMS) {
        const links = standaloneSourcesForPlatform(platform)
        for (const s of AUTOMATE_STANDALONE_SOURCES) {
          const listed = links.find((l) => l.client === s.slug)
          const expected = s.slug !== platform && !(s.cannotPostTo ?? []).includes(platform as never)
          expect([platform, s.slug, Boolean(listed)]).toEqual([platform, s.slug, expected])
          if (listed) {
            expect(listed.href).toBe(`/automate/${s.slug}`)
            expect(existsSync(join(root, 'public', s.logo))).toBe(true)
          }
        }
      }
      expect(standaloneSourcesForPlatform('telegram').map((l) => l.client)).not.toContain('telegram')
      expect(standaloneSourcesForPlatform('tiktok').map((l) => l.client)).not.toContain('zapier')
      expect(standaloneSourcesForPlatform('linkedin').map((l) => l.client)).toEqual(['zapier', 'telegram', 'whatsapp'])
      expect(standaloneSourcesForPlatform('myspace')).toEqual([])
    })

    it('every platform Antwork posts to has a pair', () => {
      for (const platform of PUBLIC_PLATFORMS) {
        expect(automationClientsForPlatform(platform).length).toBeGreaterThan(0)
      }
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
      expect(src).toContain('items={agents}')
      const route = read(SOCIALS_HUB_ROUTE)
      expect(route).toContain('automationClients()')
      expect(route).toContain('`/automate/${automationSlug(client)}`')
    })

    // The onward row's docs and pricing links were the footer's, a few pixels
    // lower, and went with it (2026-10-09). The edge that matters is the one up
    // to the cluster head, which the agent card's "All AI agents" carries.
    it('the socials pages link up to /automate from the agent card', () => {
      expect(read(AGENT_CARD)).toContain('href="/automate"')
      expect(read(SOCIALS_HUB)).toContain('<AgentLinksCard')
      expect(read(SOCIALS_TEMPLATE)).toContain('<AgentLinksCard')
    })

    // The hub no longer shows per-platform limits (the platform pages do), so
    // the guard left is the one against typing a ceiling into it.
    it('the socials hub types no platform numbers', () => {
      expect(read(SOCIALS_HUB)).not.toMatch(/textLimit:\s*\d/)
    })

    it('the automate index links down to each platform page', () => {
      const src = read(INDEX_ROUTE)
      expect(src).toContain('networkHref(slug)')
      expect(src).toContain('getPlatformFacts(')
      // Every platform with a /socials page links to it; one without (Bluesky)
      // to its section of the platform reference, never to a 404.
      for (const slug of PUBLIC_PLATFORMS) {
        const href = networkHref(slug)
        if (href.startsWith('/socials/')) {
          expect(existsSync(join(root, `src/app/[locale]/(public)${href}/page.tsx`))).toBe(true)
        } else {
          expect(href).toBe(`/docs/platforms#${slug}`)
        }
      }
    })

    it('the docs reference links back to both hubs', () => {
      for (const route of [DOCS_MCP_ROUTE, DOCS_CLI_ROUTE]) {
        const src = read(route)
        expect(src).toContain("href: '/automate'")
        expect(src).toContain("href: '/socials'")
      }
    })
  })

  /**
   * The leaves are the pages with copy of their own, so three things
   * must hold for every one of them, and each has already gone wrong once in
   * this cluster's history:
   *
   * - it says something of its own (a leaf without copy is one of the 128),
   * - it is linked sitewide by the query it answers, and
   * - no retired-pair redirect catches it. Redirects run before routing, so a
   *   pair that gains a page but stays in its redirect group is unreachable
   *   while every test that renders the page still passes. That is exactly
   *   what adding the three ChatGPT leaves would have done.
   */
  describe('every leaf', () => {
    it('has its own copy in both locales', () => {
      for (const { client, platform } of AUTOMATION_LEAF_PAGES) {
        const entry = LEAF_ANGLE[`${client}/${platform}`]
        expect(entry).toBeDefined()
        for (const l of ['en', 'es'] as const) {
          expect(entry[l].answer.length).toBeGreaterThan(200)
          expect(entry[l].faq.length).toBeGreaterThan(0)
          expect(entry[l].title).toContain('Antwork')
          // One headline pattern across the set.
          expect(entry[l].h1[0]).toMatch(l === 'en' ? /^Post to / : /^Publica en /)
          // The line under the H1 is about this pair, not shared platform trivia.
          expect(entry[l].subhead.length).toBeGreaterThan(60)
          expect(entry[l].subhead).not.toBe(PLATFORM_ANGLE[platform][l].lede)
          // The two facts beside the short answer.
          expect(PLATFORM_ANGLE[platform][l].keyFacts?.length).toBe(2)
        }
      }
    })

    it('has no copy entry without a page', () => {
      for (const key of Object.keys(LEAF_ANGLE)) {
        const [client, platform] = key.split('/')
        expect(hasAutomationLeafPage(client, platform)).toBe(true)
      }
    })

    // Evaluates the literal `source` patterns in next.config.mjs rather than
    // importing it, in the same spirit as the sitemap parse below: the config
    // is ESM with build-time side effects, and what matters is the patterns.
    const pairRedirects = () => {
      const cfg = read(NEXT_CONFIG)
      return [...cfg.matchAll(/source:\s*'(\/automate\/[^']*:platform\([^']*)',\s*destination:\s*'[^']*',\s*permanent:\s*(true|false)/g)].map(
        (m) => ({
          pattern: new RegExp(
            '^' + m[1].replace(/:[a-z]+\(([^)]*)\)/g, '($1)').replace(/\//g, '\\/') + '$'
          ),
          permanent: m[2] === 'true',
        })
      )
    }

    it('is not caught by a retired-pair redirect', () => {
      const redirects = pairRedirects()
      expect(redirects.length).toBeGreaterThan(0)
      for (const { client, platform } of AUTOMATION_LEAF_PAGES) {
        const url = `/automate/${automationSlug(client)}/${platform}`
        expect(redirects.filter((r) => r.pattern.test(url))).toEqual([])
      }
    })

    it('leaves every other pair redirected, permanently', () => {
      const redirects = pairRedirects()
      for (const { client, platform } of AUTOMATION_MATRIX) {
        if (hasAutomationLeafPage(client, platform)) continue
        const hits = redirects.filter((r) => r.pattern.test(`/automate/${automationSlug(client)}/${platform}`))
        expect(hits.length).toBe(1)
        expect(hits[0].permanent).toBe(true)
      }
    })
  })

  /**
   * `claude-desktop` is served at `/automate/claude` since 2026-10-09. The old
   * URLs may still be linked from elsewhere, so every one must land on its
   * successor in a single permanent hop, never on a page that 301s again.
   */
  describe('the claude-desktop -> claude rename', () => {
    const cfg = read(NEXT_CONFIG)
    const rules = [...cfg.matchAll(/source:\s*'([^']+)',\s*destination:\s*'([^']+)',\s*permanent:\s*(true|false)/g)].map(
      (m) => ({
        pattern: new RegExp(
          '^' + m[1].replace(/:([a-z]+)\(([^)]*)\)/g, '(?<$1>$2)').replace(/\//g, '\\/') + '$'
        ),
        destination: m[2],
        permanent: m[3] === 'true',
      })
    )
    const resolve = (url: string) => {
      const rule = rules.find((r) => r.pattern.test(url))
      if (!rule) return null
      const groups = url.match(rule.pattern)?.groups ?? {}
      return {
        to: rule.destination.replace(/:([a-z]+)/g, (_, k: string) => groups[k] ?? `:${k}`),
        permanent: rule.permanent,
      }
    }

    it('maps the id to its slug and back', () => {
      expect(AUTOMATION_URL_SLUGS['claude-desktop']).toBe('claude')
      expect(automationSlug('claude-desktop')).toBe('claude')
      expect(clientFromSlug('claude')).toBe('claude-desktop')
      expect(clientFromSlug('claude-code')).toBe('claude-code')
      // The id is not a second address for the same page.
      expect(clientFromSlug('claude-desktop')).toBeNull()
    })

    it('sends every old URL to its successor in one permanent hop', () => {
      for (const locale of ['', '/es', '/en']) {
        const hub = resolve(`${locale}/automate/claude-desktop`)
        expect(hub).toEqual({ to: `${locale ? `/${locale.slice(1)}` : ''}/automate/claude`, permanent: true })
        for (const { client, platform } of AUTOMATION_MATRIX) {
          if (client !== 'claude-desktop') continue
          const hop = resolve(`${locale}/automate/claude-desktop/${platform}`)
          expect(hop?.permanent).toBe(true)
          const prefix = locale ? `/${locale.slice(1)}` : ''
          expect(hop?.to).toBe(
            hasAutomationLeafPage(client, platform)
              ? `${prefix}/automate/claude/${platform}`
              : `${prefix}/automate/claude`
          )
          // The destination renders; it is not caught by another redirect.
          expect(resolve(hop!.to)).toBeNull()
        }
      }
    })

    it('routes the docs alias straight to the new hub', () => {
      expect(resolve('/docs/mcp/claude-desktop')).toEqual({ to: '/automate/claude', permanent: true })
    })
  })

  describe('sitemap', () => {
    const src = read(SITEMAP_CONFIG)

    it('emits the hubs as well as the pages that survived', () => {
      expect(src).toContain('`/automate/${client}`')
      expect(src).toContain('`/automate/${slugOf(client)}/${platform}`')
      expect(src).toContain('slugOf(p.client)')
    })

    it('derives the hubs from the parsed pairs', () => {
      expect(src).toContain('automationHubs')
    })

    it('emits leaves from the leaf list, not from the matrix', () => {
      expect(src).toContain('automationLeaves')
      expect(src).toContain('AUTOMATION_LEAF_PAGES')
    })

    // The config does not import the module — it reads the file as text and
    // slices between string literals. That parse fails SILENTLY: delete
    // `export function isAutomationPair` and `indexOf` returns -1,
    // `slice(start, -1)` runs to the end of the file, the regex still finds
    // every pair, and the zero-pairs throw never fires. It only breaks later,
    // when something else edits the file body. So run the config's own parse
    // here and check it recovers exactly what the module exports.
    it('can still parse both lists out of the module source', () => {
      const lib = read(join(root, 'src/lib/automation-pages.ts'))
      const pairsIn = (from: string, to: string) => [
        ...lib
          .slice(lib.indexOf(from), lib.indexOf(to))
          .matchAll(/\{\s*client:\s*'([a-z0-9-]+)',\s*platform:\s*'([a-z0-9_-]+)'\s*\}/g),
      ]
      expect(pairsIn('AUTOMATION_MATRIX', 'export function isAutomationPair')).toHaveLength(
        AUTOMATION_MATRIX.length
      )
      expect(
        pairsIn('export const AUTOMATION_LEAF_PAGES', 'export function hasAutomationLeafPage')
      ).toHaveLength(AUTOMATION_LEAF_PAGES.length)
    })
  })
})
