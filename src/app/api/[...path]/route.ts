import { NextRequest, NextResponse } from 'next/server'
import { apiError } from '@/lib/api-v1/errors'

/**
 * A JSON 404 for any `/api/...` path no route serves.
 *
 * `proxy.ts` skips `/api/`, so an unknown API path is never given a locale
 * prefix. Without this catch-all it fell through to `[locale]/[...rest]` with
 * `api` as the locale: the 404 rendered as a page, statically built, and
 * next-intl's request config read `headers()` there, which Next throws on as
 * "changed from static to dynamic at runtime" instead of answering 404.
 *
 * Specific routes always outrank a catch-all, so this only sees paths that
 * have no route. `/api/v1` keeps its single error envelope (`api-v1/errors.ts`);
 * the first-party routes answer with a flat `{ error }`.
 */
function notFound(request: NextRequest) {
  const { pathname } = request.nextUrl
  if (pathname === '/api/v1' || pathname.startsWith('/api/v1/')) {
    return apiError(404, 'invalid_request_error', 'not_found', `No route for ${request.method} ${pathname}.`)
  }
  return NextResponse.json({ error: 'Not found' }, { status: 404 })
}

export const GET = notFound
export const HEAD = notFound
export const POST = notFound
export const PUT = notFound
export const PATCH = notFound
export const DELETE = notFound
export const OPTIONS = notFound
