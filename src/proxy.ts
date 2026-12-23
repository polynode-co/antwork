import createMiddleware from 'next-intl/middleware'
import { NextRequest, NextResponse } from 'next/server'
import { routing } from './i18n/routing'
import { reportServerError } from '@/lib/server-error-reporting'
import { CLIENT_CONNECT_COOKIE, clientConnectReturnPath } from '@/lib/client-links/connect-return'
import { isSelfHosted, selfHostedRedirect } from '@/lib/self-hosted'
import { englishOnlyBlogRewrite } from '@/lib/blog-locale'
import { englishOnlyPageRewrite } from '@/lib/english-only-pages'
import { consentCsp, isConsentPath, newCspNonce } from '@/lib/consent-csp'
import { PAGE_CACHE_CONTROL, isPageRequest } from '@/lib/page-cache-control'
import { META_DELETION_CALLBACK_ROUTE, isMetaDeletionCallback } from '@/lib/meta/deletion-callback-path'
import {
  PAGE_MARKDOWN_FETCH_HEADER,
  PAGE_MARKDOWN_PATH_HEADER,
  PAGE_MARKDOWN_ROUTE,
  PAGE_MARKDOWN_VIA_HEADER,
  isMarkdownPage,
  pageForMarkdownPath,
  prefersMarkdown,
} from '@/lib/page-markdown/paths'

// Create the next-intl middleware
const intlMiddleware = createMiddleware(routing)

export async function proxy(request: NextRequest) {
  try {
    return await handleRequest(request)
  } catch (error) {
    // Reported, finally. As `middleware.ts` this ran on the EDGE runtime, where
    // `posthog-node` cannot go — `reportServerError` dynamically imports it, so
    // calling it there would have thrown inside the reporter. The matcher takes
    // nearly every path, and a failure here could only reach `console.error`.
    //
    // `proxy` runs on the Node runtime and cannot be configured otherwise, so
    // the SDK works here and no raw fetch to the capture endpoint is needed.
    //
    // Awaited before the rethrow: Cloud Run stops giving the instance CPU once
    // the response is written, and a 500 is written the moment this throws.
    //
    // No `distinctId` — auth is resolved downstream, so at this point the
    // request carries a session cookie at best and nothing this code can turn
    // into a Firebase UID.
    await reportServerError(error, 'proxy.unhandled', {
      pathname: request.nextUrl.pathname,
    })

    // Still rethrown. Next answers 500 and the throw reaches Cloud Run's request
    // log with a stack; reporting it should not also swallow it.
    throw error
  }
}

async function handleRequest(request: NextRequest) {
  const { pathname } = request.nextUrl

  // Meta POSTs its data deletion callback to the public data-deletion page's
  // address. A page has no POST, so that one goes to the route that answers
  // it; a GET still renders the page.
  if (isMetaDeletionCallback(request.method, pathname)) {
    const url = request.nextUrl.clone()
    url.pathname = META_DELETION_CALLBACK_ROUTE
    url.search = ''
    return NextResponse.rewrite(url)
  }

  // The API's OpenAPI description, regenerated from the endpoint specs on
  // every API change. Served as the file it is: the locale rewrite below would
  // send it to `/en/openapi.json` and a 404, and the static branch's
  // year-long immutable cache would pin an old copy on every client.
  if (pathname === '/openapi.json') return NextResponse.next()

  // `app/manifest.ts`, for the same reason: the locale rewrite would send it
  // to `/en/manifest.webmanifest` and a 404.
  if (pathname === '/manifest.webmanifest') return NextResponse.next()

  // `app/setup.md/route.ts`, the setup instructions agents fetch as text: the
  // locale rewrite would send it to `/en/setup.md` and a 404.
  if (pathname === '/setup.md') return NextResponse.next()

  // A public page's Markdown twin (#3295): `<page>.md`, or the page itself
  // asked for with `Accept: text/markdown`. Both go to the route that renders
  // it; any other `.md` path lands there too and gets its 404. The loopback
  // fetch that builds a twin carries PAGE_MARKDOWN_FETCH_HEADER and asks for
  // HTML, so it is never sent back here.
  if (!request.headers.has(PAGE_MARKDOWN_FETCH_HEADER)) {
    const suffixed = pageForMarkdownPath(pathname)
    const twin =
      suffixed ?? (isMarkdownPage(pathname) && prefersMarkdown(request.headers.get('accept')) ? pathname : null)
    if (twin) {
      // The page travels as a request header: a rewrite's own query string
      // does not reach the route handler's `request.url`, which keeps the
      // original `/pricing.md`.
      const url = request.nextUrl.clone()
      url.pathname = PAGE_MARKDOWN_ROUTE
      url.search = ''
      const headers = new Headers(request.headers)
      headers.set(PAGE_MARKDOWN_PATH_HEADER, twin)
      headers.set(PAGE_MARKDOWN_VIA_HEADER, suffixed ? 'suffix' : 'accept')
      return NextResponse.rewrite(url, { request: { headers } })
    }
  }

  // Downloadable workflow templates (`public/templates/`), JSON like the
  // above and for the same two reasons: `.json` is not a static extension
  // below, so `/templates/n8n/….json` was rewritten to `/en/templates/…` and
  // 404'd, and a template that changes must not be pinned for a year.
  if (pathname.startsWith('/templates/') && pathname.endsWith('.json')) return NextResponse.next()

  // `app/downloads/*/route.ts` (the Perplexity plugin ZIP): `.zip` is not a
  // static extension below, so the locale rewrite would send it to
  // `/en/downloads/…` and a 404.
  if (pathname.startsWith('/downloads/')) return NextResponse.next()

  // A client connecting an account from their client link lands back here
  // from the OAuth callback; send them to their own pages, not the app's.
  const clientReturn = clientConnectReturnPath(
    pathname,
    request.nextUrl.searchParams,
    request.cookies.get(CLIENT_CONNECT_COOKIE)?.value
  )
  if (clientReturn) {
    const url = request.nextUrl.clone()
    const [returnPath, returnQuery] = clientReturn.split('?')
    url.pathname = returnPath
    url.search = returnQuery ? `?${returnQuery}` : ''
    const response = NextResponse.redirect(url)
    response.cookies.delete(CLIENT_CONNECT_COOKIE)
    return response
  }

  // Quick path check for static assets - return early to avoid processing
  // Check first character for common static file patterns
  const firstChar = pathname.charAt(pathname.lastIndexOf('.') + 1);
  const isLikelyStatic = firstChar && /[a-z0-9]/i.test(firstChar) && pathname.includes('.');
  
  if (isLikelyStatic) {
    const lowerPath = pathname.toLowerCase();
    const staticExtensions = ['.svg', '.png', '.jpg', '.jpeg', '.webp', '.avif', '.gif', '.ico', '.woff', '.woff2', '.ttf', '.eot', '.xml', '.txt', '.mp4', '.webm', '.vtt'];
    const isStaticFile = staticExtensions.some(ext => lowerPath.endsWith(ext));
    
    if (isStaticFile) {
      // If static file is requested with locale prefix, rewrite to remove it
      // e.g., /es/logo.svg -> /logo.svg
      // Note: English doesn't have a prefix with 'as-needed' locale strategy
      const pathWithoutLocale = pathname.replace(/^\/es\//, '/');
      if (pathWithoutLocale !== pathname) {
        const url = request.nextUrl.clone();
        url.pathname = pathWithoutLocale;
        return NextResponse.rewrite(url);
      }
      // Static file without locale prefix - serve directly with cache headers
      // Only apply aggressive caching in production (prd) to allow hot reloading in dev/stg
      const response = NextResponse.next();
      const isProduction = process.env.NEXT_PUBLIC_ENV === 'prd';
      
      if (isProduction) {
        response.headers.set('Cache-Control', 'public, max-age=31536000, immutable');
      } else {
        // In dev/stg/local development, disable caching to allow hot reloading
        response.headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
      }
      return response;
    }
  }
  
  // A self-hosted copy has no marketing site: those routes, and `/`, go to
  // sign-in (`src/lib/self-hosted.ts`).
  if (isSelfHosted()) {
    const target = selfHostedRedirect(pathname)
    if (target) {
      const url = request.nextUrl.clone()
      url.pathname = target
      url.search = ''
      return NextResponse.redirect(url)
    }
  }

  // An English-only blog post has no `/es/blog/<slug>`, so a Spanish cookie or
  // browser must not redirect there (#3260). Served in English the way
  // next-intl serves an unprefixed path, without touching the locale cookie.
  // An English-only page (`english-only-pages.ts`) is served the same way.
  const enOnlyPost = englishOnlyBlogRewrite(pathname) ?? englishOnlyPageRewrite(pathname)
  if (enOnlyPost) {
    const url = request.nextUrl.clone()
    url.pathname = enOnlyPost
    const headers = new Headers(request.headers)
    headers.set('X-NEXT-INTL-LOCALE', routing.defaultLocale)
    const response = NextResponse.rewrite(url, { request: { headers } })
    response.headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups')
    if (isPageRequest(request.headers)) {
      response.headers.set('Cache-Control', PAGE_CACHE_CONTROL)
    }
    return response
  }

  // The consent page gets a per-request nonce CSP (`consent-csp.ts`). Next.js
  // reads the nonce off the *request's* CSP header and stamps it on every
  // script it renders; next-intl carries the request headers into its rewrite.
  const csp = isConsentPath(pathname)
    ? consentCsp(newCspNonce(), { dev: process.env.NODE_ENV === 'development' })
    : null
  let routed = request
  if (csp) {
    const headers = new Headers(request.headers)
    headers.set('Content-Security-Policy', csp)
    routed = new NextRequest(request, { headers })
  }

  // Handle locale routing with next-intl
  const response = intlMiddleware(routed)
  if (csp) response.headers.set('Content-Security-Policy', csp)

  // No `x-locale` header any more: the root layout and not-found page used to
  // read it for `<html lang>`, and calling `headers()` there made every route
  // dynamic (#796). `[locale]/layout.tsx` has the locale from its params.

  // Add Cross-Origin-Opener-Policy header to allow popups for Firebase Auth
  response.headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups')

  // A page or its RSC payload is never kept by the browser (`page-cache-control.ts`).
  if (isPageRequest(request.headers)) {
    response.headers.set('Cache-Control', PAGE_CACHE_CONTROL)
  }

  // Remove hreflang Link headers for blog post routes
  // Blog posts are unique per language and don't have translations
  if (pathname.startsWith('/blog/') && pathname !== '/blog' && pathname !== '/blog/' && !pathname.startsWith('/es/blog/')) {
    // Remove the Link header that contains hreflang alternates
    response.headers.delete('Link')
  } else if (pathname.startsWith('/es/blog/')) {
    const pathWithoutLocale = pathname.replace(/^\/es/, '');
    if (pathWithoutLocale.startsWith('/blog/') && pathWithoutLocale !== '/blog' && pathWithoutLocale !== '/blog/') {
      response.headers.delete('Link')
    }
  }
  
  return response
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - api/ (API routes). The trailing slash is load-bearing: without it the
     *   pattern excludes any path whose FIRST LETTERS are "api", so `/api-keys`
     *   never reached the locale rewrite and 404'd on the unprefixed English
     *   route while `/es/api-keys` worked. Any future `/api…` page would have
     *   hit the same thing.
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - robots.txt, sitemap.xml, etc.
     * - __/ (Firebase Auth's handler, proxied to firebaseapp.com by the
     *   rewrites in next.config.mjs; a locale prefix would 404 it)
     *
     * Note: We include static files in the matcher so we can rewrite
     * locale-prefixed static file requests (e.g., /en/logo.svg -> /logo.svg)
     */
    '/((?!api/|__/|_next/static|_next/image|favicon.ico|robots.txt|sitemap.*).*)',
  ],
}

