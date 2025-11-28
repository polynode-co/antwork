import { NextResponse, NextRequest } from 'next/server'

// Public routes that don't require authentication or payment
const publicRoutes = [
  '/',
  '/login',
  '/pricing',
  '/privacy',
  '/terms',
  '/data-deletion-request', // Required for GDPR/CCPA compliance and platform requirements (Facebook, Instagram, etc.)
  '/data-deletion-status',
]

// Routes that require authentication but not payment method
// Routes starting with these paths are also allowed
const authOnlyRoutes = [
  '/onboarding',
]

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl
  
  // Add Cross-Origin-Opener-Policy header to allow popups for Firebase Auth
  const response = NextResponse.next()
  response.headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups')

  // Allow public routes
  if (publicRoutes.some(route => pathname === route)) {
    return response
  }

  // Allow auth-only routes (onboarding and sub-routes)
  if (authOnlyRoutes.some(route => pathname === route || pathname.startsWith(`${route}/`))) {
    return response
  }

  // For protected routes (workspace, home, billing, etc.), check payment method
  // This check will be done client-side via the PaymentGuard component
  // since middleware doesn't have direct access to Firebase user data
  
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
