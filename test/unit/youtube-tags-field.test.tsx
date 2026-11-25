/**
 * The composer's YouTube Tags field and the MCP / API `platform_options.tags`
 * check count with one helper (`youtube/tags.ts`), so the remaining number the
 * composer shows is the one the server refuses past.
 */
let mockLocale: 'en' | 'es' = 'en'
// next-intl ships ESM jest cannot load; this reads the real message files and
// fills simple `{arg}` placeholders.
jest.mock('next-intl', () => {
  const catalogs = { en: jest.requireActual('@/messages/en.json'), es: jest.requireActual('@/messages/es.json') }
  return {
    useTranslations: (ns: string) => (key: string, values: Record<string, unknown> = {}) => {
      const text = `${ns}.${key}`.split('.').reduce((node: any, part) => node?.[part], catalogs[mockLocale]) // eslint-disable-line @typescript-eslint/no-explicit-any
      return String(text ?? key).replace(/\{(\w+)\}/g, (m, name) => (name in values ? String(values[name]) : m))
    },
  }
})

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import en from '@/messages/en.json'
import es from '@/messages/es.json'
import {
  YOUTUBE_TAGS_MAX_LENGTH,
  normalizeTagList,
  youtubeTagsLength,
  youtubeTagsProblem,
} from '@/lib/platforms/youtube/tags'
import { normalizePlatformOptions } from '@/lib/posts/draft-input'
import { YouTubeTagsField, youtubeTagsFieldState } from '@/components/workspace/compose/youtube-tags-field'

// draft-input's server imports, mocked as in draft-input.test.ts; only its
// synchronous platform_options check runs here.
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => { throw new Error('no Firestore here') } }))
jest.mock('@/lib/platforms/linkedin/companies', () => ({ findLinkedInCompany: jest.fn() }))
jest.mock('@/lib/platforms/common/token-utils', () => ({ ensureValidToken: jest.fn() }))
jest.mock('@/lib/platforms/pinterest/token', () => ({ refreshPinterestToken: jest.fn() }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn() }))

describe('youtubeTagsLength', () => {
  it('counts each tag, a comma between tags, and quotes around a tag with a space', () => {
    expect(youtubeTagsLength([])).toBe(0)
    expect(youtubeTagsLength(['solar'])).toBe(5)
    expect(youtubeTagsLength(['solar', 'battery'])).toBe(5 + 1 + 7)
    expect(youtubeTagsLength(['home battery'])).toBe(12 + 2)
  })

  it('counts code points, so an emoji is one character', () => {
    expect(youtubeTagsLength(['🔋'])).toBe(1)
  })
})

describe('youtubeTagsProblem', () => {
  it('takes 500 exactly and refuses one more', () => {
    expect(YOUTUBE_TAGS_MAX_LENGTH).toBe(500)
    expect(youtubeTagsProblem(['a'.repeat(500)])).toBeNull()
    expect(youtubeTagsProblem(['a'.repeat(501)])).toEqual({ code: 'too_long', length: 501, max: 500 })
  })

  it('refuses < and >', () => {
    expect(youtubeTagsProblem(['<b>'])).toEqual({ code: 'angle_brackets' })
  })
})

describe('youtubeTagsFieldState', () => {
  it('splits on commas only, so a multi-word tag stays whole', () => {
    expect(youtubeTagsFieldState('home battery, #solar power,  Solar Power, ').tags).toEqual(['home battery', 'solar power'])
    expect(youtubeTagsFieldState('home battery').tags).toEqual(['home battery'])
    expect(youtubeTagsFieldState('').tags).toEqual([])
  })

  it('shows what is left of the 500 as YouTube counts it', () => {
    expect(youtubeTagsFieldState('').remaining).toBe(500)
    expect(youtubeTagsFieldState('home battery, solar').remaining).toBe(500 - (14 + 1 + 5))
  })

  it('agrees with the server on what it refuses', () => {
    const many = Array.from({ length: 50 }, (_, i) => `tag number ${i}`).join(', ')
    const state = youtubeTagsFieldState(many)
    expect(state.remaining).toBeLessThan(0)
    expect(state.problem).toEqual({ code: 'too_long', length: 500 - state.remaining, max: 500 })
    expect(normalizePlatformOptions('youtube', { tags: state.tags }, { caller: 'mcp' })).toEqual({
      error: `tags come to ${500 - state.remaining} characters (commas, and quotes around a tag with a space, count); the limit is 500.`,
      code: 'over_character_limit',
    })
    // Under the limit, the server stores exactly the list the field saves.
    const ok = youtubeTagsFieldState('home battery, solar power')
    expect(ok.problem).toBeNull()
    expect(normalizePlatformOptions('youtube', { tags: ok.tags }, { caller: 'mcp' })).toEqual({ patch: { tags: ok.tags } })
    expect(normalizeTagList(ok.tags)).toEqual(ok.tags)
  })
})

describe('YouTubeTagsField', () => {
  afterEach(() => {
    mockLocale = 'en'
  })

  it('renders stored tags comma-separated with the remaining count', () => {
    const html = renderToStaticMarkup(<YouTubeTagsField tags={['home battery', 'solar']} onTagsChange={() => {}} />)
    expect(html).toContain('value="home battery, solar"')
    expect(html).toContain('480 left')
    expect(html).toContain('Tags')
  })

  it('marks an over-limit list invalid', () => {
    const html = renderToStaticMarkup(<YouTubeTagsField tags={['a'.repeat(501)]} onTagsChange={() => {}} />)
    expect(html).toContain('-1 left')
    expect(html).toContain('aria-invalid="true"')
  })

  it('renders in Spanish', () => {
    mockLocale = 'es'
    const html = renderToStaticMarkup(<YouTubeTagsField tags={undefined} onTagsChange={() => {}} />)
    expect(html).toContain('Etiquetas')
    expect(html).toContain('quedan 500')
  })
})

describe('wiring', () => {
  it('has every string in both locales', () => {
    for (const messages of [en, es]) {
      const actions = messages.compose.actions as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
      expect(actions.youtubeTags).toBeTruthy()
      expect(actions.youtubeTagsPlaceholder).toBeTruthy()
      expect(actions.youtubeTagsRemaining).toContain('{count}')
      expect(actions.tooltips.youtubeTags).toBeTruthy()
      const validation = messages.compose.validation as Record<string, string>
      expect(validation.youtubeTagsTooLong).toContain('{max}')
      expect(validation.youtubeTagsAngleBrackets).toBeTruthy()
    }
  })

  it('is in the YouTube options and saved into platformMetadata.tags', () => {
    const actions = readFileSync(join(process.cwd(), 'src/components/workspace/compose/compose-actions.tsx'), 'utf8')
    expect(actions).toMatch(/<YouTubeTagsField[\s\S]*?onYoutubeConfigChange\?\.\(account\.id, \{ tags \}\)/)
    const hook = readFileSync(join(process.cwd(), 'src/hooks/use-post-editor.ts'), 'utf8')
    expect(hook).toContain('if (config?.tags?.length) metadata.tags = config.tags')
  })
})
