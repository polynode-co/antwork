import { readFileSync, existsSync } from 'fs'
import { join } from 'path'
import {
  PLATFORM_TOOLS,
  SOCIAL_SLUGS,
  platformsForTool,
  toolsForPlatform,
} from '@/lib/cross-links'
import { ENGAGEMENT_LEAVES, leafBenchmark, leafPath } from '@/components/tools/engagement-calculator/leaves'
import { SOLUTION_FEATURES, SOLUTION_SLUGS, solutionSiblings } from '@/lib/solution-links'
import en from '@/messages/en.json'
import es from '@/messages/es.json'

/**
 * The structural cross-links from #590: socials <-> tools, and solutions ->
 * siblings + features. Wiring, not behaviour. The failure this prevents is a
 * link to a page that does not exist or that only answers with a redirect
 * (`/tools/best-time-to-post/x`, `/features`, `/solutions` all do), which a
 * crawler pays a hop for and a reader never notices.
 */

const root = process.cwd()
const PUBLIC = join(root, 'src/app/[locale]/(public)')
const routeExists = (href: string) => existsSync(join(PUBLIC, href, 'page.tsx'))
const read = (p: string) => readFileSync(p, 'utf8')

const REDIRECT_SOURCES = new Set(
  [...read(join(root, 'next.config.mjs')).matchAll(/source:\s*'([^']+)'/g)].map((m) => m[1])
)

function assertLinkable(href: string) {
  expect({ href, exists: routeExists(href) }).toEqual({ href, exists: true })
  expect({ href, redirected: REDIRECT_SOURCES.has(href) }).toEqual({ href, redirected: false })
}

const toolHrefs = SOCIAL_SLUGS.flatMap((slug) => toolsForPlatform(slug).map((l) => l.href))

describe('socials <-> tools', () => {
  it('every socials slug has a page', () => {
    for (const slug of SOCIAL_SLUGS) assertLinkable(`/socials/${slug}`)
  })

  it('every platform gets at least the best-time leaf and the counter', () => {
    for (const slug of SOCIAL_SLUGS) {
      const tools = toolsForPlatform(slug).map((l) => l.tool)
      expect(tools).toEqual(expect.arrayContaining(['best-time-to-post', 'character-counter']))
    }
  })

  it('every tool link resolves to a real, non-redirected page', () => {
    expect(toolHrefs.length).toBeGreaterThan(SOCIAL_SLUGS.length)
    for (const href of toolHrefs) assertLinkable(href)
  })

  it('X links the twitter leaf, never the redirected /x one', () => {
    expect(toolHrefs).toContain('/tools/best-time-to-post/twitter')
    expect(toolHrefs).not.toContain('/tools/best-time-to-post/x')
  })

  it('the graph is reciprocal: a tool links back to every platform that links to it', () => {
    for (const slug of SOCIAL_SLUGS) {
      for (const { tool } of toolsForPlatform(slug)) {
        expect(platformsForTool(tool)).toContain(slug)
      }
    }
  })

  it('every socials route feeds the tools block from the derivation', () => {
    for (const slug of SOCIAL_SLUGS) {
      expect(read(join(PUBLIC, 'socials', slug, 'page.tsx'))).toContain(
        `tools={toolsForPlatform('${slug}')}`
      )
    }
  })

  it('every multi-platform tool page renders its platform links', () => {
    for (const tool of PLATFORM_TOOLS) {
      expect(read(join(PUBLIC, 'tools', tool, 'page.tsx'))).toContain(
        `<PlatformPages locale={locale} platforms={platformsForTool('${tool}')} />`
      )
    }
  })

  it('every best-time leaf links back to its own platform page', () => {
    for (const slug of SOCIAL_SLUGS) {
      const leaf = toolsForPlatform(slug).find((l) => l.tool === 'best-time-to-post')!
      expect(read(join(PUBLIC, leaf.href, 'page.tsx'))).toContain(
        `<PlatformPages locale={locale} platforms={['${slug}']} />`
      )
    }
  })
})

describe('engagement calculator leaves', () => {
  it('every leaf is a real page whose opening pair has a published benchmark', () => {
    for (const leaf of ENGAGEMENT_LEAVES) {
      assertLinkable(leafPath(leaf))
      expect({ leaf: leaf.slug, scored: !!leafBenchmark(leaf) }).toEqual({ leaf: leaf.slug, scored: true })
      expect(SOCIAL_SLUGS as readonly string[]).toContain(leaf.slug)
    }
  })

  it('the socials page of a leaf platform links the leaf, not the hub', () => {
    for (const leaf of ENGAGEMENT_LEAVES) {
      const link = toolsForPlatform(leaf.slug as (typeof SOCIAL_SLUGS)[number]).find(
        (l) => l.tool === 'engagement-calculator'
      )
      expect(link?.href).toBe(leafPath(leaf))
    }
  })

  it('every leaf route renders the shared leaf page for its own platform', () => {
    for (const leaf of ENGAGEMENT_LEAVES) {
      const source = read(join(PUBLIC, leafPath(leaf), 'page.tsx'))
      expect(source).toContain(`leafFor('${leaf.platform}')`)
      expect(source).toContain('<EngagementLeafPage')
    }
  })

  it('every leaf has copy in both locales', () => {
    for (const messages of [en, es]) {
      const m = (messages.tools as Record<string, unknown>).engagementCalculatorLeaf as Record<
        string,
        { meta: { title: string }; definitions: Record<string, string>; faq: { items: unknown[] } }
      >
      for (const leaf of ENGAGEMENT_LEAVES) {
        expect(m[leaf.slug]?.meta.title).toBeTruthy()
        expect(m[leaf.slug].definitions[leaf.denominator]).toBeTruthy()
        expect(m[leaf.slug].faq.items.length).toBeGreaterThan(2)
      }
    }
  })
})

describe('solutions -> siblings + features', () => {
  const keyOf = (slug: string) => slug.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())

  it('every solution and feature link resolves to a real, non-redirected page', () => {
    for (const slug of SOLUTION_SLUGS) {
      assertLinkable(`/solutions/${slug}`)
      expect(solutionSiblings(slug)).not.toContain(slug)
      expect(solutionSiblings(slug)).toHaveLength(SOLUTION_SLUGS.length - 1)
      expect(SOLUTION_FEATURES[slug].length).toBeGreaterThan(0)
      for (const f of SOLUTION_FEATURES[slug]) assertLinkable(`/features/${f}`)
    }
  })

  it('every card has copy in both locales', () => {
    for (const messages of [en, es]) {
      const m = messages.solutionLinks as {
        solutions: Record<string, { title: string; description: string }>
        features: Record<string, { title: string; description: string }>
      }
      for (const slug of SOLUTION_SLUGS) expect(m.solutions[keyOf(slug)]?.title).toBeTruthy()
      for (const f of Object.values(SOLUTION_FEATURES).flat()) {
        expect(m.features[keyOf(f)]?.description).toBeTruthy()
      }
    }
  })

  it('every solution page renders the shared block', () => {
    for (const slug of SOLUTION_SLUGS) {
      expect(read(join(root, 'src/components/solutions/pages', `${slug}-solution.tsx`))).toContain(
        `<SolutionCrossLinks current="${slug}"`
      )
    }
  })
})
