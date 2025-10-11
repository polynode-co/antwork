import { NextResponse } from 'next/server'

export function middleware() {
  const response = NextResponse.next()

  // Add Cross-Origin-Opener-Policy header to allow popups for Firebase Auth
  response.headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups')
  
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
     */
    '/((?!api|_next/static|_next/image|favicon.ico).*)',
  ],
}
