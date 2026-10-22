/**
 * The /socials/<platform> landing copy (src/components/socials/socials-content.ts).
 *
 * The pages promise things about a real product, so the rules in that file's
 * header are pinned here: both locales present, every number a token filled
 * from code, every outside claim sourced, and none of the phrasing Antwork has
 * already had to walk back ("viral", "writes for you", AI-generated captions).
 */
import { existsSync } from 'fs'
import { SOCIAL_CONTENT, SOCIAL_COMMON, fill, type L } from '@/components/socials/socials-content'
import { HUB, HUB_PLATFORMS, HUB_WEEK } from '@/components/socials/socials-hub-content'
import { AUTOMATION_URL_SLUGS, hasAutomationLeafPage } from '@/lib/automation-pages'

const VARS = { chars: '3,000', items: 9, images: 9, pdfSize: '100 MB', free: 2, price: 5, days: 30, platform: 'LinkedIn' }

function strings(value: unknown, out: L[] = []): L[] {
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>
    if (typeof o.en === 'string' && typeof o.es === 'string') out.push(o as L)
    else Object.values(o).forEach((v) => strings(v, out))
  }
  return out
}

describe('socials landing copy', () => {
  const entries = Object.entries(SOCIAL_CONTENT)

  it('covers all eight platforms', () => {
    expect(Object.keys(SOCIAL_CONTENT).sort()).toEqual(
      ['facebook', 'instagram', 'linkedin', 'pinterest', 'threads', 'tiktok', 'x', 'youtube'],
    )
  })

  // LinkedIn carries two more: it is the page for "linkedin post scheduler",
  // and the AI-app and PDF questions are what that search asks next.
  it.each(entries)('%s has five or more FAQ answers and sourced outside claims', (_slug, c) => {
    expect(c.faq.length).toBeGreaterThanOrEqual(5)
    for (const item of c.faq) {
      if (item.source) expect(item.source.href).toMatch(/^https:\/\//)
    }
  })

  it.each(entries)('%s ships both locales with every token resolved', (_slug, c) => {
    for (const l of [...strings(c), ...strings(SOCIAL_COMMON)]) {
      for (const text of [l.en, l.es]) {
        expect(text.trim().length).toBeGreaterThan(0)
        expect(fill(text, VARS)).not.toMatch(/\{\w+\}/)
      }
    }
  })

  it('links the formats band to a tool page that exists', () => {
    for (const [, c] of entries) {
      if (!c.formats) continue
      expect(existsSync(`src/app/[locale]/(public)${c.formats.tool.href}/page.tsx`)).toBe(true)
    }
  })

  // The keyword each page is built to rank for, in the three places Google
  // reads first. LinkedIn targets the scheduler search in both locales;
  // Instagram's Spanish page targets "programar publicaciones de Instagram"
  // (590/mo in Spain, DataForSEO 2026-10).
  it.each([
    ['linkedin', 'en', 'linkedin post scheduler'],
    ['linkedin', 'en', 'schedule linkedin posts'],
    ['linkedin', 'es', 'programar publicaciones en linkedin'],
    ['instagram', 'es', 'programar publicaciones de instagram'],
  ] as const)('%s (%s) targets "%s" in title, H1 and lede', (slug, locale, keyword) => {
    const c = SOCIAL_CONTENT[slug]
    for (const l of [c.meta.title, c.h1, c.lede]) {
      expect(fill(l[locale], VARS).toLowerCase()).toContain(keyword)
    }
  })

  it('links the scheduler comparison to pages that exist', () => {
    for (const [, c] of entries) {
      for (const { href } of c.scheduler?.links ?? []) {
        if (href.startsWith('/tools/')) {
          expect(existsSync(`src/app/[locale]/(public)${href}/page.tsx`)).toBe(true)
          continue
        }
        const compare = href.match(/^\/compare\/([\w-]+)$/)
        const automate = href.match(/^\/automate\/([\w-]+)\/([\w-]+)$/)
        if (compare) {
          for (const locale of ['en', 'es']) expect(existsSync(`content/compare/${locale}/${compare[1]}.mdx`)).toBe(true)
        } else if (automate) {
          const client = Object.entries(AUTOMATION_URL_SLUGS).find(([, slug]) => slug === automate[1])?.[0] ?? automate[1]
          expect(hasAutomationLeafPage(client, automate[2])).toBe(true)
        } else {
          throw new Error(`unexpected scheduler link ${href}`)
        }
      }
    }
  })

  // Plans are changing: the LinkedIn and Instagram pages say only that the
  // first accounts are free. No per-account price, no post-cap claim.
  it.each(['linkedin', 'instagram'] as const)('%s copy types no price and no post cap', (slug) => {
    const text = strings(SOCIAL_CONTENT[slug]).map((l) => `${l.en} ${l.es}`).join(' ')
    expect(text).not.toContain('{price}')
    expect(text).not.toMatch(/\$\d|\d\s?\$/)
    expect(text.toLowerCase()).not.toMatch(/post cap|tope mensual/)
  })

  it.each(entries)('%s avoids claims the product does not back', (_slug, c) => {
    const all = strings(c).map((l) => `${l.en} ${l.es}`).join(' ').toLowerCase()
    for (const banned of ['viral', 'writes for you', 'written for you', 'ai-generated captions', 'escribe por ti']) {
      expect(all).not.toContain(banned)
    }
  })
})

describe('socials hub copy', () => {
  const all = strings([HUB, HUB_PLATFORMS, HUB_WEEK])

  it('ships both locales with every token resolved', () => {
    for (const l of all) {
      for (const text of [l.en, l.es]) {
        expect(text.trim().length).toBeGreaterThan(0)
        expect(fill(text, VARS)).not.toMatch(/\{\w+\}/)
      }
    }
  })

  it('lists every platform page exactly once', () => {
    expect(HUB_PLATFORMS.map((p) => p.slug).sort()).toEqual(Object.keys(SOCIAL_CONTENT).sort())
  })

  it('types no billing number and avoids claims the product does not back', () => {
    const text = all.map((l) => `${l.en} ${l.es}`).join(' ').toLowerCase()
    expect(text).not.toMatch(/\$\d|\d\s?\$/)
    for (const banned of ['viral', 'writes for you', 'written for you', 'escribe por ti']) {
      expect(text).not.toContain(banned)
    }
  })
})
