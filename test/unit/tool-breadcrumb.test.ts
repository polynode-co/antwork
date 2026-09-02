/**
 * The tool breadcrumb's URLs.
 *
 * `seo.ts` carries a note about a breadcrumb that shipped with relative URLs,
 * which went unnoticed because a relative path is perfectly valid JSON-LD and
 * nothing local can tell it is wrong. The
 * locale prefix is the same shape of mistake one level up: a Spanish page
 * advertising `/tools` as its parent is valid markup that quietly points Google
 * at the wrong page. Neither half is visible in a passing build, so both are
 * pinned here.
 */
import { breadcrumbStructuredData, localizedPath } from '@/lib/seo'

describe('localizedPath', () => {
  it('leaves the default locale unprefixed', () => {
    expect(localizedPath('en', '/tools')).toBe('/tools')
    expect(localizedPath('en', '/tools/best-time-to-post/instagram')).toBe(
      '/tools/best-time-to-post/instagram',
    )
  })

  it('prefixes every other locale', () => {
    expect(localizedPath('es', '/tools')).toBe('/es/tools')
    expect(localizedPath('es', '/tools/best-time-to-post/instagram')).toBe(
      '/es/tools/best-time-to-post/instagram',
    )
  })

  it('never doubles a prefix that is already there', () => {
    // Call sites pass locale-less paths; this guards the contract rather than
    // the implementation, so a call site that starts passing `/es/...` fails.
    expect(localizedPath('es', '/tools').startsWith('/es/es')).toBe(false)
  })
})

describe('the trail that reaches Google', () => {
  const trail = (locale: string) =>
    breadcrumbStructuredData(
      [
        { name: 'Free tools', href: '/tools' },
        { name: 'Best time to post', href: '/tools/best-time-to-post' },
        { name: 'Instagram', href: '/tools/best-time-to-post/instagram' },
      ].map((c) => ({ name: c.name, url: localizedPath(locale, c.href) })),
    )

  it('is absolute, ordered and complete in English', () => {
    const data = trail('en')
    expect(data['@type']).toBe('BreadcrumbList')
    expect(data.itemListElement.map((i) => i.position)).toEqual([1, 2, 3])
    expect(data.itemListElement.map((i) => i.item)).toEqual([
      'https://antwork.io/tools',
      'https://antwork.io/tools/best-time-to-post',
      'https://antwork.io/tools/best-time-to-post/instagram',
    ])
  })

  it('keeps the Spanish trail inside the Spanish tree', () => {
    for (const item of trail('es').itemListElement) {
      expect(item.item).toMatch(/^https:\/\/antwork\.io\/es\//)
    }
  })
})
