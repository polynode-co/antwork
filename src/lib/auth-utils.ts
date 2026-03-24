/**
 * Centralized authentication and route classification utilities
 * Single source of truth for route access control
 */

/**
 * Public routes - accessible without authentication
 * These correspond to routes in the (public) directory group
 */
const PUBLIC_ROUTE_PATTERNS = [
  '/', // root/home page
  '/login',
  '/reset-password',
  '/verify-email',
  '/pricing',
  '/blog', // and all sub-routes
  '/privacy',
  '/terms',
  '/data-deletion-request',
  '/data-deletion-status',
  '/contact',
  '/features', // and all sub-routes (e.g., /features/ai-content, /features/brand-dna)
  '/platforms', // and all sub-routes (e.g., /platforms/facebook, /platforms/instagram)
  '/solutions', // and all sub-routes (e.g., /solutions/agencies, /solutions/brands)
  '/socials', // and all sub-routes (public social platform pages)
  '/tools', // and all sub-routes (free tools pages)
  '/compare', // and all sub-routes (comparison pages)
  '/docs', // and all sub-routes (API documentation pages)
] as const;

/**
 * Auth-only routes - require authentication but not payment
 * These routes are accessible to authenticated users who haven't completed payment
 */
const AUTH_ONLY_ROUTE_PATTERNS = [
  '/onboarding', // and all sub-routes - user must complete payment setup here
  '/billing', // allow access to billing page for subscription management/renewal
  '/home', // redirect-only page with its own logic
] as const;

/**
 * Strip locale prefix from pathname
 * Handles Next.js internationalization where locale prefixes are 2 characters (e.g., /en, /es)
 * 
 * @param pathname - The pathname to strip locale from
 * @returns Pathname without locale prefix
 * 
 * @example
 * stripLocalePrefix('/en/login') // returns '/login'
 * stripLocalePrefix('/es/workspace/123') // returns '/workspace/123'
 * stripLocalePrefix('/login') // returns '/login'
 */
export function stripLocalePrefix(pathname: string | null): string | null {
  if (!pathname) return null;
  
  // Strip locale prefix (e.g., /en/login -> /login)
  // Locale prefixes are always 2 characters: /en, /es, etc.
  return pathname.replace(/^\/[a-z]{2}(\/|$)/, '/');
}

/**
 * Check if a route is public (accessible without authentication)
 * 
 * @param pathname - The pathname to check (with or without locale prefix)
 * @returns true if the route is public, false otherwise
 */
export function isPublicRoute(pathname: string | null): boolean {
  if (!pathname) return false;
  
  const pathnameWithoutLocale = stripLocalePrefix(pathname);
  if (!pathnameWithoutLocale) return false;
  
  // Check for exact match or prefix match (for routes with sub-routes)
  return PUBLIC_ROUTE_PATTERNS.some(route => {
    if (pathnameWithoutLocale === route) return true;
    if (pathnameWithoutLocale.startsWith(`${route}/`)) return true;
    return false;
  });
}

/**
 * Check if a route requires authentication but not payment
 * These routes are accessible to authenticated users who haven't completed payment
 * 
 * @param pathname - The pathname to check (with or without locale prefix)
 * @returns true if the route is auth-only, false otherwise
 */
export function isAuthOnlyRoute(pathname: string | null): boolean {
  if (!pathname) return false;
  
  const pathnameWithoutLocale = stripLocalePrefix(pathname);
  if (!pathnameWithoutLocale) return false;
  
  // Check for exact match or prefix match
  return AUTH_ONLY_ROUTE_PATTERNS.some(route => {
    if (pathnameWithoutLocale === route) return true;
    if (pathnameWithoutLocale.startsWith(`${route}/`)) return true;
    return false;
  });
}

/**
 * Check if a route is part of the onboarding flow
 * These routes have special handling and should not trigger standard guards
 *
 * @param pathname - The pathname to check (with or without locale prefix)
 * @returns true if the route is part of onboarding flow, false otherwise
 */
export function isOnboardingFlowRoute(pathname: string | null): boolean {
  if (!pathname) return false;

  const pathnameWithoutLocale = stripLocalePrefix(pathname);
  if (!pathnameWithoutLocale) return false;

  // Check if the route is a workspace brand-setup page (part of onboarding flow)
  // Pattern: /workspace/[workspaceId]/brand-setup
  if (pathnameWithoutLocale.includes('/brand-setup')) return true;

  // Check if the route is a social account select page (part of onboarding flow)
  // Pattern: /workspace/[workspaceId]/socials/[platform]/select
  // Users need to select accounts during onboarding Step 2 before payment
  if (pathnameWithoutLocale.includes('/socials/') && pathnameWithoutLocale.includes('/select')) return true;

  return false;
}

/**
 * Check if a route is protected (requires authentication and payment)
 * Protected routes are all routes that are not public, auth-only, or part of onboarding flow
 * 
 * @param pathname - The pathname to check (with or without locale prefix)
 * @returns true if the route is protected, false otherwise
 */
export function isProtectedRoute(pathname: string | null): boolean {
  if (!pathname) return false;
  
  // If it's not public, not auth-only, and not part of onboarding flow, it's protected
  return !isPublicRoute(pathname) && 
         !isAuthOnlyRoute(pathname) && 
         !isOnboardingFlowRoute(pathname);
}

/**
 * Check if a route should be exempt from payment guard
 * This includes public routes, auth-only routes, and onboarding flow routes
 * 
 * @param pathname - The pathname to check (with or without locale prefix)
 * @returns true if the route is exempt from payment guard, false otherwise
 */
export function isExemptFromPaymentGuard(pathname: string | null): boolean {
  return isPublicRoute(pathname) || 
         isAuthOnlyRoute(pathname) || 
         isOnboardingFlowRoute(pathname);
}

/**
 * Check if a route should be exempt from onboarding guard
 * This includes public routes and auth-only routes (onboarding is auth-only)
 * 
 * @param pathname - The pathname to check (with or without locale prefix)
 * @returns true if the route is exempt from onboarding guard, false otherwise
 */
export function isExemptFromOnboardingGuard(pathname: string | null): boolean {
  return isPublicRoute(pathname) || 
         isAuthOnlyRoute(pathname) || 
         isOnboardingFlowRoute(pathname);
}
