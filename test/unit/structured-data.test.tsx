import { renderToStaticMarkup } from 'react-dom/server'

import { StructuredData } from '@/components/seo/structured-data'

/**
 * JSON-LD has to reach the server-rendered HTML.
 *
 * It did not, for as long as this component existed. It rendered `next/script`
 * with no `strategy`, which defaults to `afterInteractive`, so the tag was
 * injected by the client bundle after hydration. Measured on prd 2026-08-20:
 * `curl https://antwork.io/` returned ZERO occurrences of `ld+json`, on every
 * page using this component.
 *
 * The regression is invisible in review and in a browser — the JSX reads
 * correctly either way, and devtools show the hydrated DOM, where the tag is
 * present. Only a raw fetch reveals it.
 *
 * So these tests render the component the way the server does and assert on the
 * resulting HTML string, rather than inspecting the source. `renderToStaticMarkup`
 * runs no client bundle, so a client-injected tag simply would not appear.
 */
const ORG = { '@context': 'https://schema.org', '@type': 'Organization', name: 'Antwork' }
const SITE = { '@context': 'https://schema.org', '@type': 'WebSite', name: 'Antwork' }

/** The JSON payload inside the rendered script tag, parsed. */
function renderedJson(html: string) {
  // `[\s\S]` rather than the `s` flag: tsc targets below es2018 reject `s`.
  const match = html.match(/<script type="application\/ld\+json">([\s\S]*)<\/script>/)
  if (!match) throw new Error(`no ld+json script tag in: ${html}`)
  return JSON.parse(match[1].replace(/\\u003c/g, '<'))
}

describe('StructuredData server rendering', () => {
  it('puts the script tag in the server-rendered HTML', () => {
    const html = renderToStaticMarkup(<StructuredData data={ORG} />)
    expect(html).toContain('application/ld+json')
    expect(html).toContain('<script')
  })

  it('emits a single object, not a bare array, for multiple entries', () => {
    // A top-level JSON array makes data["@context"] undefined for naive
    // consumers — the Safari crash that started this.
    const parsed = renderedJson(renderToStaticMarkup(<StructuredData data={[ORG, SITE]} />))
    expect(Array.isArray(parsed)).toBe(false)
    expect(parsed['@context']).toBe('https://schema.org')
    expect(parsed['@graph']).toHaveLength(2)
  })

  it('passes a single object through unwrapped', () => {
    const parsed = renderedJson(renderToStaticMarkup(<StructuredData data={ORG} />))
    expect(parsed['@type']).toBe('Organization')
    expect(parsed['@graph']).toBeUndefined()
  })

  it('escapes < so a payload cannot close the script tag early', () => {
    // Some of this data comes from translated message catalogues, so a literal
    // "</script>" reaching the page is not purely hypothetical.
    const html = renderToStaticMarkup(
      <StructuredData data={{ '@type': 'Thing', name: '</script><img src=x>' }} />
    )
    expect(html).not.toContain('</script><img')
    expect(html).toContain('\\u003c/script')
    // Still valid JSON carrying the original value once unescaped.
    expect(renderedJson(html).name).toBe('</script><img src=x>')
  })
})
