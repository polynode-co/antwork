import { readFileSync, existsSync } from 'fs'
import { join } from 'path'
import {
  GUIDE_PLATFORMS,
  hubParams,
  SIZE_GUIDE_SLUG,
  sizeGuideHref,
  sizeParams,
} from '@/components/tools/image-size-guide/size-data'
import { toolsForPlatform, type SocialSlug } from '@/lib/cross-links'
import en from '@/messages/en.json'
import es from '@/messages/es.json'

/**
 * The per-platform image-size leaves. Two things are worth holding down:
 * every platform the guide covers has a static route that renders its own
 * leaf, and the leaf copy never types a dimension itself. Each number in it is
 * a `{placeholder}` filled from `size-data.tsx`, so a placeholder that names
 * no size would render as an empty string, which is the failure this catches.
 */

const PUBLIC = join(process.cwd(), 'src/app/[locale]/(public)')

type Leaves = Record<string, unknown>
const leavesOf = (messages: typeof en) =>
  (messages.tools.imageSizeGuide as unknown as { leaves: Leaves }).leaves

function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings)
  return []
}

describe('image-size leaves', () => {
  it.each(GUIDE_PLATFORMS)('%s has a static route rendering its own leaf', (platform) => {
    const file = join(PUBLIC, sizeGuideHref(platform), 'page.tsx')
    expect(existsSync(file)).toBe(true)
    const source = readFileSync(file, 'utf8')
    expect(source).toContain(`platform="${platform}"`)
    expect(source).toContain(`imageSizeLeafMetadata(locale, '${platform}')`)
  })

  it('X lives at /twitter, the name people search', () => {
    expect(SIZE_GUIDE_SLUG.x).toBe('twitter')
  })

  it.each([['en', en], ['es', es]] as const)('%s copy only uses placeholders the size data fills', (_, messages) => {
    const leaves = leavesOf(messages)
    for (const platform of GUIDE_PLATFORMS) {
      const params = sizeParams(platform)
      for (const text of strings(leaves[platform])) {
        for (const [, key] of text.matchAll(/\{(\w+)\}/g)) {
          expect({ platform, key, value: params[key] ?? '' }).toEqual(
            expect.objectContaining({ value: expect.stringMatching(/\S/) }),
          )
        }
        // A dimension typed into the copy is one the data cannot correct.
        expect({ platform, text, typed: /\d+\s*[x×]\s*\d+/.test(text) }).toEqual(
          expect.objectContaining({ typed: false }),
        )
      }
    }
  })

  it.each([['en', en], ['es', es]] as const)('%s hub copy reads its dimensions from the data too', (_, messages) => {
    const params = hubParams()
    const guide = messages.tools.imageSizeGuide
    for (const text of [guide.meta.description, guide.hero.description]) {
      for (const [, key] of text.matchAll(/\{(\w+)\}/g)) {
        expect({ key, value: params[key] ?? '' }).toEqual(expect.objectContaining({ value: expect.stringMatching(/\S/) }))
      }
      expect({ text, typed: /\d+\s*[x×]\s*\d+/.test(text) }).toEqual(expect.objectContaining({ typed: false }))
    }
  })

  it('every leaf ships an FAQ and a next step in both locales', () => {
    for (const messages of [en, es]) {
      const leaves = leavesOf(messages) as Record<string, { faq: unknown[]; cta: { prompt: string } }>
      for (const platform of GUIDE_PLATFORMS) {
        expect(leaves[platform].faq.length).toBeGreaterThanOrEqual(3)
        expect(leaves[platform].cta.prompt).toBeTruthy()
      }
    }
  })

  it('the socials pages link the leaf, not the hub', () => {
    for (const platform of GUIDE_PLATFORMS) {
      const link = toolsForPlatform(platform as SocialSlug).find((l) => l.tool === 'image-size-guide')
      expect(link?.href).toBe(sizeGuideHref(platform))
    }
  })
})
