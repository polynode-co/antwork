import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { YOUTUBE_CATEGORIES, DEFAULT_YOUTUBE_CATEGORY_ID } from '@/lib/platforms/youtube/categories'
import { readYouTubeConfig } from '@/lib/platforms/youtube/config'
import en from '@/messages/en.json'
import es from '@/messages/es.json'

/**
 * The composer offered exactly one YouTube setting — privacy — while the
 * publisher derived the title from the post body, hardcoded the category to 22
 * and never sent the kids designation YouTube requires. Those fields exist on
 * the publisher now; this is the half that lets a person set them.
 */

describe('categories', () => {
  it('defaults to the id every video ever published here already used', () => {
    expect(DEFAULT_YOUTUBE_CATEGORY_ID).toBe('22')
    expect(YOUTUBE_CATEGORIES.map((c) => c.id)).toContain('22')
  })

  it('carries the ids the Data API takes, not display names', () => {
    for (const category of YOUTUBE_CATEGORIES) {
      expect(category.id).toMatch(/^\d+$/)
    }
  })

  it('has no duplicate ids or keys', () => {
    const ids = YOUTUBE_CATEGORIES.map((c) => c.id)
    const keys = YOUTUBE_CATEGORIES.map((c) => c.key)
    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('is fully translated in both locales, so no dropdown row renders a raw key', () => {
    for (const messages of [en, es]) {
      const names = messages.compose.actions.youtubeCategories as Record<string, string>
      for (const category of YOUTUBE_CATEGORIES) {
        expect(names[category.key]).toBeTruthy()
      }
    }
  })
})

describe('what the editor writes to platformMetadata', () => {
  const hook = readFileSync(join(process.cwd(), 'src/hooks/use-post-editor.ts'), 'utf8')
  const build = hook.slice(
    hook.indexOf("} else if (platform === 'youtube') {"),
    hook.indexOf("} else if (platform === 'instagram') {")
  )

  it('carries every field the publisher reads', () => {
    for (const field of ['privacyStatus', 'title', 'description', 'categoryId', 'madeForKids', 'containsSyntheticMedia', 'shorts']) {
      expect(build).toContain(field)
    }
  })

  it('does not write an empty title, which would override the body default', () => {
    // `if (config?.title)` on an empty string is falsy, but a whitespace-only
    // title is not — and it would replace a perfectly good derived title with
    // nothing. The publisher's fallback only fires on absent or blank.
    expect(build).toContain('config?.title?.trim()')
    expect(build).toContain('config?.description?.trim()')
  })

  it('treats madeForKids as a tri-state rather than a boolean', () => {
    // Unset means "let YouTube use the channel default", which is what every
    // video got before the field existed. Writing `false` is a different claim.
    expect(build).toContain('config?.madeForKids !== undefined')
  })

  it('reads the same shape the publisher declares, not a second definition', () => {
    // `privacyLevel` ended up optional in the hook and defaulted in the
    // publisher because TikTok's shape was written out twice. Not again.
    expect(hook).toContain("from '@/lib/platforms/youtube/config'")
    expect(hook).not.toMatch(/type YoutubeConfig = \{/)
  })
})

describe('a post saved with the new options loads back into the composer', () => {
  it('round-trips through readYouTubeConfig', () => {
    const written = {
      acc_1: {
        privacyStatus: 'unlisted',
        title: 'How I shipped this',
        categoryId: '28',
        madeForKids: false,
      },
    }
    const config = readYouTubeConfig(written, 'acc_1')
    expect(config).toEqual(written.acc_1)
  })

  it('leaves an untouched account with nothing, so defaults still apply', () => {
    expect(readYouTubeConfig({ acc_1: { title: 'x' } }, 'acc_2')).toEqual({})
  })
})
