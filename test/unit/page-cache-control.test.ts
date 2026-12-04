import { PAGE_CACHE_CONTROL, isPageRequest } from '@/lib/page-cache-control'

function headers(entries: Record<string, string>): Pick<Headers, 'get'> {
  return new Headers(entries)
}

describe('isPageRequest', () => {
  it.each([
    ['a browser navigation', { accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' }],
    // What the proxy sees of a router fetch: Next has already removed `RSC`.
    ['an App Router navigation or prefetch', { accept: '*/*', 'x-deployment-id': 'abc123' }],
  ])('is true for %s', (_label, entries) => {
    expect(isPageRequest(headers(entries))).toBe(true)
  })

  it.each([
    ['an image request', { accept: 'image/avif,image/webp,*/*' }],
    ['a fetch with no accept', {}],
    ['a JSON fetch', { accept: 'application/json' }],
    ['an empty deployment id', { accept: '*/*', 'x-deployment-id': '' }],
  ])('is false for %s', (_label, entries) => {
    expect(isPageRequest(headers(entries))).toBe(false)
  })
})

describe('PAGE_CACHE_CONTROL', () => {
  // A browser must never answer a page from a stored copy: that copy can come
  // from an earlier build.
  it('lets no browser keep or reuse a page', () => {
    expect(PAGE_CACHE_CONTROL).toMatch(/\bno-store\b/)
    expect(PAGE_CACHE_CONTROL).toMatch(/\bmax-age=0\b/)
    expect(PAGE_CACHE_CONTROL).not.toMatch(/stale-while-revalidate/)
  })
})
