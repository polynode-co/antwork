import createMiddleware from 'next-intl/middleware'
import { NextRequest, NextResponse } from 'next/server'
import { routing } from './i18n/routing'

// Create the next-intl middleware
const intlMiddleware = createMiddleware(routing)

export async function middleware(request: NextRequest) {
  try {
    return await handleRequest(request)
  } catch (error) {
    // error-reporting: log-only — and it has to be. This runs on the EDGE
    // runtime, where `posthog-node` cannot go: `reportServerError` dynamically
    // imports it, so calling it here would throw inside the reporter. The
    // process handlers in `instrumentation-node.ts` are node-only too
    // (`instrumentation.ts` returns early off-node), so nothing else covers
    // this path either.
    //
    // Rethrown, so the failure is at least loud: Next answers 500 and the throw
    // reaches Cloud Run's request log with a stack. This is the highest-traffic
    // uninstrumented code in the repo, and closing it properly needs a raw
    // fetch to the capture endpoint rather than the SDK.
    console.error('[middleware] unhandled failure', request.nextUrl.pathname, error)
    throw error
  }
}

async function handleRequest(request: NextRequest) {
  const { pathname } = request.nextUrl
  
  // Quick path check for static assets - return early to avoid processing
  // Check first character for common static file patterns
  const firstChar = pathname.charAt(pathname.lastIndexOf('.') + 1);
  const isLikelyStatic = firstChar && /[a-z0-9]/i.test(firstChar) && pathname.includes('.');
  
  if (isLikelyStatic) {
    const lowerPath = pathname.toLowerCase();
    const staticExtensions = ['.svg', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico', '.woff', '.woff2', '.ttf', '.eot', '.xml', '.txt', '.mp4', '.webm'];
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
  
  // Handle locale routing with next-intl
  const response = intlMiddleware(request)
  
  // Extract locale from pathname for root layout lang attribute
  // Check if pathname starts with a locale prefix
  const localeMatch = pathname.match(/^\/(es)(\/|$)/)
  const detectedLocale = localeMatch ? localeMatch[1] : 'en'
  
  // Add locale as a custom header for root layout to read
  response.headers.set('x-locale', detectedLocale)
  
  // Add Cross-Origin-Opener-Policy header to allow popups for Firebase Auth
  response.headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups')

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
     * - api (API routes)
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - robots.txt, sitemap.xml, etc.
     * 
     * Note: We include static files in the matcher so we can rewrite
     * locale-prefixed static file requests (e.g., /en/logo.svg -> /logo.svg)
     */
    '/((?!api|_next/static|_next/image|favicon.ico|robots.txt|sitemap.*).*)',
  ],
}

