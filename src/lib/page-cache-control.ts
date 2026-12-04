/**
 * The browser's cache rule for pages and their RSC payloads.
 *
 * Next gives an ISR page (`export const revalidate = 3600`) the header
 * `s-maxage=3600, stale-while-revalidate=<a year less an hour>`: a rule written
 * for a CDN. No CDN sits in front of the app, and a browser ignores `s-maxage`,
 * so the only cache that reads this header gets a response with no freshness of
 * its own and a year-long stale-while-revalidate window. Chrome then answers a
 * later visit or client navigation from the stored copy, however old, and
 * revalidates behind it. Across a deploy that copy is the previous build's
 * HTML or RSC payload, naming client modules and `?dpl=` chunks the current
 * build does not have, and the page breaks (React #306/#130, chunk 404s).
 *
 * So the proxy sets the header Next already gives a dynamic page, and Next
 * keeps a `Cache-Control` it finds on the response (`sendRenderResult`). The
 * server-side ISR cache is not touched: pages still render once an hour, and
 * every request gets the current build's copy. Static files (`/_next/static`,
 * images) keep their own immutable headers; they never reach this.
 */
export const PAGE_CACHE_CONTROL = 'private, no-cache, no-store, max-age=0, must-revalidate'

/**
 * A request for a page document or its RSC payload: the browser navigating
 * (`Accept: text/html`) or the App Router fetching a route, prefetches
 * included. Next strips the router's own headers (`RSC`, `Next-Router-*`) and
 * the `_rsc` parameter before the proxy runs, so a router fetch is known by the
 * `x-deployment-id` header it sends whenever the build has a deployment id
 * (`deploymentId` in next.config.mjs, set on every deployed build). Anything
 * else the proxy sees (a generated image, a route handler) keeps the header its
 * route gives it.
 */
export function isPageRequest(headers: Pick<Headers, 'get'>): boolean {
  if (headers.get('x-deployment-id')) return true
  return (headers.get('accept') ?? '').includes('text/html')
}
