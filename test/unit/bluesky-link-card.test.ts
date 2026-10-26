/**
 * The link card is built from the page's Open Graph tags, fetched through the
 * SSRF guard. Best-effort: any failure is no card, never a failed post.
 */
import { fetchLinkCard, parseOpenGraph } from '@/lib/platforms/bluesky/link-card'

describe('parseOpenGraph', () => {
  it('reads og tags in either attribute order and resolves a relative image', () => {
    const html = `<head>
      <meta content="Ship it &amp; tell people" property="og:title">
      <meta property="og:description" content="What I learned">
      <meta property="og:image" content="/img/card.png">
    </head>`
    expect(parseOpenGraph(html, 'https://antwork.io/blog/x')).toEqual({
      title: 'Ship it & tell people',
      description: 'What I learned',
      imageUrl: 'https://antwork.io/img/card.png',
    })
  })

  it('falls back to <title> and the meta description', () => {
    const html = '<title>Plain page</title><meta name="description" content="desc">'
    expect(parseOpenGraph(html, 'https://e.com')).toEqual({ title: 'Plain page', description: 'desc', imageUrl: null })
  })
})

describe('fetchLinkCard', () => {
  const fetchMock = jest.fn()
  beforeEach(() => {
    fetchMock.mockReset()
    global.fetch = fetchMock as unknown as typeof fetch
  })

  it.each(['http://localhost/x', 'http://169.254.169.254/latest/meta-data', 'http://10.0.0.5/'])(
    'never fetches a private address (%s)',
    async (url) => {
      await expect(fetchLinkCard(url)).resolves.toBeNull()
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )
})
