import { readFileSync } from 'fs'
import { join } from 'path'
import { generateTags, matchNiches, toTag, formatTags, MAX_CANDIDATES } from '@/components/tools/hashtag-generator/generate'
import { NICHES } from '@/components/tools/hashtag-generator/niches'
import {
  HASHTAG_PLATFORMS,
  HASHTAG_RULES,
  defaultTagCount,
  hashtagParams,
} from '@/components/tools/hashtag-generator/hashtag-rules'
import en from '@/messages/en.json'
import es from '@/messages/es.json'

/**
 * `/tools/hashtag-generator`: a deterministic generator (no model, nothing
 * server-side) and a page whose every per-platform number is cited or derived.
 */

function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings)
  return []
}

type Copy = { meta: unknown; hero: unknown; about: unknown; faq: unknown; rules: unknown; component: { niches: Record<string, string> } }
const copyOf = (messages: typeof en) => (messages.tools as unknown as { hashtagGenerator: Copy }).hashtagGenerator

describe('generateTags', () => {
  it('turns the reader\'s phrases into valid tags, first', () => {
    const tags = generateTags({ topic: 'Coffee shop, latte art!', locale: 'en' })
    expect(tags.slice(0, 2).map((t) => t.tag)).toEqual(['coffeeshop', 'latteart'])
    for (const { tag } of tags) expect(tag).toMatch(/^[\p{L}\p{N}_]+$/u)
  })

  it('adds the niche set the topic names, in the reader\'s language', () => {
    const enTags = generateTags({ topic: 'coffee shop', locale: 'en' }).map((t) => t.tag)
    const esTags = generateTags({ topic: 'cafetería', locale: 'es' }).map((t) => t.tag)
    expect(enTags).toEqual(expect.arrayContaining(NICHES.find((n) => n.id === 'coffee')!.tags.en))
    expect(esTags).toEqual(expect.arrayContaining(NICHES.find((n) => n.id === 'coffee')!.tags.es))
  })

  it('combines place and brand, and dedupes', () => {
    const tags = generateTags({ topic: 'coffee', place: 'Madrid', brand: 'Bean & Co', locale: 'en' }).map((t) => t.tag)
    expect(tags).toEqual(expect.arrayContaining(['madrid', 'coffeemadrid', 'beanco']))
    expect(new Set(tags).size).toBe(tags.length)
  })

  it('is deterministic and capped', () => {
    const input = { topic: 'startup, saas, marketing, fitness, travel', locale: 'en' as const }
    expect(generateTags(input)).toEqual(generateTags(input))
    expect(generateTags(input).length).toBeLessThanOrEqual(MAX_CANDIDATES)
  })

  it('gives nothing for an empty topic', () => {
    expect(generateTags({ topic: '  ', locale: 'en' })).toEqual([])
  })

  it('matches niches by whole word only', () => {
    expect(matchNiches('said nothing').map((n) => n.id)).not.toContain('startup')
    expect(matchNiches('an AI tool').map((n) => n.id)).toContain('startup')
  })

  it('strips accents, spaces and punctuation', () => {
    expect(toTag('Peluquería en Madrid!')).toBe('peluqueriaenmadrid')
    expect(formatTags(['a', 'b'])).toBe('#a #b')
  })

  it('every niche set is tag-shaped and labelled in both locales', () => {
    for (const niche of NICHES) {
      for (const tag of [...niche.tags.en, ...niche.tags.es]) expect(toTag(tag)).toBe(tag)
      expect(copyOf(en).component.niches[niche.id]).toBeTruthy()
      expect(copyOf(es).component.niches[niche.id]).toBeTruthy()
    }
  })
})

describe('hashtag rules', () => {
  it('every published number names its source', () => {
    for (const platform of HASHTAG_PLATFORMS) {
      const rule = HASHTAG_RULES[platform]
      const hasNumber = [rule.max, rule.recommended, rule.shownByTitle, rule.ignoredAbove].some((n) => n !== undefined)
      if (hasNumber) expect(rule.source?.url).toMatch(/^https:\/\//)
      else expect(defaultTagCount(platform)).toBeUndefined()
    }
  })

  it.each([['en', en], ['es', es]] as const)('%s page copy only interpolates numbers from the data, and types none', (_, messages) => {
    const copy = copyOf(messages)
    const params = hashtagParams()
    for (const text of strings([copy.meta, copy.hero, copy.about, copy.faq])) {
      for (const [, key] of text.matchAll(/\{(\w+)\}/g)) {
        expect({ key, value: String(params[key] ?? '') }).toEqual(expect.objectContaining({ value: expect.stringMatching(/\S/) }))
      }
    }
    for (const text of strings(copy)) {
      expect({ text, typed: /\d/.test(text.replace(/\b20\d\d\b/g, '')) }).toEqual(expect.objectContaining({ typed: false }))
    }
  })

  it('the page never calls a model', () => {
    const files = [
      'src/components/tools/hashtag-generator/hashtag-generator.tsx',
      'src/components/tools/hashtag-generator/generate.ts',
      'src/app/[locale]/(public)/tools/hashtag-generator/page.tsx',
    ]
    for (const file of files) {
      const source = readFileSync(join(process.cwd(), file), 'utf8')
      expect(source).not.toMatch(/fetch\(|\/api\//)
    }
  })
})
