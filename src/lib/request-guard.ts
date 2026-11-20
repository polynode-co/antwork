import type { IncomingMessage, ServerResponse } from 'node:http'
import { locales } from '@/i18n/config'

/**
 * Requests Next means to refuse with a 4xx but answers with a 500.
 *
 * Next's own server decides 400 for a path it cannot decode and 405 for a
 * non-GET on a static file, then renders that status through the pages-router
 * `/_error` page. An App Router-only build has none ("missing required error
 * components"), so the render fails and the client gets a bare
 * `500 Internal Server Error` in ~2 ms with nothing logged. `proxy.ts` never
 * sees these requests and no route does either, so nothing in the app can
 * answer them; adding `src/pages/_error.tsx` breaks the Turbopack build.
 *
 * A vulnerability scanner sends exactly these (`/%C0%AE%C0%AE/etc/passwd`,
 * `POST /sitemap.xml`), and each one would count as a server error (#3192). So the
 * decision is made here, in front of Next, with the status Next intended.
 *
 * Reproduce against a production build only (`npm run build`, then
 * `.next/standalone/server.js`): the dev server answers these correctly.
 */

export type RequestRefusal =
  | { status: 400; body: 'Bad Request' }
  | { status: 405; body: 'Method Not Allowed'; allow: 'GET, HEAD' }

const BAD_REQUEST: RequestRefusal = { status: 400, body: 'Bad Request' }
const METHOD_NOT_ALLOWED: RequestRefusal = {
  status: 405,
  body: 'Method Not Allowed',
  allow: 'GET, HEAD',
}

function decodes(value: string): string | null {
  try {
    return decodeURIComponent(value)
  } catch {
    // error-reporting: log-only — an undecodable path is the input being classified
    return null
  }
}

/** `/es/logo.svg` is rewritten to `/logo.svg` by the proxy, so both name the file. */
function withoutLocale(pathname: string): string {
  for (const locale of locales) {
    if (pathname.startsWith(`/${locale}/`)) {
      return pathname.slice(locale.length + 1)
    }
  }
  return pathname
}

/**
 * The refusal for a request Next would turn into a 500, or null to let it through.
 *
 * `isPublicFile` answers whether a decoded pathname is a file under `public/`.
 */
export function requestRefusal(
  method: string | undefined,
  url: string | undefined,
  isPublicFile: (pathname: string) => boolean
): RequestRefusal | null {
  const rawPath = (url ?? '/').split('?', 1)[0]

  const pathname = decodes(rawPath)
  if (pathname === null) {
    return BAD_REQUEST
  }

  // Page paths go through the locale rewrite, which hands Next the decoded
  // path to decode a second time: `/x%25zz` becomes `/x%zz` and throws there.
  // API and asset paths are decoded once, so a literal `%` in them stays legal.
  const decodedTwice = !rawPath.startsWith('/api/') && !rawPath.startsWith('/_next/')
  if (decodedTwice && decodes(pathname) === null) {
    return BAD_REQUEST
  }

  if (method !== 'GET' && method !== 'HEAD') {
    if (rawPath.startsWith('/_next/static/') || isPublicFile(withoutLocale(pathname))) {
      return METHOD_NOT_ALLOWED
    }
  }

  return null
}

export function sendRefusal(
  req: IncomingMessage,
  res: ServerResponse,
  refusal: RequestRefusal
): void {
  res.statusCode = refusal.status
  res.setHeader('Content-Type', 'text/plain; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  if (refusal.status === 405) {
    res.setHeader('Allow', refusal.allow)
  }
  res.end(req.method === 'HEAD' ? undefined : refusal.body)
  // A refused POST still has a body on the wire; drain it so the connection
  // can be reused instead of stalling behind unread bytes.
  req.resume()
}
