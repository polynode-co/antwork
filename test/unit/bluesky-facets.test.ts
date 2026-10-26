/**
 * Bluesky facets are UTF-8 BYTE offsets. A JavaScript index is UTF-16, so any
 * accent or emoji before a link moves it, and a facet computed from string
 * indices puts the link on the wrong characters.
 */
import { buildFacets, detectSpans, firstLink, toByteSlice, utf8Length } from '@/lib/platforms/bluesky/facets'

const bytes = (s: string) => Buffer.from(s, 'utf8')
/** The text a facet covers, read back by bytes, the way Bluesky reads it. */
const covered = (text: string, slice: { byteStart: number; byteEnd: number }) =>
  bytes(text).subarray(slice.byteStart, slice.byteEnd).toString('utf8')

const noResolve = async () => null

describe('byte offsets', () => {
  it('counts UTF-8 bytes, not UTF-16 units', () => {
    expect(utf8Length('café')).toBe(5)
    expect(utf8Length('🚀')).toBe(4)
    expect('🚀'.length).toBe(2)
    expect(toByteSlice('é🚀x', 3, 4)).toEqual({ byteStart: 6, byteEnd: 7 })
  })
})

describe('buildFacets', () => {
  it('puts a link after accented text on exactly the link', async () => {
    const text = 'Café español, mañana: https://antwork.io/blog'
    const [facet] = await buildFacets(text, noResolve)
    expect(facet.features).toEqual([{ $type: 'app.bsky.richtext.facet#link', uri: 'https://antwork.io/blog' }])
    expect(covered(text, facet.index)).toBe('https://antwork.io/blog')
    // The UTF-16 index would have been 3 bytes short.
    expect(facet.index.byteStart).toBe(text.indexOf('https') + 3)
  })

  it('puts a link after emoji on exactly the link', async () => {
    const text = '🚀👨‍👩‍👧 launch day https://example.com/x 🎉'
    const [facet] = await buildFacets(text, noResolve)
    expect(covered(text, facet.index)).toBe('https://example.com/x')
  })

  it('leaves trailing punctuation out of a link', async () => {
    const text = 'Read it (https://example.com/post).'
    const [facet] = await buildFacets(text, noResolve)
    expect(covered(text, facet.index)).toBe('https://example.com/post')
  })

  it('links a bare www. address with https', async () => {
    const [facet] = await buildFacets('go to www.antwork.io now', noResolve)
    expect(facet.features[0]).toEqual({ $type: 'app.bsky.richtext.facet#link', uri: 'https://www.antwork.io' })
  })

  it('tags hashtags without the #, and skips numbers', async () => {
    const text = 'Día uno #BuildInPublic #1 #ñandú.'
    const facets = await buildFacets(text, noResolve)
    expect(facets.map((f) => f.features[0])).toEqual([
      { $type: 'app.bsky.richtext.facet#tag', tag: 'BuildInPublic' },
      { $type: 'app.bsky.richtext.facet#tag', tag: 'ñandú' },
    ])
    expect(covered(text, facets[0].index)).toBe('#BuildInPublic')
    expect(covered(text, facets[1].index)).toBe('#ñandú')
  })

  it('mentions resolve to DIDs and unresolved handles stay plain text', async () => {
    const resolve = jest.fn(async (handle: string) => (handle === 'example.bsky.social' ? 'did:plc:iker' : null))
    const text = '¡Hola @example.bsky.social y @nobody.example.com! 👋 @example.bsky.social'
    const facets = await buildFacets(text, resolve)
    expect(facets).toHaveLength(2)
    for (const facet of facets) {
      expect(facet.features).toEqual([{ $type: 'app.bsky.richtext.facet#mention', did: 'did:plc:iker' }])
      expect(covered(text, facet.index)).toBe('@example.bsky.social')
    }
    // Each handle is resolved once.
    expect(resolve).toHaveBeenCalledTimes(2)
  })

  it('does not treat an email address or a dotless @word as a mention', () => {
    expect(detectSpans('mail me@antwork.io or @iker').filter((s) => s.kind === 'mention')).toEqual([])
  })

  it('keeps a # or @ inside a URL part of the link', () => {
    const spans = detectSpans('https://example.com/#section and https://x.com/@user.name')
    expect(spans.map((s) => s.kind)).toEqual(['link', 'link'])
  })

  it('returns facets in text order', async () => {
    const facets = await buildFacets('#a https://e.com/x #b', noResolve)
    expect(facets.map((f) => f.index.byteStart)).toEqual([0, 3, 19])
  })
})

describe('firstLink', () => {
  it('is the first URL, for the link card', () => {
    expect(firstLink('one https://a.com/1 two https://b.com/2')).toBe('https://a.com/1')
    expect(firstLink('no links #here')).toBeNull()
  })
})
