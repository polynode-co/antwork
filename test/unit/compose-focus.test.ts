import fs from 'fs'
import path from 'path'
import {
  composeFocusAction,
  parseComposeFocus,
  readComposeFocus,
  withoutComposeFocus,
} from '@/lib/compose/compose-focus'
import { suggestedTimes, tomorrowISODate } from '@/lib/compose/suggested-times'

const read = (rel: string) => fs.readFileSync(path.join(__dirname, '../..', rel), 'utf8')

describe('parseComposeFocus', () => {
  it('accepts the four targets the MCP links use', () => {
    expect(parseComposeFocus('media')).toBe('media')
    expect(parseComposeFocus('settings')).toBe('settings')
    expect(parseComposeFocus('schedule')).toBe('schedule')
    expect(parseComposeFocus('publish')).toBe('publish')
  })

  it('tolerates case and whitespace', () => {
    expect(parseComposeFocus(' Schedule ')).toBe('schedule')
  })

  it('ignores anything else, and a missing value', () => {
    expect(parseComposeFocus('preview')).toBeNull()
    expect(parseComposeFocus('')).toBeNull()
    expect(parseComposeFocus(null)).toBeNull()
    expect(parseComposeFocus(undefined)).toBeNull()
  })
})

describe('readComposeFocus', () => {
  it('reads focus from a query string, with or without the ?', () => {
    expect(readComposeFocus('?postId=p1&focus=media')).toBe('media')
    expect(readComposeFocus('postId=p1&focus=settings')).toBe('settings')
    expect(readComposeFocus('?postId=p1')).toBeNull()
    expect(readComposeFocus('?postId=p1&focus=bogus')).toBeNull()
  })
})

describe('withoutComposeFocus', () => {
  it('drops focus and keeps everything else, postId included', () => {
    expect(withoutComposeFocus('https://antwork.io/es/workspace/w1/compose?postId=p1&focus=media&utm_source=claude')).toBe(
      'https://antwork.io/es/workspace/w1/compose?postId=p1&utm_source=claude'
    )
  })

  it('also drops an unknown focus value, so it never lingers in the URL', () => {
    expect(withoutComposeFocus('https://antwork.io/workspace/w1/compose?postId=p1&focus=bogus')).toBe(
      'https://antwork.io/workspace/w1/compose?postId=p1'
    )
  })

  it('returns null when there is nothing to remove', () => {
    expect(withoutComposeFocus('https://antwork.io/workspace/w1/compose?postId=p1')).toBeNull()
  })
})

describe('composeFocusAction', () => {
  const desktop = { isMobile: false, readOnly: false }
  const phone = { isMobile: true, readOnly: false }

  it('opens the desktop controls', () => {
    expect(composeFocusAction('media', desktop)).toBe('open-media-dialog')
    expect(composeFocusAction('schedule', desktop)).toBe('open-date-picker')
    expect(composeFocusAction('settings', desktop)).toBe('open-options-rail')
  })

  it('opens the phone equivalents', () => {
    expect(composeFocusAction('media', phone)).toBe('open-media-sheet')
    expect(composeFocusAction('schedule', phone)).toBe('open-schedule-sheet')
    expect(composeFocusAction('settings', phone)).toBe('open-options-drawer')
  })

  it('selects Post now for a publish link, and never sends', () => {
    expect(composeFocusAction('publish', desktop)).toBe('select-post-now')
    expect(composeFocusAction('publish', phone)).toBe('select-post-now')
    expect(composeFocusAction('publish', { isMobile: false, readOnly: true })).toBeNull()
  })

  it('opens no editor on a read-only (scheduled) post, but still shows its options', () => {
    expect(composeFocusAction('media', { isMobile: false, readOnly: true })).toBeNull()
    expect(composeFocusAction('schedule', { isMobile: true, readOnly: true })).toBeNull()
    expect(composeFocusAction('settings', { isMobile: false, readOnly: true })).toBe('open-options-rail')
  })
})

describe('compose page wiring', () => {
  const page = read('src/app/[locale]/(app)/workspace/[workspaceId]/compose/page.tsx')

  it('reads focus, strips it, and hands it to the canvas', () => {
    expect(page).toContain('readComposeFocus(window.location.search)')
    expect(page).toContain('withoutComposeFocus(window.location.href)')
    expect(page).toContain('focusRequest={focusRequest}')
  })

  it('keeps a publish link on Post now through the draft reloading, until the user switches', () => {
    expect(page).toContain("if (focus === 'publish') postNowFromLinkRef.current = true")
    expect(page).toContain("setPublishMode(postNowFromLinkRef.current ? 'now' : 'schedule')")
    expect(page).toContain("if (mode === 'schedule') postNowFromLinkRef.current = false")
  })

  it('counts an honoured link as compose_deep_link_opened with focus and platform', () => {
    expect(read('src/lib/events.ts')).toContain("COMPOSE_DEEP_LINK_OPENED: 'compose_deep_link_opened'")
    expect(page).toMatch(/trackEvent\(EVENTS\.COMPOSE_DEEP_LINK_OPENED, \{ focus, platform:/)
  })
})

describe('suggested times on desktop compose', () => {
  it('uses the same helper as the phone sheet, passed down to the rail', () => {
    const canvas = read('src/components/workspace/compose-canvas.tsx')
    expect(canvas).toContain("from '@/lib/compose/suggested-times'")
    expect(canvas).toMatch(/suggestedTimes=\{mode === 'compose' \? suggestedTimes : undefined\}/)
    expect(read('src/components/workspace/compose/compose-actions.tsx')).toContain('<SuggestedTimeChips')
  })

  it('offers three times even for a workspace with no history', () => {
    expect(suggestedTimes([]).map((s) => s.time)).toEqual(['09:30', '12:00', '18:00'])
  })

  it('takes tomorrow when a chip is picked before a day', () => {
    expect(tomorrowISODate(new Date(2026, 9, 16, 23, 30))).toBe('2026-10-17')
    expect(tomorrowISODate(new Date(2026, 11, 31, 8))).toBe('2027-01-01')
  })
})
