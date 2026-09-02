/**
 * `createTranslator` is what every server component uses for copy.
 *
 * It did plain `{name}` substitution and nothing else, so an ICU plural passed
 * straight through and the page rendered the pattern to the user — literally
 * "{count, plural, one {# tool} other {# tools}}" on /tools. The failure is
 * silent by construction: the JSON is valid, and the same message works through
 * `useTranslations` in a client component, so it only breaks on the server
 * side. Four plural messages already existed when this surfaced.
 */
import { createTranslator, getMessages } from '@/lib/translations'

const messages = {
  demo: {
    plain: 'Hello {name}',
    count: '{count, plural, one {# tool} other {# tools}}',
    withText: 'Showing {count, plural, one {# result} other {# results}} for {term}',
    exact: '{count, plural, =0 {nothing} one {# item} other {# items}}',
    unbalanced: 'Broken {count, plural, one {# tool',
  },
} as unknown as ReturnType<typeof getMessages>

const t = createTranslator(messages, 'demo')

describe('createTranslator plurals', () => {
  it('picks the singular and the plural form', () => {
    expect(t('count', { count: 1 })).toBe('1 tool')
    expect(t('count', { count: 5 })).toBe('5 tools')
    expect(t('count', { count: 0 })).toBe('0 tools')
  })

  it('handles an exact match ahead of one/other', () => {
    expect(t('exact', { count: 0 })).toBe('nothing')
    expect(t('exact', { count: 1 })).toBe('1 item')
    expect(t('exact', { count: 3 })).toBe('3 items')
  })

  it('resolves a plural and a plain placeholder in the same message', () => {
    expect(t('withText', { count: 2, term: 'instagram' })).toBe('Showing 2 results for instagram')
  })

  it('still does plain substitution', () => {
    expect(t('plain', { name: 'Iker' })).toBe('Hello Iker')
  })

  it('leaves an unbalanced message alone rather than mangling it', () => {
    expect(t('unbalanced', { count: 2 })).toContain('Broken')
  })
})

describe('the real message files', () => {
  it('renders every plural the tools index uses', () => {
    for (const locale of ['en', 'es']) {
      const tt = createTranslator(getMessages(locale), 'tools.index')
      const rendered = tt('grid.count', { count: 5 })
      expect(rendered).toContain('5')
      // The bug was the pattern reaching the page verbatim.
      expect(rendered).not.toContain('plural')
      expect(rendered).not.toContain('{')
    }
  })
})
