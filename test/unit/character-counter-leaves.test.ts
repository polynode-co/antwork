import { readFileSync, existsSync } from 'fs'
import { join } from 'path'
import { COUNTER_LEAVES, counterLeafPath, counterParams } from '@/components/tools/character-counter/leaves'
import { toolsForPlatform, type SocialSlug } from '@/lib/cross-links'
import { weightedLength } from '@/lib/platforms/common/weighted-count'
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations'
import en from '@/messages/en.json'
import es from '@/messages/es.json'
// Public platforms only: a gated one (src/lib/platforms/gated.ts) has no page, count or list entry yet.
import { PUBLIC_PLATFORMS } from '@/lib/platforms/gated'

/**
 * The per-platform character counters (`/tools/character-counter/twitter`,
 * `/instagram`). Every number in their copy is a `{placeholder}` that
 * `counterParams` fills from the rules file, so a limit corrected there is
 * corrected on the page; a typed number would be one more copy to drift.
 */

const PUBLIC = join(process.cwd(), 'src/app/[locale]/(public)')

type LeafCopy = Record<string, unknown>
const leavesOf = (messages: typeof en) =>
  (messages.tools as unknown as { characterCounterLeaf: Record<string, LeafCopy> }).characterCounterLeaf

function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings)
  return []
}

/** Digits that are not a year ("December 2025") or part of a brand ("t.co"). */
const typedNumber = (text: string) => /\d/.test(text.replace(/\b20\d\d\b/g, ''))

describe('character counter leaves', () => {
  it.each(COUNTER_LEAVES)('$slug has a static route rendering its own leaf', (leaf) => {
    const file = join(PUBLIC, counterLeafPath(leaf), 'page.tsx')
    expect(existsSync(file)).toBe(true)
    const source = readFileSync(file, 'utf8')
    expect(source).toContain(`counterLeafFor('${leaf.platform}')`)
    expect(source).toContain('<CounterLeafPage')
  })

  it('X lives at /twitter, the name people search', () => {
    expect(COUNTER_LEAVES.find((l) => l.platform === 'x')?.slug).toBe('twitter')
  })

  it.each([['en', en], ['es', es]] as const)('%s copy only uses placeholders the data fills, and types no number', (_, messages) => {
    const leaves = leavesOf(messages)
    for (const leaf of COUNTER_LEAVES) {
      const params = counterParams(leaf.platform)
      const copy = leaves[leaf.slug]
      expect(copy).toBeTruthy()
      for (const text of strings(copy)) {
        for (const [, key] of text.matchAll(/\{(\w+)\}/g)) {
          expect({ leaf: leaf.slug, key, value: String(params[key] ?? '') }).toEqual(
            expect.objectContaining({ value: expect.stringMatching(/\S/) }),
          )
        }
        expect({ leaf: leaf.slug, text, typed: typedNumber(text) }).toEqual(expect.objectContaining({ typed: false }))
      }
    }
  })

  it('the X numbers the copy states are the ones the counter enforces', () => {
    const p = counterParams('x')
    expect(p.limit).toBe(PLATFORM_TEXT_LIMITS.x.toLocaleString('en'))
    expect(weightedLength('x', 'https://example.com/a/very/long/path?with=tracking&and=more')).toBe(p.url)
    expect(weightedLength('x', '😀')).toBe(p.heavy)
    expect(weightedLength('x', '日')).toBe(p.heavy)
    expect(weightedLength('x', 'a')).toBe(p.light)
    // Cyrillic and Arabic sit in the light range, which the copy says.
    expect(weightedLength('x', 'Ж')).toBe(p.light)
    expect(weightedLength('x', 'ب')).toBe(p.light)
  })

  it('the socials page of a leaf platform links the leaf, not the hub', () => {
    for (const leaf of COUNTER_LEAVES) {
      const link = toolsForPlatform(leaf.platform as SocialSlug).find((l) => l.tool === 'character-counter')
      expect(link?.href).toBe(counterLeafPath(leaf))
    }
  })

  it('every leaf ships an FAQ in both locales', () => {
    for (const messages of [en, es]) {
      for (const leaf of COUNTER_LEAVES) {
        const copy = leavesOf(messages)[leaf.slug] as { faq: { items: unknown[] } }
        expect(copy.faq.items.length).toBeGreaterThanOrEqual(3)
      }
    }
  })
})

describe('counter row labels', () => {
  // The counter lists every platform in the rules file and names each from
  // the best-time tool's labels; a missing key renders the raw key path
  // (Telegram did, 2026-10-26).
  it.each([['en', en], ['es', es]] as const)('names every platform in %s', (_locale, messages) => {
    const labels = messages.tools.bestTimeToPost.component.platforms as Record<string, string>
    for (const platform of PUBLIC_PLATFORMS) {
      expect(labels[platform === 'x' ? 'twitter' : platform]).toBeTruthy()
    }
  })
})
