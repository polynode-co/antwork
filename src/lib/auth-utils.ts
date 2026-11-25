/**
 * Route classification utilities for the (app) route group.
 *
 * Public routes are handled by directory convention — anything in (public)
 * is public, no allowlist needed. These helpers only classify routes
 * within the (app) group for the AuthGuard.
 */

/**
 * Auth-only routes - require authentication but not payment
 */
const AUTH_ONLY_ROUTE_PATTERNS = [
  '/workspace/new',
  '/billing',
  '/home',
  // Leaving a testimonial is a favour to us, not a feature to be entitled to.
  // Gating it on billing would bounce exactly the people worth hearing from —
  // anyone whose paid accounts lapsed — to the billing page instead.
  '/testimonial',
  // The partner dashboard (#3401): a partner earns without a paid plan.
  '/partner',
] as const;

/**
 * Strip locale prefix from pathname
 * e.g., /es/workspace/123 → /workspace/123
 */
export function stripLocalePrefix(pathname: string | null): string | null {
  if (!pathname) return null;
  return pathname.replace(/^\/[a-z]{2}(\/|$)/, '/');
}

/**
 * Check if a route requires auth but not payment.
 * Includes auth-only routes and the OAuth social-select onboarding step.
 */
export function isExemptFromPaymentGuard(pathname: string | null): boolean {
  if (!pathname) return false;

  const p = stripLocalePrefix(pathname);
  if (!p) return false;

  // Auth-only routes
  const isAuthOnly = AUTH_ONLY_ROUTE_PATTERNS.some(
    route => p === route || p.startsWith(`${route}/`)
  );
  if (isAuthOnly) return true;

  // Onboarding flow routes
  if (p.includes('/socials/') && p.includes('/select')) return true;

  return false;
}
