import { decodeHtmlEntities } from '@/lib/html-entities'

describe('decodeHtmlEntities', () => {
  it('decodes the named and numeric entities', () => {
    expect(decodeHtmlEntities('a &amp; b &lt;c&gt; &quot;d&quot; &#39;e&apos; &#x2F;f&nbsp;')).toBe(
      'a & b <c> "d" \'e\' /f ',
    )
  })

  it('decodes once: an escaped entity stays an entity', () => {
    expect(decodeHtmlEntities('&amp;lt;script&amp;gt;')).toBe('&lt;script&gt;')
    expect(decodeHtmlEntities('https://x.test/i.png?a=1&amp;amp;b=2')).toBe('https://x.test/i.png?a=1&amp;b=2')
  })

  it('leaves unknown and out-of-range entities as written', () => {
    expect(decodeHtmlEntities('&bogus; &#0; &#x110000; & alone')).toBe('&bogus; &#0; &#x110000; & alone')
  })
})
