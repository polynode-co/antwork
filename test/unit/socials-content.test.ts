/**
 * The /socials/<platform> landing copy (src/components/socials/socials-content.ts).
 *
 * The pages promise things about a real product, so the rules in that file's
 * header are pinned here: both locales present, every number a token filled
 * from code, every outside claim sourced, and none of the phrasing Antwork has
 * already had to walk back ("viral", "writes for you", AI-generated captions).
 */
import { SOCIAL_CONTENT, SOCIAL_COMMON, fill, type L } from '@/components/socials/socials-content'
import { HUB, HUB_PLATFORMS, HUB_WEEK } from '@/components/socials/socials-hub-content'

const VARS = { chars: '3,000', items: 9, free: 2, price: 5, days: 30, platform: 'LinkedIn' }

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

  it.each(entries)('%s has five FAQ answers and sourced outside claims', (_slug, c) => {
    expect(c.faq).toHaveLength(5)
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
